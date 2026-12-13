import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  daoyuanWikiLegalVersionSchema,
  type DaoyuanWikiLegalVersion,
} from '@daoyuan/auth/contracts';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import type { RedisStore } from '@daoyuan/redis/server';
import type {
  ExternalEmbedAttemptCompletion,
  ExternalEmbedAttemptRepository,
  ExternalEmbedAttemptState,
} from '../external-attempt-repository';

const EXTERNAL_ATTEMPT_REDIS_DEADLINE_MS = 2_000;
const EXTERNAL_EMBED_ATTEMPT_SCHEMA_VERSION = 2 as const;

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
const externalEmbedAttemptStateCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EXTERNAL_EMBED_ATTEMPT_SCHEMA_VERSION,
  dataSchema: externalEmbedAttemptStateSchema,
});

/**
 * KEYS: attempt, claim binding. ARGV: legal version, claim digest. A `created`
 * attempt becomes `started` and the binding, which expires with the attempt,
 * records the digest; a `started` attempt answers only that digest again.
 */
export const CLAIM_EXTERNAL_EMBED_ATTEMPT_SCRIPT = `#!lua flags=allow-key-locking
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local decoded_ok, envelope = pcall(cjson.decode, raw)
if not decoded_ok or type(envelope) ~= 'table' or envelope.schemaVersion ~= 2 then return nil end
local data = envelope.data
if type(data) ~= 'table' or type(data.secretDigest) ~= 'string' then return nil end
if data.legalVersion ~= ARGV[1] then return nil end
if data.status == 'started' then
  if redis.call('GET', KEYS[2]) == ARGV[2] then return data.legalVersion end
  return nil
end
if data.status ~= 'created' then return nil end
local ttl = redis.call('PTTL', KEYS[1])
if ttl <= 0 then return nil end
local next_value = {
  schemaVersion = 2,
  data = {
    status = 'started',
    secretDigest = data.secretDigest,
    legalVersion = data.legalVersion
  }
}
redis.call('SET', KEYS[1], cjson.encode(next_value), 'KEEPTTL')
redis.call('SET', KEYS[2], ARGV[2], 'PX', ttl)
return data.legalVersion
`;

const COMPLETE_EXTERNAL_EMBED_ATTEMPT_SCRIPT = `#!lua flags=allow-key-locking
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

  claim(attemptId: string, claimDigest: string): Promise<DaoyuanWikiLegalVersion | null> {
    return runPromise(portStep((): Promise<unknown> => this.claimScript.execute(
      [this.attemptKey(attemptId), this.claimKey(attemptId)],
      [DAOYUAN_WIKI_LEGAL_VERSION, secretDigestSchema.parse(claimDigest)],
    )).pipe(Effect.map((claimed) => {
      const parsed = daoyuanWikiLegalVersionSchema.safeParse(claimed);
      return parsed.success ? parsed.data : null;
    })));
  }

  complete(
    attemptId: string,
    result: ExternalEmbedAttemptCompletion,
  ): Promise<boolean> {
    return runPromise(portStep(() => {
      const completion = completionSchema.parse(result);
      return this.completeScript.execute(
        [this.attemptKey(attemptId)],
        [JSON.stringify(completion)],
      );
    }).pipe(Effect.map(didTransition)));
  }

  read(attemptId: string): Promise<ExternalEmbedAttemptState | null> {
    return runPromise(portStep(() => this.store.get(this.attemptKey(attemptId))).pipe(Effect.map(decodeState)));
  }

  consume(attemptId: string): Promise<ExternalEmbedAttemptState | null> {
    return runPromise(portStep(() => this.store.getAndDelete(this.attemptKey(attemptId))).pipe(Effect.map(decodeState)));
  }

  private attemptKey(attemptId: string): string {
    return `daoyuan:auth:${this.config.environment}:external-embed-attempt:v2:${attemptId}`;
  }

  /** Holds the claim digest as a plain hex string; only the claim script reads it. */
  private claimKey(attemptId: string): string {
    return `daoyuan:auth:${this.config.environment}:external-embed-attempt-claim:v1:${attemptId}`;
  }
}

/** The repository over a store the deployment opens with this repository's operation deadline. */
export function createExternalEmbedAttemptRepository(
  environment: AuthEnvironment,
  openStore: (operationDeadlineMs: number) => RedisStore,
): ExternalEmbedAttemptRepository {
  return new RedisExternalEmbedAttemptRepository(openStore(EXTERNAL_ATTEMPT_REDIS_DEADLINE_MS), { environment });
}
