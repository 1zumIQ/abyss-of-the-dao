import { describe, expect, it } from 'vitest';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  APPLAUSE_SCHEMA_VERSION,
} from './contracts';
import {
  decodeApplauseWeeklySnapshot,
  parseApplausePostResponse,
  parseApplauseRankingResponse,
  parseApplauseWeeklyResponse,
} from './client-response';

const first = ACTIVE_APPLAUSE_CHARACTERS[0];
const periods = { day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026' };
const counts = { day: 1, week: 2, month: 3, year: 4, total: 5 };

function weeklyCharacters() {
  return ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
    characterId: character.characterId,
    week: index,
  }));
}

describe('applause client response validation', () => {
  it('tolerates an unregistered character but rejects a retired one', () => {
    const withCharacter = (characterId: number) => parseApplauseWeeklyResponse({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        asOf: '2026-07-10T12:00:00.000Z',
        timezone: 'Asia/Shanghai',
        periods: { week: periods.week },
        characters: [...weeklyCharacters(), { characterId, week: 1 }]
          .sort((left, right) => left.characterId - right.characterId),
      },
    });
    expect(withCharacter(Number.MAX_SAFE_INTEGER)?.characters).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length + 1);
    const retired = APPLAUSE_CHARACTERS.find((character) => character.status === 'retired');
    if (retired) expect(withCharacter(retired.characterId)).toBeNull();
  });

  it('retains future characters and rejects a retired flat full ranking response', () => {
    const characters = ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
      characterId: character.characterId,
      counts,
    }));
    const data = {
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods,
      characters: [...characters, { characterId: 999_999, counts }],
    };
    expect(parseApplauseRankingResponse({ schemaVersion: APPLAUSE_SCHEMA_VERSION, data })?.characters)
      .toEqual([...characters, { characterId: 999_999, counts }]);
    expect(parseApplauseRankingResponse({ schemaVersion: 1, ...data })).toBeNull();
  });

  it('decodes the current ranking envelope and strips additive unknown fields', () => {
    const characters = ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
      characterId: character.characterId,
      counts: { ...counts, futureCount: 99 },
      futureCharacterField: true,
    }));
    const parsed = parseApplauseRankingResponse({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        asOf: '2026-07-10T12:00:00.000Z',
        timezone: 'Asia/Shanghai',
        periods: { ...periods, futurePeriod: 'future' },
        characters,
        futureDataField: true,
      },
      futureEnvelopeField: true,
    });

    expect(parsed).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods,
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
        characterId: character.characterId,
        counts,
      })),
    });
  });

  it.each([
    ...[-1, Number.MAX_SAFE_INTEGER + 1].map((total) => ({
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
        characterId: character.characterId,
        counts: index === 0 ? { ...counts, total } : counts,
      })),
    })),
    { characters: [{ characterId: first.characterId, counts }] },
    { periods: { ...periods, day: '2026-07-09' } },
  ])('rejects malformed, incomplete, or inconsistent full response %p', (patch) => {
    expect(parseApplauseRankingResponse({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        asOf: '2026-07-10T12:00:00.000Z',
        timezone: 'Asia/Shanghai',
        periods,
        characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
          characterId: character.characterId,
          counts,
        })),
        ...patch,
      },
    })).toBeNull();
  });

  it('retains future weekly characters and rejects retired flat and featured v2 bodies', () => {
    const asOf = '2026-07-10T12:00:00.000Z';
    const characters = weeklyCharacters();
    const future = { characterId: 999_999, week: 2 };
    const data = {
      asOf,
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters: [...characters, future],
    };
    const featuredTopByVersion = { v52: { state: 'ready', source: 'current' } };

    expect(parseApplauseWeeklyResponse({ schemaVersion: APPLAUSE_SCHEMA_VERSION, data })?.characters)
      .toEqual([...characters, future]);
    expect(parseApplauseWeeklyResponse({ schemaVersion: 1, ...data, featuredTopByVersion })).toBeNull();
    expect(parseApplauseWeeklyResponse({
      schemaVersion: 2,
      data: { ...data, featuredTopByVersion },
    })).toBeNull();
  });

  it('decodes the current weekly envelope and strips additive unknown fields', () => {
    const parsed = parseApplauseWeeklyResponse({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        asOf: '2026-07-10T12:00:00.000Z',
        timezone: 'Asia/Shanghai',
        periods: { week: '2026-W28' },
        characters: weeklyCharacters(),
        futureDataField: true,
      },
      futureEnvelopeField: true,
    });

    expect(parsed).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters: weeklyCharacters(),
    });
  });

  it('rejects incomplete, unsorted, or period-drifted weekly snapshots', () => {
    const characters = weeklyCharacters();
    const response = {
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        asOf: '2026-07-10T12:00:00.000Z',
        timezone: 'Asia/Shanghai',
        periods: { week: '2026-W28' },
        characters,
      },
    };
    expect(parseApplauseWeeklyResponse({
      ...response,
      data: { ...response.data, characters: characters.slice(1) },
    })).toBeNull();
    const closedWeek = {
      ...response,
      data: { ...response.data, periods: { week: '2026-W27' } },
    };
    expect(parseApplauseWeeklyResponse(closedWeek)).toBeNull();
    expect(decodeApplauseWeeklySnapshot(closedWeek)?.periods.week).toBe('2026-W27');
    expect(parseApplauseWeeklyResponse({
      ...response,
      data: { ...response.data, characters: [...characters].reverse() },
    })).toBeNull();
  });

  it('requires POST applied entries to match request order and deltas exactly', () => {
    const expected = [
      { characterId: ACTIVE_APPLAUSE_CHARACTERS[1].characterId, delta: 2 },
      { characterId: first.characterId, delta: 1 },
    ];
    const data = {
      appliedAt: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods,
      applied: expected.map((increment) => ({ ...increment, counts })),
    };
    expect(parseApplausePostResponse({ schemaVersion: APPLAUSE_SCHEMA_VERSION, data }, expected))
      .not.toBeNull();
    expect(parseApplausePostResponse({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { ...data, applied: [...data.applied].reverse() },
    }, expected)).toBeNull();
    expect(parseApplausePostResponse({ schemaVersion: 1, ...data }, expected)).toBeNull();
  });
});
