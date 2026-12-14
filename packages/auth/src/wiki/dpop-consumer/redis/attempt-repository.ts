import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  boundDpopAttemptCodec,
  dpopCompactJwtSchema,
  type BoundDpopAttemptEnvelope,
} from '@daoyuan/auth/contracts';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import type { RedisStore } from '@daoyuan/redis/server';
import type {
  DpopAttemptCompletion,
  DpopAttemptRepository,
  DpopAttemptState,
} from '../dpop-attempt-repository';

const DPOP_ATTEMPT_REDIS_DEADLINE_MS = 2_000;
const DPOP_ATTEMPT_REDIS_SCHEMA_VERSION = 2 as const;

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
const dpopAttemptStateCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DPOP_ATTEMPT_REDIS_SCHEMA_VERSION,
  dataSchema: dpopAttemptStateSchema,
});

/**
 * KEYS: attempt, claim binding. ARGV: attempt ID, legal version, claim digest.
 * A `created` attempt becomes `started` and the binding, which expires with the
 * attempt, records the digest; a `started` attempt answers only that digest again.
 */
const CLAIM_DPOP_ATTEMPT_SCRIPT = `#!lua flags=allow-key-locking
local raw = redis.call('GET', KEYS[1])
if not raw then return nil end
local decoded_ok, envelope = pcall(cjson.decode, raw)
if not decoded_ok or type(envelope) ~= 'table' or envelope.schemaVersion ~= 2 then return nil end
local data = envelope.data
if type(data) ~= 'table' then return nil end
local attempt = data.attempt
if type(attempt) ~= 'table' or attempt.schemaVersion ~= 2 or type(attempt.data) ~= 'table' then return nil end
if attempt.data.attemptId ~= ARGV[1] then return nil end
if attempt.data.legalVersion ~= ARGV[2] then return nil end
if type(data.secretDigest) ~= 'string' then return nil end
if data.status == 'started' then
  if redis.call('GET', KEYS[2]) == ARGV[3] then return cjson.encode(attempt) end
  return nil
end
if data.status ~= 'created' then return nil end
local ttl = redis.call('PTTL', KEYS[1])
if ttl <= 0 then return nil end
local next_value = {
  schemaVersion = 2,
  data = {
    status = 'started',
    attempt = attempt,
    secretDigest = data.secretDigest
  }
}
redis.call('SET', KEYS[1], cjson.encode(next_value), 'KEEPTTL')
redis.call('SET', KEYS[2], ARGV[3], 'PX', ttl)
return cjson.encode(attempt)
`;

const COMPLETE_DPOP_ATTEMPT_SCRIPT = `#!lua flags=allow-key-locking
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

  claim(attemptId: string, claimDigest: string): Promise<BoundDpopAttemptEnvelope | null> {
    return runPromise(portStep(() => this.claimScript.execute(
      [this.attemptKey(attemptId), this.claimKey(attemptId)],
      [attemptId, DAOYUAN_WIKI_LEGAL_VERSION, secretDigestSchema.parse(claimDigest)],
    )).pipe(Effect.map(decodeClaimedAttempt)));
  }

  complete(
    attempt: BoundDpopAttemptEnvelope,
    result: DpopAttemptCompletion,
  ): Promise<boolean> {
    return runPromise(portStep(() => {
      const binding = boundDpopAttemptCodec.decode(attempt);
      const completion = completionSchema.parse(result);
      return this.completeScript.execute(
        [this.attemptKey(binding.data.attemptId)],
        [JSON.stringify(binding), JSON.stringify(completion)],
      );
    }).pipe(Effect.map(didTransition)));
  }

  read(attemptId: string): Promise<DpopAttemptState | null> {
    return runPromise(portStep(() => this.store.get(this.attemptKey(attemptId))).pipe(Effect.map(decodeState)));
  }

  consume(attemptId: string): Promise<DpopAttemptState | null> {
    return runPromise(portStep(() => this.store.getAndDelete(this.attemptKey(attemptId))).pipe(Effect.map(decodeState)));
  }

  private attemptKey(attemptId: string): string {
    return `daoyuan:auth:${this.config.environment}:dpop-attempt:v2:${attemptId}`;
  }

  /** Holds the claim digest as a plain hex string; only the claim script reads it. */
  private claimKey(attemptId: string): string {
    return `daoyuan:auth:${this.config.environment}:dpop-attempt-claim:v1:${attemptId}`;
  }
}

/** The repository over a store the deployment opens with this repository's operation deadline. */
export function createDpopAttemptRepository(
  environment: AuthEnvironment,
  openStore: (operationDeadlineMs: number) => RedisStore,
): DpopAttemptRepository {
  return new RedisDpopAttemptRepository(openStore(DPOP_ATTEMPT_REDIS_DEADLINE_MS), { environment });
}
