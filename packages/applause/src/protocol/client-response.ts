import { parseCanonicalIsoTimestamp } from '@daoyuan/schema/text';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getApplauseCharacterById,
} from '@daoyuan/content/character/registry';
import {
  getBeijingPeriods,
  periodsMatchInstant,
  type ApplauseIncrement,
} from '@daoyuan/applause/domain';
import { APPLAUSE_SCHEMA_VERSION } from './contracts';
import {
  type ApplausePostResponse,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
  applausePostResponseCodec,
  applauseRankingResponseCodec,
  applauseWeeklyResponseCodec,
} from './wire-codecs';

/** A newer server may name a character this build does not know, but never one it knows as retired. */
function isApplauseResponseCharacterIdAllowed(characterId: number): boolean {
  const registered = getApplauseCharacterById(characterId);
  return !registered || registered.status === 'active';
}

function validateRankedCharacters(characters: readonly { characterId: number }[]): boolean {
  let previousId = 0;
  const receivedIds = new Set<number>();
  for (const { characterId } of characters) {
    if (characterId <= previousId || !isApplauseResponseCharacterIdAllowed(characterId)) return false;
    previousId = characterId;
    receivedIds.add(characterId);
  }
  return ACTIVE_APPLAUSE_CHARACTERS.every(({ characterId }) => receivedIds.has(characterId));
}

export function parseApplauseWeeklyResponse(
  value: unknown,
): ApplauseWeeklySnapshot | null {
  return decodeWeeklySnapshot(value, true);
}

/** Internal snapshot validation; live HTTP responses also bind the period to asOf. */
export function decodeApplauseWeeklySnapshot(value: unknown): ApplauseWeeklySnapshot | null {
  return decodeWeeklySnapshot(value, false);
}

function decodeWeeklySnapshot(value: unknown, requireLiveWeek: boolean): ApplauseWeeklySnapshot | null {
  const decoded = applauseWeeklyResponseCodec.safeDecode(value);
  if (!decoded.success) return null;
  const data = decoded.data.data;
  const authorityAtMs = parseCanonicalIsoTimestamp(data.asOf);
  if (authorityAtMs === null) return null;
  if (requireLiveWeek && data.periods.week !== getBeijingPeriods(new Date(authorityAtMs)).week) return null;
  if (!validateRankedCharacters(data.characters)) return null;
  return { schemaVersion: APPLAUSE_SCHEMA_VERSION, ...data };
}

export function parseApplauseRankingResponse(value: unknown): ApplauseRankingResponse | null {
  const decoded = applauseRankingResponseCodec.safeDecode(value);
  if (!decoded.success) return null;
  const data = decoded.data.data;
  const authorityAtMs = parseCanonicalIsoTimestamp(data.asOf);
  if (authorityAtMs === null || !periodsMatchInstant(data.periods, authorityAtMs)) return null;
  if (!validateRankedCharacters(data.characters)) return null;
  return { schemaVersion: APPLAUSE_SCHEMA_VERSION, ...data };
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
  if (!periodsMatchInstant(data.periods, authorityAtMs)) return null;

  for (const [index, applied] of data.applied.entries()) {
    const increment = expected[index];
    if (
      applied.characterId !== increment.characterId
      || applied.delta !== increment.delta
    ) return null;
  }
  return { schemaVersion: APPLAUSE_SCHEMA_VERSION, ...data };
}
