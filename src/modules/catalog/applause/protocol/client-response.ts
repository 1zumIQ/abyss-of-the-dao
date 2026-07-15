import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION,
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
  type ApplauseWeeklySnapshot,
} from './contracts';
import {
  getBeijingPeriods,
  getPreviousBeijingWeekId,
  periodsMatchInstant,
} from '@/modules/catalog/applause/domain';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getActiveApplauseCharacterById,
  getApplauseCharacterById,
  type ApplauseCharacterIdentity,
} from '@/modules/catalog/applause/domain';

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

export function isApplauseResponseIdentityAllowed(
  registered: ApplauseCharacterIdentity | undefined,
  publishedActive: ApplauseCharacterIdentity | undefined,
): boolean {
  return !registered || Boolean(publishedActive);
}

function isApplauseResponseCharacterIdAllowed(characterId: number): boolean {
  return isApplauseResponseIdentityAllowed(
    getApplauseCharacterById(characterId),
    getActiveApplauseCharacterById(characterId),
  );
}

function validateCompleteCharacterIds(characterIds: readonly number[]): boolean {
  const receivedIds = new Set(characterIds);
  if (!ACTIVE_APPLAUSE_CHARACTERS.every(({ characterId }) => receivedIds.has(characterId))) {
    return false;
  }
  return characterIds.every(isApplauseResponseCharacterIdAllowed);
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
    if (
      !parsed
      || !isApplauseResponseCharacterIdAllowed(parsed.characterId)
      || seenIds.has(parsed.characterId)
    ) return null;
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
  publishedVersionKeys: readonly string[],
): ApplauseFeaturedTopByVersion {
  const record = isPlainObject(value) ? value : {};

  const featuredTopByVersion = {} as ApplauseFeaturedTopByVersion;
  for (const version of publishedVersionKeys) {
    featuredTopByVersion[version] = parseFeaturedTop(
      record[version],
      currentWeekId,
      previousWeekId,
    ) ?? { state: 'unavailable' };
  }
  return featuredTopByVersion;
}

function parseFeaturedTopHeader(
  rawHeader: string | null | undefined,
  asOf: string,
  currentWeekId: string,
  previousWeekId: string,
  publishedVersionKeys: readonly string[],
): ApplauseFeaturedTopByVersion | undefined {
  if (!rawHeader) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(rawHeader);
  } catch {
    return undefined;
  }
  if (
    !isPlainObject(value)
    || !hasExactKeys(value, ['schemaVersion', 'asOf', 'featuredTopByVersion'])
    || value.schemaVersion !== APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION
    || value.asOf !== asOf
    || !isPlainObject(value.featuredTopByVersion)
  ) return undefined;
  return parseFeaturedTopByVersion(
    value.featuredTopByVersion,
    currentWeekId,
    previousWeekId,
    publishedVersionKeys,
  );
}

export function parseApplauseWeeklyResponse(
  value: unknown,
  featuredTopHeader: string | null | undefined,
  publishedVersionKeys: readonly string[],
): ApplauseWeeklySnapshot | null {
  if (!isPlainObject(value)) return null;
  const legacyShape = hasExactKeys(value, [
    'schemaVersion', 'asOf', 'timezone', 'periods', 'characters',
  ]);
  const featuredShape = hasExactKeys(value, [
    'schemaVersion', 'asOf', 'timezone', 'periods', 'characters', 'featuredTopByVersion',
  ]);
  if (!legacyShape && !featuredShape) return null;
  const authorityAtMs = parseCanonicalIsoTimestamp(value.asOf);
  if (
    value.schemaVersion !== APPLAUSE_SCHEMA_VERSION
    || authorityAtMs === null
    || value.timezone !== 'Asia/Shanghai'
    || !Array.isArray(value.characters)
  ) return null;
  const periods = parseWeeklyPeriods(value.periods, authorityAtMs);
  if (!periods) return null;
  const previousWeekId = getPreviousBeijingWeekId(new Date(authorityAtMs));
  const featuredTopByVersion = parseFeaturedTopHeader(
    featuredTopHeader,
    value.asOf as string,
    periods.week,
    previousWeekId,
    publishedVersionKeys,
  ) ?? parseFeaturedTopByVersion(
    // Transitional compatibility with the already-deployed six-key body.
    featuredShape ? value.featuredTopByVersion : undefined,
    periods.week,
    previousWeekId,
    publishedVersionKeys,
  );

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
