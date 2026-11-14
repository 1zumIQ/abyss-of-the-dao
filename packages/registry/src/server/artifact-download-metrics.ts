import 'server-only';

import { createHash } from 'node:crypto';

import { z } from 'zod';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { sha256Schema, packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import type { RedisScriptRunner } from '@daoyuan/redis/server';

const redisIntegerSchema = z.union([
  z.number(),
  z.string().regex(/^(?:0|[1-9]\d*)$/u).transform(Number),
]).pipe(z.number().int().safe().nonnegative());

const countResultSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({ kind: z.enum(['success', 'failure']) }),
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
local marker = redis.call("GET", KEYS[1])
if marker ~= false and marker ~= nil then
  if marker ~= "1" then return failure() end
  return result({kind="success"})
end
local old = canonical_integer(redis.call("HGET", KEYS[2], ARGV[2]))
if old == nil or old >= MAX_SAFE then return failure() end
local ttl = (day + 1) * DAY_MS - BEIJING_OFFSET_MS - now + 1000
if ttl < 1 then return failure() end
redis.call("SET", KEYS[1], "1", "PX", ttl)
redis.call("HSET", KEYS[2], ARGV[2], old + 1)
return result({kind="success"})
`;

const SNAPSHOT_SCRIPT = String.raw`#!lua flags=no-writes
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

export function createRedisArtifactDownloadCounts(options: Readonly<{
  environment: 'preview' | 'production';
  redis: RedisScriptRunner;
}>): ArtifactDownloadCountAuthority {
  const countScript = options.redis.createScript(COUNT_SCRIPT);
  const snapshotScript = options.redis.createScript(SNAPSHOT_SCRIPT);
  const namespace = `workshop:artifact-download:v1:${options.environment}`;
  const countsKey = `${namespace}:counts`;

  return Object.freeze({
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
        await countScript.execute(
          [`${namespace}:dedupe:${day}:${eventIdentity}`, countsKey],
          [String(day), input.packageId],
        ),
      ));
      if (decoded.data.kind === 'failure') {
        throw new Error('Artifact download count authority is unavailable');
      }
    },
    async readSnapshot() {
      let response: unknown;
      try {
        response = await snapshotScript.execute([countsKey], []);
      } catch (error) {
        if (error instanceof Error && error.name === 'TimeoutError') {
          throw Object.assign(new Error('Artifact Redis operation timed out', { cause: error }), {
            code: 'WORKSHOP_ARTIFACT_REDIS_TIMEOUT' as const,
          });
        } else if (error instanceof Error && error.name === 'UpstashJSONParseError') {
          Object.assign(error, { code: 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID' as const });
        } else if (error instanceof Error && error.name === 'UpstashError') {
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
  });
}
