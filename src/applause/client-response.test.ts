import { ACTIVE_APPLAUSE_CHARACTERS } from './registry';
import {
  parseApplauseBulkResponse,
  parseApplauseCharacterResponse,
  parseApplausePostResponse,
} from './client-response';

const first = ACTIVE_APPLAUSE_CHARACTERS[0];
const periods = { day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026' };
const counts = { day: 1, week: 2, month: 3, year: 4, total: 5 };

describe('applause client response validation', () => {
  it('accepts a strict single-character response', () => {
    expect(parseApplauseCharacterResponse({
      schemaVersion: 1,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods,
      counts,
      characterId: first.characterId,
      name: first.name,
    }, first)).not.toBeNull();
  });

  it.each([
    { counts: { ...counts, total: -1 } },
    { counts: { ...counts, total: Number.MAX_SAFE_INTEGER + 1 } },
    { periods: { ...periods, day: '2026-07-09' } },
    { schemaVersion: 2 },
    { name: `${first.name} ` },
  ])('rejects malformed or inconsistent single response %p', (patch) => {
    expect(parseApplauseCharacterResponse({
      schemaVersion: 1,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods,
      counts,
      characterId: first.characterId,
      name: first.name,
      ...patch,
    }, first)).toBeNull();
  });

  it('accepts one complete weekly snapshot and ignores structurally valid future characters', () => {
    const characters = ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
      characterId: character.characterId,
      name: character.name,
      week: index,
    }));
    expect(parseApplauseBulkResponse({
      schemaVersion: 1,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters: [
        ...characters,
        { characterId: 999_999, name: '未来人物', week: 2 },
      ],
    })?.characters).toEqual(characters);
  });

  it('rejects incomplete, period-drifted, or known-mapping-drifted weekly snapshots', () => {
    const characters = ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
      characterId: character.characterId,
      name: character.name,
      week: 1,
    }));
    const response = {
      schemaVersion: 1,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters,
    };
    expect(parseApplauseBulkResponse({ ...response, characters: characters.slice(1) })).toBeNull();
    expect(parseApplauseBulkResponse({ ...response, periods: { week: '2026-W27' } })).toBeNull();
    expect(parseApplauseBulkResponse({
      ...response,
      characters: [{ ...characters[0], name: '错误名称' }, ...characters.slice(1)],
    })).toBeNull();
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
