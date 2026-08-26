import 'server-only';

import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  daoyuanWikiLegalVersionSchema,
  type DaoyuanWikiLegalVersion,
} from '@daoyuan/auth/contracts';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import {
  createWikiRedisStore,
  readRedisRestConfig,
  type RedisStore,
} from '@/platform/redis/server';
import type {
  ExternalEmbedAttemptCompletion,
  ExternalEmbedAttemptRepository,
  ExternalEmbedAttemptState,
} from '../external-attempt-repository';

const EXTERNAL_ATTEMPT_REDIS_DEADLINE_MS = 2_000;
export const EXTERNAL_EMBED_ATTEMPT_SCHEMA_VERSION = 2 as const;

const secretDigestSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const completionSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), sessionToken: z.string().min(1).max(4_096) }),
  z.strictObject({ ok: z.literal(false), error: z.enum(['cancelled', 'failed']) }),
]);
const externalEmbedAttemptStateSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('created'),
    secretDigest: secretDigestSchema,
    legalVersion: daoyuanWikiLegalVersionSchema,
  }),
  z.strictObject({
    status: z.literal('started'),
    secretDigest: secretDigestSchema,
    legalVersion: daoyuanWikiLegalVersionSchema,
  }),
  z.strictObject({
    status: z.literal('completed'),
    secretDigest: secretDigestSchema,
    legalVersion: daoyuanWikiLegalVersionSchema,
    result: completionSchema,
  }),
]);
const externalEmbedAttemptStateCodec = createVersionedEnvelopeCodec({
  schemaVersion: EXTERNAL_EMBED_ATTEMPT_SCHEMA_VERSION,
  dataSchema: externalEmbedAttemptStateSchema,
  persistedSchema: createEnvelopeSchema(
    EXTERNAL_EMBED_ATTEMPT_SCHEMA_VERSION,
    externalEmbedAttemptStateSchema,
  ),
  migrate: (persisted) => persisted.data,
});

export const CLAIM_EXTERNAL_EMBED_ATTEMPT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local decoded_ok, envelope = pcall(cjson.decode, raw)
if not decoded_ok or type(envelope) ~= 'table' or envelope.schemaVersion ~= 2 then return nil end
local data = envelope.data
if type(data) ~= 'table' or data.status ~= 'created' or type(data.secretDigest) ~= 'string' then return nil end
if data.legalVersion ~= ARGV[1] then return nil end
local next_value = {
  schemaVersion = 2,
  data = {
    status = 'started',
    secretDigest = data.secretDigest,
    legalVersion = data.legalVersion
  }
}
redis.call('SET', KEYS[1], cjson.encode(next_value), 'KEEPTTL')
return data.legalVersion
`;

export const COMPLETE_EXTERNAL_EMBED_ATTEMPT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local decoded_ok, envelope = pcall(cjson.decode, raw)
if not decoded_ok or type(envelope) ~= 'table' or envelope.schemaVersion ~= 2 then return 0 end
local data = envelope.data
if type(data) ~= 'table' or data.status ~= 'started' or type(data.secretDigest) ~= 'string' or type(data.legalVersion) ~= 'string' then return 0 end
local result_ok, result = pcall(cjson.decode, ARGV[1])
if not result_ok or type(result) ~= 'table' then return 0 end
local next_value = {
  schemaVersion = 2,
  data = {
    status = 'completed',
    secretDigest = data.secretDigest,
    legalVersion = data.legalVersion,
    result = result
  }
}
redis.call('SET', KEYS[1], cjson.encode(next_value), 'KEEPTTL')
return 1
`;

function didTransition(value: unknown): boolean {
  return value === 1 || value === '1';
}

function decodeState(value: unknown): ExternalEmbedAttemptState | null {
  const decoded = externalEmbedAttemptStateCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export type RedisExternalEmbedAttemptRepositoryConfig = Readonly<{
  environment: AuthEnvironment;
}>;

export class RedisExternalEmbedAttemptRepository implements ExternalEmbedAttemptRepository {
  private readonly claimScript;
  private readonly completeScript;

  constructor(
    private readonly store: RedisStore,
    private readonly config: RedisExternalEmbedAttemptRepositoryConfig,
  ) {
    this.claimScript = store.createScript(CLAIM_EXTERNAL_EMBED_ATTEMPT_SCRIPT);
    this.completeScript = store.createScript(COMPLETE_EXTERNAL_EMBED_ATTEMPT_SCRIPT);
  }

  create(
    attemptId: string,
    secretDigest: string,
    legalVersion: DaoyuanWikiLegalVersion,
    ttlSeconds: number,
  ): Promise<boolean> {
    return this.store.setIfAbsentWithExpiry(
      this.attemptKey(attemptId),
      externalEmbedAttemptStateCodec.encode({
        status: 'created',
        secretDigest,
        legalVersion,
      }),
      { seconds: ttlSeconds },
    );
  }

  async claim(attemptId: string): Promise<DaoyuanWikiLegalVersion | null> {
    const claimed: unknown = await this.claimScript.execute(
      [this.attemptKey(attemptId)],
      [DAOYUAN_WIKI_LEGAL_VERSION],
    );
    const parsed = daoyuanWikiLegalVersionSchema.safeParse(claimed);
    return parsed.success ? parsed.data : null;
  }

  async complete(
    attemptId: string,
    result: ExternalEmbedAttemptCompletion,
  ): Promise<boolean> {
    const completion = completionSchema.parse(result);
    return didTransition(await this.completeScript.execute(
      [this.attemptKey(attemptId)],
      [JSON.stringify(completion)],
    ));
  }

  async read(attemptId: string): Promise<ExternalEmbedAttemptState | null> {
    return decodeState(await this.store.get(this.attemptKey(attemptId)));
  }

  async consume(attemptId: string): Promise<ExternalEmbedAttemptState | null> {
    return decodeState(await this.store.getAndDelete(this.attemptKey(attemptId)));
  }

  private attemptKey(attemptId: string): string {
    return `daoyuan:auth:${this.config.environment}:external-embed-attempt:v2:${attemptId}`;
  }
}

export function createRuntimeExternalEmbedAttemptRepository(
  environment: AuthEnvironment,
  env: Record<string, string | undefined> = process.env,
): ExternalEmbedAttemptRepository {
  const redis = readRedisRestConfig(env);
  const store = createWikiRedisStore(redis, EXTERNAL_ATTEMPT_REDIS_DEADLINE_MS);
  return new RedisExternalEmbedAttemptRepository(store, { environment });
}
