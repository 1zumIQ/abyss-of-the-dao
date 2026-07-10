import 'server-only';

import type { Redis } from '@upstash/redis';
import type { ApplauseCounts, ApplauseIncrement, ApplausePeriods } from '../../applause/contracts';
import type { ApplauseEnvironment } from './config';

const APPLAUSE_APPLY_SUCCESS = 1 as const;
const APPLAUSE_APPLY_FAILURE = 0 as const;

export const APPLAUSE_APPLY_SCRIPT = String.raw`
local MAX_SAFE = 9007199254740991
local SUCCESS = ${APPLAUSE_APPLY_SUCCESS}
local FAILURE = ${APPLAUSE_APPLY_FAILURE}

local function canonical_non_negative_integer(value)
  if value == false or value == nil then
    return 0
  end
  if type(value) ~= "string" then
    return nil
  end
  if value ~= "0" and string.match(value, "^[1-9][0-9]*$") == nil then
    return nil
  end
  local parsed = tonumber(value)
  if parsed == nil or parsed < 0 or parsed > MAX_SAFE or parsed % 1 ~= 0 then
    return nil
  end
  return parsed
end

if #KEYS ~= 5 or #ARGV == 0 or #ARGV % 2 ~= 0 then
  return { FAILURE }
end

local prepared = {}
local pair_count = #ARGV / 2
for pair_index = 1, pair_count do
  local id = ARGV[(pair_index - 1) * 2 + 1]
  local delta_text = ARGV[(pair_index - 1) * 2 + 2]
  if string.match(id, "^[1-9][0-9]*$") == nil or string.match(delta_text, "^[1-9][0-9]*$") == nil then
    return { FAILURE }
  end
  local delta = tonumber(delta_text)
  if delta == nil or delta < 1 or delta > 100 or delta % 1 ~= 0 then
    return { FAILURE }
  end

  for key_index = 1, 5 do
    local old = canonical_non_negative_integer(redis.call("HGET", KEYS[key_index], id))
    if old == nil or old + delta > MAX_SAFE then
      return { FAILURE }
    end
    prepared[(pair_index - 1) * 5 + key_index] = old + delta
  end
end

local result = { SUCCESS }
for pair_index = 1, pair_count do
  local id = ARGV[(pair_index - 1) * 2 + 1]
  local delta = tonumber(ARGV[(pair_index - 1) * 2 + 2])
  for key_index = 1, 5 do
    local value = redis.call("HINCRBY", KEYS[key_index], id, delta)
    result[#result + 1] = value
  end
end
return result
`;

type CountRedis = Pick<Redis, 'hmget' | 'multi' | 'eval'>;

export class ApplauseStorageError extends Error {
  constructor() {
    super('Applause storage operation failed');
    this.name = 'ApplauseStorageError';
  }
}

function diagnosticErrorDetails(error: unknown): {
  errorName: string;
  errorMessage: string;
  causeName?: string;
  causeMessage?: string;
} {
  if (!(error instanceof Error)) {
    return { errorName: 'NonError', errorMessage: 'Non-Error rejection' };
  }
  const cause = error.cause;
  return {
    errorName: error.name || 'Error',
    errorMessage: error.message,
    ...(cause instanceof Error
      ? {
          causeName: cause.name || 'Error',
          causeMessage: cause.message,
        }
      : {}),
  };
}

function diagnosticResultDetails(result: unknown): {
  resultType: string;
  resultLength?: number;
  resultMarker?: string;
  resultValueTypes?: string[];
} {
  if (!Array.isArray(result)) {
    return { resultType: result === null ? 'null' : typeof result };
  }
  const marker = result[0];
  return {
    resultType: 'array',
    resultLength: result.length,
    resultMarker: marker === APPLAUSE_APPLY_SUCCESS
      ? 'SUCCESS'
      : marker === APPLAUSE_APPLY_FAILURE
        ? 'PRECHECK_FAILED'
        : typeof marker,
    resultValueTypes: [...new Set(result.map((value) => (
      value === null ? 'null' : typeof value
    )))],
  };
}

function countKey(environment: ApplauseEnvironment, suffix: string): string {
  return `applause:v1:${environment}:${suffix}`;
}

export function getApplauseCountKeys(
  environment: ApplauseEnvironment,
  periods: ApplausePeriods,
): [string, string, string, string, string] {
  return [
    countKey(environment, `day:${periods.day}`),
    countKey(environment, `week:${periods.week}`),
    countKey(environment, `month:${periods.month}`),
    countKey(environment, `year:${periods.year}`),
    countKey(environment, 'total'),
  ];
}

function parseStoredCount(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 0) return value;
    throw new ApplauseStorageError();
  }
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)$/.test(value)) {
    throw new ApplauseStorageError();
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new ApplauseStorageError();
  return parsed;
}

function countsFromValues(values: readonly unknown[]): ApplauseCounts {
  if (values.length !== 5) throw new ApplauseStorageError();
  return {
    day: parseStoredCount(values[0]),
    week: parseStoredCount(values[1]),
    month: parseStoredCount(values[2]),
    year: parseStoredCount(values[3]),
    total: parseStoredCount(values[4]),
  };
}

export type AppliedCounts = ApplauseIncrement & { counts: ApplauseCounts };

export interface ApplauseCountStore {
  readTotals(characterIds: readonly number[]): Promise<Map<number, number>>;
  readCharacter(characterId: number, periods: ApplausePeriods): Promise<ApplauseCounts>;
  apply(increments: readonly ApplauseIncrement[], periods: ApplausePeriods): Promise<AppliedCounts[]>;
}

export class UpstashApplauseCountStore implements ApplauseCountStore {
  constructor(
    private readonly redis: CountRedis,
    private readonly environment: ApplauseEnvironment,
  ) {}

  async readTotals(characterIds: readonly number[]): Promise<Map<number, number>> {
    try {
      const fields = characterIds.map(String);
      const result = fields.length === 0
        ? null
        : await this.redis.hmget<Record<string, unknown>>(countKey(this.environment, 'total'), ...fields);
      const totals = new Map<number, number>();
      for (const characterId of characterIds) {
        totals.set(characterId, parseStoredCount(result?.[String(characterId)] ?? null));
      }
      return totals;
    } catch (error) {
      if (error instanceof ApplauseStorageError) throw error;
      throw new ApplauseStorageError();
    }
  }

  async readCharacter(characterId: number, periods: ApplausePeriods): Promise<ApplauseCounts> {
    try {
      const field = String(characterId);
      const keys = getApplauseCountKeys(this.environment, periods);
      const transaction = this.redis.multi();
      for (const key of keys) transaction.hget(key, field);
      const result = await transaction.exec();
      if (!Array.isArray(result)) throw new ApplauseStorageError();
      return countsFromValues(result);
    } catch (error) {
      if (error instanceof ApplauseStorageError) throw error;
      throw new ApplauseStorageError();
    }
  }

  async apply(
    increments: readonly ApplauseIncrement[],
    periods: ApplausePeriods,
  ): Promise<AppliedCounts[]> {
    const keys = getApplauseCountKeys(this.environment, periods);
    const args = increments.flatMap(({ characterId, delta }) => [String(characterId), String(delta)]);
    let result: unknown;
    try {
      result = await this.redis.eval<string[], unknown>(APPLAUSE_APPLY_SCRIPT, keys, args);
      if (
        !Array.isArray(result)
        || result[0] !== APPLAUSE_APPLY_SUCCESS
        || result.length !== 1 + increments.length * 5
      ) {
        throw new ApplauseStorageError();
      }
      const validatedResult = result;
      return increments.map((increment, index) => ({
        ...increment,
        counts: countsFromValues(validatedResult.slice(1 + index * 5, 1 + (index + 1) * 5)),
      }));
    } catch (error) {
      console.error(JSON.stringify({
        event: 'applause_store_failure',
        operation: 'apply',
        ...diagnosticErrorDetails(error),
        ...diagnosticResultDetails(result),
      }));
      if (error instanceof ApplauseStorageError) throw error;
      throw new ApplauseStorageError();
    }
  }
}
