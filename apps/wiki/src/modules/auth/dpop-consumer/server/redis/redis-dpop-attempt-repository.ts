import 'server-only';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  boundDpopAttemptCodec,
  dpopCompactJwtSchema,
  type BoundDpopAttemptEnvelope,
} from '@daoyuan/auth/contracts';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import {
  createWikiRedisStore,
  readRedisRestConfig,
  type RedisStore,
} from '@/platform/redis/server';
import type {
  DpopAttemptCompletion,
  DpopAttemptRepository,
  DpopAttemptState,
} from '../dpop-attempt-repository';

const DPOP_ATTEMPT_REDIS_DEADLINE_MS = 2_000;
export const DPOP_ATTEMPT_REDIS_SCHEMA_VERSION = 2 as const;

const secretDigestSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const completionSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), grant: dpopCompactJwtSchema }),
  z.strictObject({ ok: z.literal(false), error: z.enum(['cancelled', 'failed']) }),
]);
const dpopAttemptStateSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('created'),
    attempt: boundDpopAttemptCodec.currentSchema,
    secretDigest: secretDigestSchema,
  }),
  z.strictObject({
    status: z.literal('started'),
    attempt: boundDpopAttemptCodec.currentSchema,
    secretDigest: secretDigestSchema,
  }),
  z.strictObject({
    status: z.literal('completed'),
    attempt: boundDpopAttemptCodec.currentSchema,
    secretDigest: secretDigestSchema,
    result: completionSchema,
  }),
]);
const dpopAttemptStateCodec = createVersionedEnvelopeCodec({
  schemaVersion: DPOP_ATTEMPT_REDIS_SCHEMA_VERSION,
  dataSchema: dpopAttemptStateSchema,
  persistedSchema: createEnvelopeSchema(
    DPOP_ATTEMPT_REDIS_SCHEMA_VERSION,
    dpopAttemptStateSchema,
  ),
  migrate: (persisted) => persisted.data,
});

export const CLAIM_DPOP_ATTEMPT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return nil end
local decoded_ok, envelope = pcall(cjson.decode, raw)
if not decoded_ok or type(envelope) ~= 'table' or envelope.schemaVersion ~= 2 then return nil end
local data = envelope.data
if type(data) ~= 'table' or data.status ~= 'created' then return nil end
local attempt = data.attempt
if type(attempt) ~= 'table' or attempt.schemaVersion ~= 2 or type(attempt.data) ~= 'table' then return nil end
if attempt.data.attemptId ~= ARGV[1] then return nil end
if attempt.data.legalVersion ~= ARGV[2] then return nil end
if type(data.secretDigest) ~= 'string' then return nil end
local next_value = {
  schemaVersion = 2,
  data = {
    status = 'started',
    attempt = attempt,
    secretDigest = data.secretDigest
  }
}
redis.call('SET', KEYS[1], cjson.encode(next_value), 'KEEPTTL')
return cjson.encode(attempt)
`;

export const COMPLETE_DPOP_ATTEMPT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local decoded_ok, envelope = pcall(cjson.decode, raw)
if not decoded_ok or type(envelope) ~= 'table' or envelope.schemaVersion ~= 2 then return 0 end
local data = envelope.data
if type(data) ~= 'table' or data.status ~= 'started' or type(data.attempt) ~= 'table' then return 0 end
local binding_ok, binding = pcall(cjson.decode, ARGV[1])
if not binding_ok or type(binding) ~= 'table' or binding.schemaVersion ~= 2 then return 0 end
if type(binding.data) ~= 'table' or type(data.attempt.data) ~= 'table' then return 0 end
if binding.data.attemptId ~= data.attempt.data.attemptId
  or binding.data.consumerPolicyId ~= data.attempt.data.consumerPolicyId
  or binding.data.jkt ~= data.attempt.data.jkt
  or binding.data.legalVersion ~= data.attempt.data.legalVersion then return 0 end
local result_ok, result = pcall(cjson.decode, ARGV[2])
if not result_ok or type(result) ~= 'table' then return 0 end
local next_value = {
  schemaVersion = 2,
  data = {
    status = 'completed',
    attempt = data.attempt,
    secretDigest = data.secretDigest,
    result = result
  }
}
redis.call('SET', KEYS[1], cjson.encode(next_value), 'KEEPTTL')
return 1
`;

function didTransition(value: unknown): boolean {
  return value === 1 || value === '1';
}

function decodeClaimedAttempt(value: unknown): BoundDpopAttemptEnvelope | null {
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  const decoded = boundDpopAttemptCodec.safeDecode(parsed);
  return decoded.success ? decoded.data : null;
}

function decodeState(value: unknown): DpopAttemptState | null {
  const decoded = dpopAttemptStateCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export type RedisDpopAttemptRepositoryConfig = Readonly<{
  environment: AuthEnvironment;
}>;

export class RedisDpopAttemptRepository implements DpopAttemptRepository {
  private readonly claimScript;
  private readonly completeScript;

  constructor(
    private readonly store: RedisStore,
    private readonly config: RedisDpopAttemptRepositoryConfig,
  ) {
    this.claimScript = store.createScript(CLAIM_DPOP_ATTEMPT_SCRIPT);
    this.completeScript = store.createScript(COMPLETE_DPOP_ATTEMPT_SCRIPT);
  }

  create(
    attempt: BoundDpopAttemptEnvelope,
    secretDigest: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    const binding = boundDpopAttemptCodec.decode(attempt);
    return this.store.setIfAbsentWithExpiry(
      this.attemptKey(binding.data.attemptId),
      dpopAttemptStateCodec.encode({
        status: 'created',
        attempt: binding,
        secretDigest,
      }),
      { seconds: ttlSeconds },
    );
  }

  async claim(attemptId: string): Promise<BoundDpopAttemptEnvelope | null> {
    return decodeClaimedAttempt(await this.claimScript.execute(
      [this.attemptKey(attemptId)],
      [attemptId, DAOYUAN_WIKI_LEGAL_VERSION],
    ));
  }

  async complete(
    attempt: BoundDpopAttemptEnvelope,
    result: DpopAttemptCompletion,
  ): Promise<boolean> {
    const binding = boundDpopAttemptCodec.decode(attempt);
    const completion = completionSchema.parse(result);
    return didTransition(await this.completeScript.execute(
      [this.attemptKey(binding.data.attemptId)],
      [JSON.stringify(binding), JSON.stringify(completion)],
    ));
  }

  async read(attemptId: string): Promise<DpopAttemptState | null> {
    return decodeState(await this.store.get(this.attemptKey(attemptId)));
  }

  async consume(attemptId: string): Promise<DpopAttemptState | null> {
    return decodeState(await this.store.getAndDelete(this.attemptKey(attemptId)));
  }

  private attemptKey(attemptId: string): string {
    return `daoyuan:auth:${this.config.environment}:dpop-attempt:v2:${attemptId}`;
  }
}

export function createRuntimeDpopAttemptRepository(
  environment: AuthEnvironment,
  env: Record<string, string | undefined> = process.env,
): DpopAttemptRepository {
  const redis = readRedisRestConfig(env);
  const store = createWikiRedisStore(redis, DPOP_ATTEMPT_REDIS_DEADLINE_MS);
  return new RedisDpopAttemptRepository(store, { environment });
}
