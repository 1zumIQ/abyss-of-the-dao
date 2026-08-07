import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getActiveApplauseCharacterById,
  getApplauseCharacterById,
  getBeijingPeriods,
  periodsMatchInstant,
  type ApplauseCharacterIdentity,
} from '@daoyuan/catalog/applause/domain';
import { z } from 'zod';
import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseFeaturedTop,
  type ApplauseIncrement,
  type ApplausePeriods,
  type ApplausePostResponse,
  type ApplauseRankingResponse,
  type ApplauseWeeklyPeriods,
  type ApplauseWeeklySnapshot,
} from './contracts';
import {
  applausePostResponseCodec,
  applauseRankingResponseCodec,
  applauseWeeklyResponseCodec,
} from './wire-codecs';

const nonNegativeSafeIntegerSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positiveSafeIntegerSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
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

/**
 * Decodes a wire featured Top N value. The `current` source was a historical
 * client fallback and is migrated to `unavailable` on read: the Gallery now
 * receives the previous-week Top N as SSR data and never derives one locally.
 */
export function parseFeaturedTop(
  value: unknown,
  previousWeekId: string,
): ApplauseFeaturedTop | null {
  const decoded = featuredTopSchema.safeParse(value);
  if (!decoded.success) return null;
  if (decoded.data.state === 'unavailable') return decoded.data;
  if (decoded.data.source !== 'previous') return { state: 'unavailable' };

  if (
    decoded.data.weekId !== previousWeekId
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

export function parseApplauseWeeklyResponse(
  value: unknown,
): ApplauseWeeklySnapshot | null {
  const decoded = applauseWeeklyResponseCodec.safeDecode(value);
  if (!decoded.success) return null;
  const data = decoded.data.data;
  const authorityAtMs = parseCanonicalIsoTimestamp(data.asOf);
  if (authorityAtMs === null) return null;
  const periods = parseWeeklyPeriods(data.periods, authorityAtMs);
  if (!periods) return null;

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
