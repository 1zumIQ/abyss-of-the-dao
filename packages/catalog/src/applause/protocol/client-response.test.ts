import { describe, expect, it } from 'vitest';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getBeijingPeriods,
  getPreviousBeijingWeekId,
  type ApplauseCharacterIdentity,
} from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import {
  APPLAUSE_FEATURED_TOP_HEADER_LEGACY_SCHEMA_VERSION,
  APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION,
  APPLAUSE_SCHEMA_VERSION,
} from './contracts';
import {
  parseApplausePostResponse,
  parseApplauseRankingResponse,
  parseApplauseWeeklyResponse,
  isApplauseResponseIdentityAllowed,
} from './client-response';

const first = ACTIVE_APPLAUSE_CHARACTERS[0];
const periods = { day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026' };
const counts = { day: 1, week: 2, month: 3, year: 4, total: 5 };

function parsePublishedWeeklyResponse(
  value: unknown,
  featuredTopHeader?: string | null,
) {
  return parseApplauseWeeklyResponse(value, featuredTopHeader, PUBLISHED_VERSION_KEYS);
}

function featuredTopByVersion(
  asOf = '2026-07-10T12:00:00.000Z',
  source: 'previous' | 'current' = 'current',
) {
  const date = new Date(asOf);
  const weekId = source === 'previous'
    ? getPreviousBeijingWeekId(date)
    : getBeijingPeriods(date).week;
  return Object.fromEntries(PUBLISHED_VERSION_KEYS.map((version) => [
    version,
    {
      state: 'ready',
      source,
      weekId,
      characters: [{ characterId: first.characterId, week: 2 }],
    },
  ]));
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

  it('accepts a legacy weekly body with current or legacy versioned headers', () => {
    const asOf = '2026-07-10T12:00:00.000Z';
    const characters = ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
      characterId: character.characterId,
      week: index,
    }));
    const future = { characterId: 999_999, week: 2 };
    const body = {
      schemaVersion: 1,
      asOf,
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters: [...characters, future],
    };
    const header = JSON.stringify({
      schemaVersion: APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION,
      data: {
        asOf,
        featuredTopByVersion: featuredTopByVersion(),
      },
    });

    const parsed = parsePublishedWeeklyResponse(body, header);
    expect(parsed?.characters).toEqual([...characters, future]);
    expect(parsed?.featuredTopByVersion.v52).toMatchObject({
      state: 'ready', source: 'current', weekId: '2026-W28',
    });
    expect(parsePublishedWeeklyResponse(body, JSON.stringify({
      schemaVersion: APPLAUSE_FEATURED_TOP_HEADER_LEGACY_SCHEMA_VERSION,
      asOf,
      featuredTopByVersion: featuredTopByVersion(),
    }))?.featuredTopByVersion.v52).toMatchObject({
      state: 'ready', source: 'current', weekId: '2026-W28',
    });
  });

  it('keeps legacy clients compatible when the featured header is absent or malformed', () => {
    const body = {
      schemaVersion: 1,
      asOf: '2026-07-10T12:00:00.000Z',
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
        characterId: character.characterId,
        week: 1,
      })),
    };

    expect(Object.values(
      parsePublishedWeeklyResponse(body)?.featuredTopByVersion ?? {},
    )).toEqual(PUBLISHED_VERSION_KEYS.map(() => ({ state: 'unavailable' })));
    expect(Object.values(
      parsePublishedWeeklyResponse(body, '{not-json')?.featuredTopByVersion ?? {},
    )).toEqual(PUBLISHED_VERSION_KEYS.map(() => ({ state: 'unavailable' })));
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
      featuredTopByVersion: featuredTopByVersion(),
    };
    expect(parsePublishedWeeklyResponse({ ...response, characters: characters.slice(1) })).toBeNull();
    expect(parsePublishedWeeklyResponse({ ...response, periods: { week: '2026-W27' } })).toBeNull();
    expect(parsePublishedWeeklyResponse({ ...response, characters: [...characters].reverse() })).toBeNull();
  });

  it('isolates invalid featured versions and ignores structurally valid future data', () => {
    const asOf = '2026-07-10T12:00:00.000Z';
    const response = {
      schemaVersion: 1,
      asOf,
      timezone: 'Asia/Shanghai',
      periods: { week: '2026-W28' },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
        characterId: character.characterId,
        week: 1,
      })),
      featuredTopByVersion: featuredTopByVersion(asOf, 'previous'),
    };
    expect(parsePublishedWeeklyResponse(response)?.featuredTopByVersion.v52).toEqual(
      expect.objectContaining({ source: 'previous', weekId: '2026-W27' }),
    );
    expect(parsePublishedWeeklyResponse(response, JSON.stringify({
      schemaVersion: APPLAUSE_FEATURED_TOP_HEADER_LEGACY_SCHEMA_VERSION,
      asOf,
      featuredTopByVersion: null,
    }))?.featuredTopByVersion.v52).toEqual(
      expect.objectContaining({ source: 'previous', weekId: '2026-W27' }),
    );

    const invalidWeek = JSON.parse(JSON.stringify(response)) as typeof response;
    invalidWeek.featuredTopByVersion.v52.weekId = '2026-W28';
    expect(parsePublishedWeeklyResponse(invalidWeek)?.featuredTopByVersion.v52).toEqual({
      state: 'unavailable',
    });
    expect(parsePublishedWeeklyResponse(invalidWeek)?.featuredTopByVersion.v51).toMatchObject({
      state: 'ready', source: 'previous',
    });

    const unknownVersion = JSON.parse(JSON.stringify(response)) as typeof response;
    Object.assign(unknownVersion.featuredTopByVersion, { v53: { state: 'unavailable' } });
    expect(parsePublishedWeeklyResponse(unknownVersion)?.featuredTopByVersion.v52).toMatchObject({
      state: 'ready', source: 'previous',
    });

    const futureCharacter = JSON.parse(JSON.stringify(response)) as typeof response;
    futureCharacter.featuredTopByVersion.v52.characters = [{ characterId: 999_999, week: 3 }];
    expect(parsePublishedWeeklyResponse(futureCharacter)?.featuredTopByVersion.v52).toMatchObject({
      state: 'ready',
      characters: [{ characterId: 999_999, week: 3 }],
    });

    const duplicateCharacters = JSON.parse(JSON.stringify(response)) as typeof response;
    duplicateCharacters.featuredTopByVersion.v52.characters = [
      { characterId: first.characterId, week: 2 },
      { characterId: first.characterId, week: 1 },
    ];
    expect(parsePublishedWeeklyResponse(duplicateCharacters)?.featuredTopByVersion.v52).toEqual({
      state: 'unavailable',
    });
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
