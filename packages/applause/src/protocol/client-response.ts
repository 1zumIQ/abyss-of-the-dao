import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getActiveApplauseCharacterById,
  getApplauseCharacterById,
  type ApplauseCharacterIdentity,
} from '@daoyuan/content/character/registry';
import {
  getBeijingPeriods,
  periodsMatchInstant,
} from '@daoyuan/applause/domain';
import { z } from 'zod';
import {
  APPLAUSE_SCHEMA_VERSION,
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
