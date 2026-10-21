import 'server-only';

import { createHash } from 'node:crypto';

import { errors, Redis } from '@upstash/redis';
import { z } from 'zod';

import { packageIdSchemaV1 } from '@/modules/resolution/domain/contracts';
import { packageVersionSchema, sha256Schema } from '@/modules/content/domain';
import {
  ARTIFACT_REDIS_DEADLINE_MS,
  withArtifactRedisDeadline,
} from './artifact-redis-deadline';

export const ARTIFACT_CONSUMER_LIMIT = 120 as const;
export const ARTIFACT_CONSUMER_WINDOW_MS = 60_000 as const;
const ARTIFACT_CONSUMER_WINDOW_SECONDS = ARTIFACT_CONSUMER_WINDOW_MS / 1_000;

const redisIntegerSchema = z.union([
  z.number(),
  z.string().regex(/^(?:0|[1-9]\d*)$/u).transform(Number),
]).pipe(z.number().int().safe().nonnegative());

const limiterResultSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('allowed'),
    }),
    z.strictObject({
      kind: z.literal('rate_limited'),
      retryAfterSeconds: z.number().int().positive()
        .max(ARTIFACT_CONSUMER_WINDOW_SECONDS).safe(),
    }),
    z.strictObject({
      kind: z.literal('failure'),
      reason: z.enum(['invalid_arguments', 'invalid_counter', 'invalid_ttl']).optional(),
      count: z.number().optional(),
      ttl: z.number().optional(),
    }),
  ]),
});

const countResultSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.enum(['counted', 'duplicate']),
      redisNowMs: redisIntegerSchema,
      downloadCount: redisIntegerSchema,
    }),
    z.strictObject({ kind: z.literal('failure') }),
  ]),
});

const countSnapshotResultSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('snapshot'),
      redisNowMs: redisIntegerSchema,
      counts: z.array(z.tuple([packageIdSchemaV1, redisIntegerSchema])),
    }),
    z.strictObject({ kind: z.literal('failure') }),
  ]),
});

const LIMITER_SCRIPT = String.raw`
#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local function result(data) return cjson.encode({schemaVersion=1,data=data}) end
local function failure(reason, count, ttl)
  return result({kind="failure",reason=reason,count=count,ttl=ttl})
end
if #KEYS ~= 1 or #ARGV ~= 0 then return failure("invalid_arguments") end
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("EXPIRE", KEYS[1], ${ARTIFACT_CONSUMER_WINDOW_SECONDS})
end
local ttl = redis.call("TTL", KEYS[1])
if type(count) ~= "number" or count < 1 or count > MAX_SAFE or count % 1 ~= 0 then
  return failure("invalid_counter", count, ttl)
end
if type(ttl) ~= "number" or ttl < 0 or ttl > ${ARTIFACT_CONSUMER_WINDOW_SECONDS} or ttl % 1 ~= 0 then
  return failure("invalid_ttl", count, ttl)
end
if count > ${ARTIFACT_CONSUMER_LIMIT} then
  return result({kind="rate_limited",retryAfterSeconds=math.max(1, ttl)})
end
return result({kind="allowed"})
`;

const COUNT_SCRIPT = String.raw`
#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local BEIJING_OFFSET_MS = 28800000
local DAY_MS = 86400000
local function result(data) return cjson.encode({schemaVersion=1,data=data}) end
local function failure() return result({kind="failure"}) end
local function canonical_integer(raw)
  if raw == false or raw == nil then return 0 end
  if type(raw) ~= "string"
    or (raw ~= "0" and string.match(raw, "^[1-9][0-9]*$") == nil) then return nil end
  local value = tonumber(raw)
  if value == nil or value < 0 or value > MAX_SAFE or value % 1 ~= 0 then return nil end
  return value
end
if #KEYS ~= 2 or #ARGV ~= 2 then return failure() end
local expected_day = canonical_integer(ARGV[1])
if expected_day == nil or type(ARGV[2]) ~= "string" or string.len(ARGV[2]) < 1 then
  return failure()
end
local time = redis.call("TIME")
if type(time) ~= "table" or #time ~= 2 then return failure() end
local seconds = tonumber(time[1])
local micros = tonumber(time[2])
if seconds == nil or micros == nil or seconds < 0 or micros < 0 or micros > 999999 then
  return failure()
end
local now = seconds * 1000 + math.floor(micros / 1000)
local day = math.floor((now + BEIJING_OFFSET_MS) / DAY_MS)
if now > MAX_SAFE or day ~= expected_day then return failure() end
local old = canonical_integer(redis.call("HGET", KEYS[2], ARGV[2]))
if old == nil then return failure() end
local marker = redis.call("GET", KEYS[1])
if marker ~= false and marker ~= nil then
  if marker ~= "1" then return failure() end
  return result({kind="duplicate",redisNowMs=now,downloadCount=old})
end
if old >= MAX_SAFE then return failure() end
local ttl = (day + 1) * DAY_MS - BEIJING_OFFSET_MS - now + 1000
if ttl < 1 then return failure() end
redis.call("SET", KEYS[1], "1", "PX", ttl)
redis.call("HSET", KEYS[2], ARGV[2], old + 1)
return result({kind="counted",redisNowMs=now,downloadCount=old + 1})
`;

const SNAPSHOT_SCRIPT = String.raw`
#!lua flags=no-writes
local function result(data) return cjson.encode({schemaVersion=1,data=data}) end
local function failure() return result({kind="failure"}) end
if #KEYS ~= 1 or #ARGV ~= 0 then return failure() end
local time = redis.call("TIME")
if type(time) ~= "table" or #time ~= 2 then return failure() end
local seconds = tonumber(time[1])
local micros = tonumber(time[2])
if seconds == nil or micros == nil or seconds < 0 or micros < 0 or micros > 999999 then
  return failure()
end
local now = seconds * 1000 + math.floor(micros / 1000)
local values = redis.call("HGETALL", KEYS[1])
if type(values) ~= "table" or #values % 2 ~= 0 then return failure() end
local counts = {}
for index = 1, #values, 2 do
  counts[#counts + 1] = {values[index], values[index + 1]}
end
return result({kind="snapshot",redisNowMs=now,counts=counts})
`;

export type ArtifactConsumerLimitResult =
  | Readonly<{ allowed: true }>
  | Readonly<{ allowed: false; retryAfterSeconds: number }>;

export interface ArtifactConsumerLimiter {
  admit(identifier: string): Promise<ArtifactConsumerLimitResult>;
}

export type ArtifactDownloadCountInput = Readonly<{
  identifier: string;
  packageId: string;
  version: string;
  artifactSha256: string;
  now: Date;
}>;

export type ArtifactDownloadCountResult = Readonly<{
  counted: boolean;
  downloadCount: number;
}>;

export type ArtifactDownloadCountSnapshot = Readonly<{
  asOf: string;
  counts: ReadonlyMap<string, number>;
}>;

export interface ArtifactDownloadCountAuthority {
  record(input: ArtifactDownloadCountInput): Promise<ArtifactDownloadCountResult>;
  readSnapshot(): Promise<ArtifactDownloadCountSnapshot>;
}

type RedisScriptBoundary = Readonly<{
  eval(keys: string[], args: string[]): Promise<unknown>;
}>;

export type ArtifactRedisBoundary = Readonly<{
  createScript(source: string): RedisScriptBoundary;
}>;

function requireIdentifier(value: string): string {
  return z.string().regex(/^[0-9a-f]{64}$/u).parse(value);
}

function beijingDayBucket(date: Date): number {
  const timestamp = date.getTime();
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new TypeError('Artifact count clock is invalid');
  }
  return Math.floor((timestamp + 28_800_000) / 86_400_000);
}

function decodeScriptJson(value: unknown): unknown {
  if (typeof value !== 'string') throw new TypeError('Artifact Redis response is invalid');
  return JSON.parse(value) as unknown;
}

export function createRedisArtifactDownloadAuthority(options: Readonly<{
  environment: 'preview' | 'production';
  redis: ArtifactRedisBoundary;
}>): Readonly<{
  limiter: ArtifactConsumerLimiter;
  counts: ArtifactDownloadCountAuthority;
}> {
  const limiterScript = options.redis.createScript(LIMITER_SCRIPT);
  const countScript = options.redis.createScript(COUNT_SCRIPT);
  const snapshotScript = options.redis.createScript(SNAPSHOT_SCRIPT);
  const namespace = `workshop:artifact-download:v1:${options.environment}`;
  const countsKey = `${namespace}:counts`;

  return Object.freeze({
    limiter: Object.freeze({
      async admit(rawIdentifier: string) {
        const identifier = requireIdentifier(rawIdentifier);
        const decoded = limiterResultSchemaV1.parse(decodeScriptJson(
          await withArtifactRedisDeadline(limiterScript.eval(
            [`${namespace}:limiter:${identifier}`],
            [],
          )),
        ));
        if (decoded.data.kind === 'failure') {
          throw Object.assign(new Error('Artifact consumer limiter is unavailable'), {
            diagnostics: {
              provider: 'redis',
              environment: options.environment,
              operation: 'artifact_consumer_limit',
              limit: ARTIFACT_CONSUMER_LIMIT,
              windowSeconds: ARTIFACT_CONSUMER_WINDOW_SECONDS,
              reason: decoded.data.reason ?? 'unspecified',
              count: decoded.data.count,
              ttl: decoded.data.ttl,
            },
          });
        }
        return decoded.data.kind === 'allowed'
          ? Object.freeze({ allowed: true as const })
          : Object.freeze({
              allowed: false as const,
              retryAfterSeconds: decoded.data.retryAfterSeconds,
            });
      },
    }),
    counts: Object.freeze({
      async record(rawInput: ArtifactDownloadCountInput) {
        const input = {
          identifier: requireIdentifier(rawInput.identifier),
          packageId: packageIdSchemaV1.parse(rawInput.packageId),
          version: packageVersionSchema.parse(rawInput.version),
          artifactSha256: sha256Schema.parse(rawInput.artifactSha256),
          now: rawInput.now,
        };
        const day = beijingDayBucket(input.now);
        const eventIdentity = createHash('sha256').update([
          input.identifier,
          input.packageId,
          input.version,
          input.artifactSha256,
          String(day),
        ].join('\0'), 'utf8').digest('hex');
        const decoded = countResultSchemaV1.parse(decodeScriptJson(
          await withArtifactRedisDeadline(countScript.eval(
            [`${namespace}:dedupe:${day}:${eventIdentity}`, countsKey],
            [String(day), input.packageId],
          )),
        ));
        if (decoded.data.kind === 'failure') {
          throw new Error('Artifact download count authority is unavailable');
        }
        return Object.freeze({
          counted: decoded.data.kind === 'counted',
          downloadCount: decoded.data.downloadCount,
        });
      },
      async readSnapshot() {
        let response: unknown;
        try {
          response = await withArtifactRedisDeadline(snapshotScript.eval([countsKey], []));
        } catch (error) {
          if (error instanceof errors.UpstashJSONParseError) {
            Object.assign(error, { code: 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID' as const });
          } else if (error instanceof errors.UpstashError) {
            Object.assign(error, { code: 'WORKSHOP_ARTIFACT_REDIS_PROVIDER_FAILED' as const });
          }
          throw error;
        }
        let json: unknown;
        try {
          json = decodeScriptJson(response);
        } catch (error) {
          if (error instanceof TypeError || error instanceof SyntaxError) {
            Object.assign(error, { code: 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID' as const });
          }
          throw error;
        }
        const decoded = countSnapshotResultSchemaV1.parse(json);
        if (decoded.data.kind === 'failure') {
          throw Object.assign(new Error('Artifact download count authority is unavailable'), {
            code: 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_REJECTED' as const,
          });
        }
        const counts = new Map<string, number>();
        for (const [packageId, count] of decoded.data.counts) {
          if (counts.has(packageId)) {
            throw Object.assign(new TypeError('Artifact count snapshot contains duplicate packages'), {
              code: 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID' as const,
            });
          }
          counts.set(packageId, count);
        }
        const asOf = new Date(decoded.data.redisNowMs);
        if (!Number.isFinite(asOf.getTime())) {
          throw Object.assign(new RangeError('Invalid time value'), {
            code: 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID' as const,
          });
        }
        return Object.freeze({
          asOf: asOf.toISOString(),
          counts,
        });
      },
    }),
  });
}

type ArtifactRedisConfig = Readonly<{
  url: string;
  token: string;
}>;

function createUpstashArtifactRedisClient(config: ArtifactRedisConfig): Redis {
  const url = z.url().startsWith('https://').parse(config.url);
  const token = z.string().min(1).max(4_096).regex(/^\S+$/u).parse(config.token);
  return new Redis({
    url,
    token,
    // Lua scripts return a versioned JSON envelope that this boundary decodes
    // and validates itself. Preserve the raw string instead of letting the SDK
    // eagerly turn it into an unvalidated object.
    automaticDeserialization: false,
    retry: { retries: 0 },
    enableAutoPipelining: false,
    enableTelemetry: false,
    signal: () => AbortSignal.timeout(ARTIFACT_REDIS_DEADLINE_MS),
  });
}

export function createUpstashArtifactRedisBoundary(
  config: ArtifactRedisConfig,
): ArtifactRedisBoundary {
  return createUpstashArtifactRedisClient(config);
}

export async function probeArtifactRedisReadinessFromClient(
  redis: Readonly<{ ping(): Promise<unknown> }>,
): Promise<void> {
  const response = await withArtifactRedisDeadline(redis.ping());
  if (response !== 'PONG') {
    throw new Error('Artifact Redis readiness response is invalid');
  }
}

export async function probeUpstashArtifactRedisReadiness(
  config: ArtifactRedisConfig,
): Promise<void> {
  await probeArtifactRedisReadinessFromClient(
    createUpstashArtifactRedisClient(config),
  );
}

export function readArtifactRedisConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Readonly<{ url: string; token: string }> {
  return Object.freeze({
    url: z.url().startsWith('https://').parse(environment.KV_REST_API_URL),
    token: z.string().min(1).max(4_096).regex(/^\S+$/u)
      .parse(environment.KV_REST_API_TOKEN),
  });
}
