import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { createHash } from 'node:crypto';

import * as z from 'zod';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { sha256Schema, packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import type { RedisStore } from '@daoyuan/redis/server';
import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';

import { portStep } from '@daoyuan/effect-kit/ports';

const redisIntegerSchema = z.union([
  z.number(),
  z.string().regex(/^(?:0|[1-9]\d*)$/u).transform(Number),
]).pipe(z.number().int().safe().nonnegative());

const countResultSchemaV2 = z.strictObject({
  schemaVersion: z.literal(2),
  data: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('success') }),
    z.strictObject({ kind: z.literal('day-mismatch'), day: z.number().int().nonnegative() }),
    z.strictObject({
      kind: z.literal('failure'),
      reason: z.enum(['invalid-command', 'invalid-time', 'corrupt-marker', 'invalid-count']),
    }),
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

const COUNT_SCRIPT = String.raw`#!lua flags=allow-key-locking
local MAX_SAFE = 9007199254740991
local BEIJING_OFFSET_MS = 28800000
local DAY_MS = 86400000
local function result(data) return cjson.encode({schemaVersion=2,data=data}) end
local function failure(reason) return result({kind="failure",reason=reason}) end
local function canonical_integer(raw)
  if raw == false or raw == nil then return 0 end
  if type(raw) ~= "string"
    or (raw ~= "0" and string.match(raw, "^[1-9][0-9]*$") == nil) then return nil end
  local value = tonumber(raw)
  if value == nil or value < 0 or value > MAX_SAFE or value % 1 ~= 0 then return nil end
  return value
end
if #KEYS ~= 2 or #ARGV ~= 2 then return failure("invalid-command") end
local expected_day = canonical_integer(ARGV[1])
if expected_day == nil or type(ARGV[2]) ~= "string" or string.len(ARGV[2]) < 1 then
  return failure("invalid-command")
end
local time = redis.call("TIME")
if type(time) ~= "table" or #time ~= 2 then return failure("invalid-time") end
local seconds = tonumber(time[1])
local micros = tonumber(time[2])
if seconds == nil or micros == nil or seconds < 0 or micros < 0 or micros > 999999 then
  return failure("invalid-time")
end
local now = seconds * 1000 + math.floor(micros / 1000)
local day = math.floor((now + BEIJING_OFFSET_MS) / DAY_MS)
if now > MAX_SAFE then return failure("invalid-time") end
-- The caller may retry on this result because neither key has been touched.
if day ~= expected_day then return result({kind="day-mismatch",day=day}) end
local marker = redis.call("GET", KEYS[1])
if marker then
  if marker ~= "1" then return failure("corrupt-marker") end
  return result({kind="success"})
end
local old = canonical_integer(redis.call("HGET", KEYS[2], ARGV[2]))
if old == nil or old >= MAX_SAFE then return failure("invalid-count") end
local ttl = (day + 1) * DAY_MS - BEIJING_OFFSET_MS - now + 1000
if ttl < 1 then return failure("invalid-time") end
redis.call("SET", KEYS[1], "1", "PX", ttl)
redis.call("HSET", KEYS[2], ARGV[2], old + 1)
return result({kind="success"})
`;

const SNAPSHOT_SCRIPT = String.raw`#!lua flags=no-writes,allow-key-locking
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
-- Lua cjson encodes an empty table as an object.
if #values == 0 then
  return '{"schemaVersion":1,"data":{"kind":"snapshot","redisNowMs":'
    .. cjson.encode(now) .. ',"counts":[]}}'
end
local counts = {}
for index = 1, #values, 2 do
  counts[#counts + 1] = {values[index], values[index + 1]}
end
return result({kind="snapshot",redisNowMs=now,counts=counts})
`;

type ArtifactDownloadCountInput = Readonly<{
  identifier: string;
  packageId: string;
  version: string;
  artifactSha256: string;
  now: Date;
}>;

type ArtifactDownloadCountSnapshot = Readonly<{
  asOf: string;
  counts: ReadonlyMap<string, number>;
}>;

export interface ArtifactDownloadCountAuthority {
  record(input: ArtifactDownloadCountInput): Promise<void>;
  readSnapshot(): Promise<ArtifactDownloadCountSnapshot>;
}

const identifierSchema = z.string().regex(/^[0-9a-f]{64}$/u);

function requireIdentifier(value: string): string {
  return identifierSchema.parse(value);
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

function snapshotError(
  error: Error,
  code:
    | 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID'
    | 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_REJECTED'
    | 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID',
): Error {
  return Object.assign(error, { code });
}

/** What the snapshot script answered; every refusal carries the code that classifies it. */
function decodeCountSnapshot(response: unknown): ArtifactDownloadCountSnapshot {
  let json: unknown;
  try {
    json = decodeScriptJson(response);
  } catch (error) {
    throw error instanceof Error ? snapshotError(error, 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID') : error;
  }
  const { data } = countSnapshotResultSchemaV1.parse(json);
  if (data.kind === 'failure') {
    throw snapshotError(new Error('Artifact download count authority is unavailable'), 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_REJECTED');
  }
  const counts = new Map(data.counts);
  if (counts.size !== data.counts.length) {
    throw snapshotError(new TypeError('Artifact count snapshot contains duplicate packages'), 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID');
  }
  const asOf = new Date(data.redisNowMs);
  if (!Number.isFinite(asOf.getTime())) {
    throw snapshotError(new RangeError('Invalid time value'), 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID');
  }
  return Object.freeze({ asOf: asOf.toISOString(), counts });
}

export function createRedisArtifactDownloadCounts(options: Readonly<{
  environment: PackageReleaseEnvironment;
  redis: Pick<RedisStore, 'createScript' | 'runOperation'>;
}>): ArtifactDownloadCountAuthority {
  const countScript = options.redis.createScript(COUNT_SCRIPT);
  const snapshotScript = options.redis.createScript(SNAPSHOT_SCRIPT);
  const namespace = `workshop:artifact-download:v1:${options.environment}`;
  const countsKey = `${namespace}:counts`;


  const record = Effect.fn('registry.artifact-counts.record')(function* (input: ArtifactDownloadCountInput) {
    const identifier = requireIdentifier(input.identifier);
    const packageId = packageIdSchemaV1.parse(input.packageId);
    const version = packageVersionSchema.parse(input.version);
    const artifactSha256 = sha256Schema.parse(input.artifactSha256);
    const issuanceDay = beijingDayBucket(input.now);

    const recordDay = (day: number) => Effect.suspend(() => {
      const eventIdentity = createHash('sha256').update(
        [identifier, packageId, version, artifactSha256, String(day)].join('\0'), 'utf8',
      ).digest('hex');
      return portStep(() => countScript.execute(
        [`${namespace}:dedupe:${day}:${eventIdentity}`, countsKey],
        [String(day), packageId],
      ));
    }).pipe(Effect.flatMap((response) => Effect.try({
      try: () => countResultSchemaV2.parse(decodeScriptJson(response)).data,
      catch: (cause) => cause,
    })));

    const recordCount = Effect.gen(function* () {
      let result = yield* recordDay(issuanceDay);
      if (result.kind === 'day-mismatch' && result.day !== issuanceDay) {
        result = yield* recordDay(result.day);
      }
      if (result.kind !== 'success') {
        const reason = result.kind === 'failure' ? result.reason : result.kind;
        return yield* Effect.fail(Object.assign(new Error(`Artifact download count rejected: ${reason}`), { reason }));
      }
    });
    yield* Effect.tryPromise({
      try: (signal) => options.redis.runOperation(() => runPromise(recordCount, { signal })),
      catch: (cause) => cause,
    });
  });

  const readSnapshot = Effect.fn('registry.artifact-counts.read-snapshot')(function* () {
    const response = yield* Effect.tryPromise({
      try: () => snapshotScript.execute([countsKey], []),
      catch: (error) => {
        if (error instanceof Error && error.name === 'TimeoutError') {
          return Object.assign(new Error('Artifact Redis operation timed out', { cause: error }), {
            code: 'WORKSHOP_ARTIFACT_REDIS_TIMEOUT' as const,
          });
        } else if (error instanceof Error && error.name === 'UpstashJSONParseError') {
          Object.assign(error, { code: 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID' as const });
        } else if (error instanceof Error && error.name === 'UpstashError') {
          Object.assign(error, { code: 'WORKSHOP_ARTIFACT_REDIS_PROVIDER_FAILED' as const });
        }
        return error;
      },
    });
    return yield* Effect.try({ try: () => decodeCountSnapshot(response), catch: (cause) => cause });
  });

  return Object.freeze({
    record: (input: ArtifactDownloadCountInput) => runPromise(record(input)),
    readSnapshot: () => runPromise(readSnapshot()),
  });
}
