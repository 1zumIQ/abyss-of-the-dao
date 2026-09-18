import { describe, expect, it } from 'vitest';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getPreviousBeijingWeekId,
  type ApplauseCharacterIdentity,
} from '@daoyuan/catalog/applause/domain';
import {
  APPLAUSE_SCHEMA_VERSION,
  APPLAUSE_FEATURED_TOP_LIMIT,
  type ApplauseFeaturedTop,
} from './contracts';
import {
  parseApplausePostResponse,
  parseApplauseRankingResponse,
  parseApplauseWeeklyResponse,
  parseFeaturedTop,
  isApplauseResponseIdentityAllowed,
} from './client-response';

const first = ACTIVE_APPLAUSE_CHARACTERS[0];
const periods = { day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026' };
const counts = { day: 1, week: 2, month: 3, year: 4, total: 5 };

function parsePublishedWeeklyResponse(value: unknown) {
  return parseApplauseWeeklyResponse(value);
}

function weeklyCharacters() {
  return ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
    characterId: character.characterId,
    week: index,
  }));
}

describe('applause client response validation', () => {
  it('rejects registered retired and staged-only active identities', () => {
    const published: ApplauseCharacterIdentity = {
      characterId: 2,
      name: '已发布人物',
      status: 'active',
    };
    const retired: ApplauseCharacterIdentity = {
      characterId: 3,
      name: '已退休人物',
      status: 'retired',
    };
    const staged: ApplauseCharacterIdentity = {
      characterId: 4,
      name: '仅 staged 人物',
      status: 'active',
    };

    expect(isApplauseResponseIdentityAllowed(published, published)).toBe(true);
    expect(isApplauseResponseIdentityAllowed(retired, undefined)).toBe(false);
    expect(isApplauseResponseIdentityAllowed(staged, undefined)).toBe(false);
    expect(isApplauseResponseIdentityAllowed(undefined, undefined)).toBe(true);
  });

  it('accepts a legacy flat full ranking response and retains future characters', () => {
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

  it('accepts legacy flat and Envelope v2 weekly bodies, migrating the featured Top N away', () => {
    const asOf = '2026-07-10T12:00:00.000Z';
    const characters = weeklyCharacters();
    const future = { characterId: 999_999, week: 2 };
    const legacy = {
      schemaVersion: 1,
      asOf,
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters: [...characters, future],
      featuredTopByVersion: { v52: { state: 'ready', source: 'current' } },
    };
    const v2 = {
      schemaVersion: 2,
      data: {
        asOf,
        timezone: 'Asia/Shanghai',
        periods: { week: '2026-W28' },
        characters: [...characters, future],
        featuredTopByVersion: { v52: { state: 'ready', source: 'current' } },
      },
    };

    for (const response of [legacy, v2]) {
      const parsed = parsePublishedWeeklyResponse(response);
      expect(parsed?.characters).toEqual([...characters, future]);
      expect(parsed).not.toHaveProperty('featuredTopByVersion');
    }
  });

  it('decodes the current weekly envelope and strips additive unknown fields', () => {
    const parsed = parsePublishedWeeklyResponse({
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

  it('rejects incomplete, unsorted, retired, or period-drifted weekly snapshots', () => {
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
    expect(parsePublishedWeeklyResponse({
      ...response,
      data: { ...response.data, characters: characters.slice(1) },
    })).toBeNull();
    expect(parsePublishedWeeklyResponse({
      ...response,
      data: { ...response.data, periods: { week: '2026-W27' } },
    })).toBeNull();
    expect(parsePublishedWeeklyResponse({
      ...response,
      data: { ...response.data, characters: [...characters].reverse() },
    })).toBeNull();
    expect(parsePublishedWeeklyResponse({ ...response, schemaVersion: 4 })).toBeNull();
  });

  it('parses featured Top N values only from the previous week', () => {
    const asOf = '2026-07-10T12:00:00.000Z';
    const previousWeekId = getPreviousBeijingWeekId(new Date(asOf));
    const ready: ApplauseFeaturedTop = {
      state: 'ready',
      source: 'previous',
      weekId: previousWeekId,
      characters: [{ characterId: first.characterId, week: 2 }],
    };
    const current: ApplauseFeaturedTop = {
      state: 'ready',
      source: 'current',
      weekId: '2026-W28',
      characters: [{ characterId: first.characterId, week: 2 }],
    };

    expect(parseFeaturedTop(ready, previousWeekId)).toEqual(ready);
    // Historical `current` source is migrated to unavailable on read.
    expect(parseFeaturedTop(current, previousWeekId)).toEqual({ state: 'unavailable' });
    expect(parseFeaturedTop({ ...ready, weekId: '2026-W28' }, previousWeekId)).toBeNull();
    expect(parseFeaturedTop({ ...ready, characters: [] }, previousWeekId)).toBeNull();
    expect(parseFeaturedTop({
      ...ready,
      characters: [
        { characterId: first.characterId, week: 2 },
        { characterId: first.characterId, week: 1 },
      ],
    }, previousWeekId)).toBeNull();
    expect(parseFeaturedTop({ ...ready, characters: [{ characterId: 999_999, week: 3 }] }, previousWeekId)).toEqual({
      ...ready,
      characters: [{ characterId: 999_999, week: 3 }],
    });
    // The cap is a hard read boundary: one entry past it is rejected rather
    // than silently trimmed.
    expect(parseFeaturedTop({
      ...ready,
      characters: Array.from({ length: APPLAUSE_FEATURED_TOP_LIMIT + 1 }, (_, index) => ({
        characterId: ACTIVE_APPLAUSE_CHARACTERS[index]!.characterId,
        week: 2,
      })),
    }, previousWeekId)).toBeNull();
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

    expect(parseApplausePostResponse({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        appliedAt: response.appliedAt,
        timezone: response.timezone,
        periods: response.periods,
        applied: response.applied,
      },
    }, expected)).not.toBeNull();
  });
});
