import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  APPLAUSE_PERIOD_KEYS,
  APPLAUSE_SCHEMA_VERSION,
  isNonNegativeSafeInteger,
  type ApplauseCounts,
  type ApplauseFeaturedTop,
  type ApplauseFeaturedTopByVersion,
  type ApplauseIncrement,
  type ApplausePeriods,
  type ApplausePostResponse,
  type ApplauseRankingCharacter,
  type ApplauseRankingResponse,
  type ApplauseWeeklyCharacter,
  type ApplauseWeeklyPeriods,
  type ApplauseWeeklyResponse,
} from './contracts';
import {
  getBeijingPeriods,
  getPreviousBeijingWeekId,
  periodsMatchInstant,
} from './periods';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getApplauseCharacterById,
} from './registry';
import { CONCRETE_VERSION_KEYS } from '../config/versions';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && actual.every((key) => keys.includes(key));
}

export function parseCanonicalIsoTimestamp(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) return null;
  return timestamp;
}

function parsePeriods(value: unknown, authorityAtMs: number): ApplausePeriods | null {
  if (!isPlainObject(value) || !hasExactKeys(value, APPLAUSE_PERIOD_KEYS)) return null;
  const periods = value as Partial<ApplausePeriods>;
  if (!APPLAUSE_PERIOD_KEYS.every((period) => typeof periods[period] === 'string')) return null;
  const parsed = periods as ApplausePeriods;
  return periodsMatchInstant(parsed, authorityAtMs) ? parsed : null;
}

function parseCounts(value: unknown): ApplauseCounts | null {
  const keys = [...APPLAUSE_PERIOD_KEYS, 'total'] as const;
  if (!isPlainObject(value) || !hasExactKeys(value, keys)) return null;
  if (!keys.every((key) => isNonNegativeSafeInteger(value[key]))) return null;
  return value as ApplauseCounts;
}

function parseWeeklyPeriods(value: unknown, authorityAtMs: number): ApplauseWeeklyPeriods | null {
  if (!isPlainObject(value) || !hasExactKeys(value, ['week']) || typeof value.week !== 'string') {
    return null;
  }
  const expected = getBeijingPeriods(new Date(authorityAtMs)).week;
  return value.week === expected ? { week: value.week } : null;
}

function parseWeeklyCharacter(value: unknown): ApplauseWeeklyCharacter | null {
  if (!isPlainObject(value) || !hasExactKeys(value, ['characterId', 'week'])) return null;
  if (
    !Number.isSafeInteger(value.characterId)
    || (value.characterId as number) <= 0
    || !isNonNegativeSafeInteger(value.week)
  ) return null;
  return value as ApplauseWeeklyCharacter;
}

function validateCompleteCharacterIds(characterIds: readonly number[]): boolean {
  const receivedIds = new Set(characterIds);
  if (!ACTIVE_APPLAUSE_CHARACTERS.every(({ characterId }) => receivedIds.has(characterId))) {
    return false;
  }
  return characterIds.every((characterId) => {
    const known = getApplauseCharacterById(characterId);
    return !known || known.status === 'active';
  });
}

function parseFeaturedTopCharacters(value: unknown): ApplauseWeeklyCharacter[] | null {
  if (
    !Array.isArray(value)
    || value.length === 0
    || value.length > APPLAUSE_FEATURED_TOP_LIMIT
  ) return null;

  const characters: ApplauseWeeklyCharacter[] = [];
  const seenIds = new Set<number>();
  for (const raw of value) {
    const parsed = parseWeeklyCharacter(raw);
    const registered = parsed && getApplauseCharacterById(parsed.characterId);
    if (!parsed || registered?.status !== 'active' || seenIds.has(parsed.characterId)) return null;
    seenIds.add(parsed.characterId);
    characters.push(parsed);
  }
  return characters;
}

function parseFeaturedTop(
  value: unknown,
  currentWeekId: string,
  previousWeekId: string,
): ApplauseFeaturedTop | null {
  if (!isPlainObject(value) || typeof value.state !== 'string') return null;
  if (value.state === 'unavailable') {
    return hasExactKeys(value, ['state']) ? { state: 'unavailable' } : null;
  }
  if (
    value.state !== 'ready'
    || !hasExactKeys(value, ['state', 'source', 'weekId', 'characters'])
    || (value.source !== 'previous' && value.source !== 'current')
    || typeof value.weekId !== 'string'
    || value.weekId !== (value.source === 'previous' ? previousWeekId : currentWeekId)
  ) return null;

  const characters = parseFeaturedTopCharacters(value.characters);
  if (!characters) return null;
  return {
    state: 'ready',
    source: value.source,
    weekId: value.weekId,
    characters,
  };
}

function parseFeaturedTopByVersion(
  value: unknown,
  currentWeekId: string,
  previousWeekId: string,
): ApplauseFeaturedTopByVersion | null {
  if (!isPlainObject(value) || !hasExactKeys(value, CONCRETE_VERSION_KEYS)) return null;

  const featuredTopByVersion = {} as ApplauseFeaturedTopByVersion;
  for (const version of CONCRETE_VERSION_KEYS) {
    const featuredTop = parseFeaturedTop(value[version], currentWeekId, previousWeekId);
    if (!featuredTop) return null;
    featuredTopByVersion[version] = featuredTop;
  }
  return featuredTopByVersion;
}

export function parseApplauseWeeklyResponse(value: unknown): ApplauseWeeklyResponse | null {
  if (!isPlainObject(value) || !hasExactKeys(value, [
    'schemaVersion', 'asOf', 'timezone', 'periods', 'characters', 'featuredTopByVersion',
  ])) return null;
  const authorityAtMs = parseCanonicalIsoTimestamp(value.asOf);
  if (
    value.schemaVersion !== APPLAUSE_SCHEMA_VERSION
    || authorityAtMs === null
    || value.timezone !== 'Asia/Shanghai'
    || !Array.isArray(value.characters)
  ) return null;
  const periods = parseWeeklyPeriods(value.periods, authorityAtMs);
  if (!periods) return null;
  const featuredTopByVersion = parseFeaturedTopByVersion(
    value.featuredTopByVersion,
    periods.week,
    getPreviousBeijingWeekId(new Date(authorityAtMs)),
  );
  if (!featuredTopByVersion) return null;

  const seenIds = new Set<number>();
  const characters: ApplauseWeeklyCharacter[] = [];
  let previousId = -1;
  for (const raw of value.characters) {
    const parsed = parseWeeklyCharacter(raw);
    if (!parsed || parsed.characterId <= previousId || seenIds.has(parsed.characterId)) return null;
    previousId = parsed.characterId;
    seenIds.add(parsed.characterId);
    characters.push(parsed);
  }
  if (!validateCompleteCharacterIds(characters.map(({ characterId }) => characterId))) return null;
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf: value.asOf as string,
    timezone: 'Asia/Shanghai',
    periods,
    characters,
    featuredTopByVersion,
  };
}

function parseRankingCharacter(value: unknown): ApplauseRankingCharacter | null {
  if (!isPlainObject(value) || !hasExactKeys(value, ['characterId', 'counts'])) return null;
  if (!Number.isSafeInteger(value.characterId) || (value.characterId as number) <= 0) return null;
  const counts = parseCounts(value.counts);
  return counts ? { characterId: value.characterId as number, counts } : null;
}

export function parseApplauseRankingResponse(value: unknown): ApplauseRankingResponse | null {
  if (!isPlainObject(value) || !hasExactKeys(value, [
    'schemaVersion', 'asOf', 'timezone', 'periods', 'characters',
  ])) return null;
  const authorityAtMs = parseCanonicalIsoTimestamp(value.asOf);
  if (
    value.schemaVersion !== APPLAUSE_SCHEMA_VERSION
    || authorityAtMs === null
    || value.timezone !== 'Asia/Shanghai'
    || !Array.isArray(value.characters)
  ) return null;
  const periods = parsePeriods(value.periods, authorityAtMs);
  if (!periods) return null;

  const characters: ApplauseRankingCharacter[] = [];
  let previousId = -1;
  for (const raw of value.characters) {
    const parsed = parseRankingCharacter(raw);
    if (!parsed || parsed.characterId <= previousId) return null;
    previousId = parsed.characterId;
    characters.push(parsed);
  }
  if (!validateCompleteCharacterIds(characters.map(({ characterId }) => characterId))) return null;
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf: value.asOf as string,
    timezone: 'Asia/Shanghai',
    periods,
    characters,
  };
}

export function parseApplausePostResponse(
  value: unknown,
  expected: readonly ApplauseIncrement[],
): ApplausePostResponse | null {
  if (!isPlainObject(value) || !hasExactKeys(value, [
    'schemaVersion', 'appliedAt', 'timezone', 'periods', 'applied',
  ])) return null;
  const authorityAtMs = parseCanonicalIsoTimestamp(value.appliedAt);
  if (
    value.schemaVersion !== APPLAUSE_SCHEMA_VERSION
    || authorityAtMs === null
    || value.timezone !== 'Asia/Shanghai'
    || !Array.isArray(value.applied)
    || value.applied.length !== expected.length
  ) return null;
  const periods = parsePeriods(value.periods, authorityAtMs);
  if (!periods) return null;

  const applied = value.applied.map((raw, index) => {
    if (!isPlainObject(raw) || !hasExactKeys(raw, ['characterId', 'delta', 'counts'])) return null;
    const increment = expected[index];
    const counts = parseCounts(raw.counts);
    if (raw.characterId !== increment.characterId || raw.delta !== increment.delta || !counts) return null;
    return { ...increment, counts };
  });
  if (applied.some((entry) => entry === null)) return null;
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    appliedAt: value.appliedAt as string,
    timezone: 'Asia/Shanghai',
    periods,
    applied: applied as ApplausePostResponse['applied'],
  };
}
