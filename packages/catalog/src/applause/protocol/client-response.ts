import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getActiveApplauseCharacterById,
  getApplauseCharacterById,
  getBeijingPeriods,
  getPreviousBeijingWeekId,
  periodsMatchInstant,
  type ApplauseCharacterIdentity,
} from '@daoyuan/catalog/applause/domain';
import { z } from 'zod';
import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseFeaturedTop,
  type ApplauseFeaturedTopByVersion,
  type ApplauseIncrement,
  type ApplausePeriods,
  type ApplausePostResponse,
  type ApplauseRankingResponse,
  type ApplauseWeeklyPeriods,
  type ApplauseWeeklySnapshot,
} from './contracts';
import {
  applauseFeaturedTopHeaderCodec,
  applausePostResponseCodec,
  applauseRankingResponseCodec,
  applauseWeeklyResponseCodec,
} from './wire-codecs';

const nonNegativeSafeIntegerSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positiveSafeIntegerSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const featuredTopByVersionSchema = z.record(z.string(), z.unknown());
const featuredTopSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unavailable') }),
  z.object({
    state: z.literal('ready'),
    source: z.enum(['previous', 'current']),
    weekId: z.string(),
    characters: z.array(z.object({
      characterId: positiveSafeIntegerSchema,
      week: nonNegativeSafeIntegerSchema,
    })),
  }),
]);

const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
});

export function parseCanonicalIsoTimestamp(value: unknown): number | null {
  const parsed = canonicalIsoTimestampSchema.safeParse(value);
  return parsed.success ? Date.parse(parsed.data) : null;
}

function parsePeriods(value: ApplausePeriods, authorityAtMs: number): ApplausePeriods | null {
  return periodsMatchInstant(value, authorityAtMs) ? value : null;
}

function parseWeeklyPeriods(
  value: ApplauseWeeklyPeriods,
  authorityAtMs: number,
): ApplauseWeeklyPeriods | null {
  const expected = getBeijingPeriods(new Date(authorityAtMs)).week;
  return value.week === expected ? value : null;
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

function parseFeaturedTop(
  value: unknown,
  currentWeekId: string,
  previousWeekId: string,
): ApplauseFeaturedTop | null {
  const decoded = featuredTopSchema.safeParse(value);
  if (!decoded.success) return null;
  if (decoded.data.state === 'unavailable') return decoded.data;

  const expectedWeekId = decoded.data.source === 'previous' ? previousWeekId : currentWeekId;
  if (
    decoded.data.weekId !== expectedWeekId
    || decoded.data.characters.length === 0
    || decoded.data.characters.length > APPLAUSE_FEATURED_TOP_LIMIT
  ) return null;

  const seenIds = new Set<number>();
  for (const character of decoded.data.characters) {
    if (
      !isApplauseResponseCharacterIdAllowed(character.characterId)
      || seenIds.has(character.characterId)
    ) return null;
    seenIds.add(character.characterId);
  }
  return decoded.data;
}

function parseFeaturedTopByVersion(
  value: unknown,
  currentWeekId: string,
  previousWeekId: string,
  publishedVersionKeys: readonly string[],
): ApplauseFeaturedTopByVersion {
  const parsedRecord = featuredTopByVersionSchema.safeParse(value);
  const record = parsedRecord.success ? parsedRecord.data : {};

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
    value = JSON.parse(rawHeader) as unknown;
  } catch {
    return undefined;
  }
  const decoded = applauseFeaturedTopHeaderCodec.safeDecode(value);
  if (!decoded.success || decoded.data.data.asOf !== asOf) return undefined;
  return parseFeaturedTopByVersion(
    decoded.data.data.featuredTopByVersion,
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
  const decoded = applauseWeeklyResponseCodec.safeDecode(value);
  if (!decoded.success) return null;
  const data = decoded.data.data;
  const authorityAtMs = parseCanonicalIsoTimestamp(data.asOf);
  if (authorityAtMs === null) return null;
  const periods = parseWeeklyPeriods(data.periods, authorityAtMs);
  if (!periods) return null;
  const previousWeekId = getPreviousBeijingWeekId(new Date(authorityAtMs));
  const featuredTopByVersion = parseFeaturedTopHeader(
    featuredTopHeader,
    data.asOf,
    periods.week,
    previousWeekId,
    publishedVersionKeys,
  ) ?? parseFeaturedTopByVersion(
    data.featuredTopByVersion,
    periods.week,
    previousWeekId,
    publishedVersionKeys,
  );

  const seenIds = new Set<number>();
  let previousId = -1;
  for (const character of data.characters) {
    if (
      character.characterId <= previousId
      || seenIds.has(character.characterId)
    ) return null;
    previousId = character.characterId;
    seenIds.add(character.characterId);
  }
  if (!validateCompleteCharacterIds(data.characters.map(({ characterId }) => characterId))) {
    return null;
  }
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf: data.asOf,
    timezone: data.timezone,
    periods,
    characters: data.characters,
    featuredTopByVersion,
  };
}

export function parseApplauseRankingResponse(value: unknown): ApplauseRankingResponse | null {
  const decoded = applauseRankingResponseCodec.safeDecode(value);
  if (!decoded.success) return null;
  const data = decoded.data.data;
  const authorityAtMs = parseCanonicalIsoTimestamp(data.asOf);
  if (authorityAtMs === null) return null;
  const periods = parsePeriods(data.periods, authorityAtMs);
  if (!periods) return null;

  let previousId = -1;
  for (const character of data.characters) {
    if (character.characterId <= previousId) return null;
    previousId = character.characterId;
  }
  if (!validateCompleteCharacterIds(data.characters.map(({ characterId }) => characterId))) {
    return null;
  }
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf: data.asOf,
    timezone: data.timezone,
    periods,
    characters: data.characters,
  };
}

export function parseApplausePostResponse(
  value: unknown,
  expected: readonly ApplauseIncrement[],
): ApplausePostResponse | null {
  const decoded = applausePostResponseCodec.safeDecode(value);
  if (!decoded.success) return null;
  const data = decoded.data.data;
  const authorityAtMs = parseCanonicalIsoTimestamp(data.appliedAt);
  if (authorityAtMs === null || data.applied.length !== expected.length) return null;
  const periods = parsePeriods(data.periods, authorityAtMs);
  if (!periods) return null;

  for (const [index, applied] of data.applied.entries()) {
    const increment = expected[index];
    if (
      applied.characterId !== increment.characterId
      || applied.delta !== increment.delta
    ) return null;
  }
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    appliedAt: data.appliedAt,
    timezone: data.timezone,
    periods,
    applied: data.applied,
  };
}
