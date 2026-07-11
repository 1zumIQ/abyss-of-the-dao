import { ACTIVE_APPLAUSE_CHARACTERS } from './registry';
import {
  parseApplausePostResponse,
  parseApplauseRankingResponse,
  parseApplauseWeeklyResponse,
} from './client-response';

const first = ACTIVE_APPLAUSE_CHARACTERS[0];
const periods = { day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026' };
const counts = { day: 1, week: 2, month: 3, year: 4, total: 5 };

describe('applause client response validation', () => {
  it('accepts a strict full ranking response and retains future characters', () => {
    const characters = ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
      characterId: character.characterId,
      counts,
    }));
    expect(parseApplauseRankingResponse({
      schemaVersion: 1,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods,
      characters: [...characters, { characterId: 999_999, counts }],
    })?.characters).toEqual([...characters, { characterId: 999_999, counts }]);
  });

  it.each([
    { characters: [{ characterId: first.characterId, counts: { ...counts, total: -1 } }] },
    { characters: [{ characterId: first.characterId, counts: { ...counts, total: Number.MAX_SAFE_INTEGER + 1 } }] },
    { periods: { ...periods, day: '2026-07-09' } },
    { schemaVersion: 2 },
  ])('rejects malformed, incomplete, or inconsistent full response %p', (patch) => {
    expect(parseApplauseRankingResponse({
      schemaVersion: 1,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods,
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
        characterId: character.characterId,
        counts,
      })),
      ...patch,
    })).toBeNull();
  });

  it('accepts one complete weekly snapshot and retains structurally valid future characters', () => {
    const characters = ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
      characterId: character.characterId,
      week: index,
    }));
    const future = { characterId: 999_999, week: 2 };
    expect(parseApplauseWeeklyResponse({
      schemaVersion: 1,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters: [...characters, future],
    })?.characters).toEqual([...characters, future]);
  });

  it('rejects incomplete, unsorted, retired, or period-drifted weekly snapshots', () => {
    const characters = ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
      characterId: character.characterId,
      week: 1,
    }));
    const response = {
      schemaVersion: 1,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters,
    };
    expect(parseApplauseWeeklyResponse({ ...response, characters: characters.slice(1) })).toBeNull();
    expect(parseApplauseWeeklyResponse({ ...response, periods: { week: '2026-W27' } })).toBeNull();
    expect(parseApplauseWeeklyResponse({ ...response, characters: [...characters].reverse() })).toBeNull();
  });

  it('requires POST applied entries to match request order and deltas exactly', () => {
    const expected = [
      { characterId: ACTIVE_APPLAUSE_CHARACTERS[1].characterId, delta: 2 },
      { characterId: first.characterId, delta: 1 },
    ];
    const response = {
      schemaVersion: 1,
      appliedAt: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods,
      applied: expected.map((increment) => ({ ...increment, counts })),
    };
    expect(parseApplausePostResponse(response, expected)).not.toBeNull();
    expect(parseApplausePostResponse({
      ...response,
      applied: [...response.applied].reverse(),
    }, expected)).toBeNull();
  });
});
