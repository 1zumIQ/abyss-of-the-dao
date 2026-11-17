import { describe, expect, it } from 'vitest';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { decodeCanonicalBase64Url, encodeBase64Url } from '@daoyuan/schema/base64';
import {
  MIGRATION_MAX_FAVORITES,
  buildMigrationCode,
  buildMigrationImportUrl,
  createMigrationPayload,
  decodeMigrationCode,
  encodeMigrationPayload,
  isConfiguredLegacyOrigin,
  mergeImportedFavoriteLists,
  sanitizeReturnToPath,
  validateMigrationFavorites,
  type MigrationPayload,
} from "./preference-migration";
import { encodeFavoriteListPreference, favoriteListStorageCodec } from '../preference-storage-codecs';

function expectOk<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}

function encodeUnknownPayload(value: unknown): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function workshopEntryId(index: number): string {
  return `workshop:0198c0de-0000-7000-8000-${String(index).padStart(12, '0')}`;
}

function decodeUnknownPayload(code: string): unknown {
  const bytes = decodeCanonicalBase64Url(code);
  if (bytes === null) throw new TypeError('Expected a canonical migration code');
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}

describe('preference migration helpers', () => {
  it('encodes current envelopes and decodes normalized payloads with favorite entry IDs', () => {
    const code = expectOk(buildMigrationCode({
      favorites: ['wiki:139', 'wiki:2'],
      defaultVersion: 'v52',
      returnTo: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));

    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeUnknownPayload(code)).toEqual({
      schemaVersion: 3,
      data: {
        favorites: ['wiki:139', 'wiki:2'],
        defaultVersion: 'v52',
        returnTo: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
        exportedAt: '2026-07-02T00:00:00.000Z',
      },
    });
    expect(expectOk(decodeMigrationCode(code))).toEqual({
      favorites: ['wiki:139', 'wiki:2'],
      defaultVersion: 'v52',
      returnTo: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
      exportedAt: '2026-07-02T00:00:00.000Z',
    });
  });

  it('keeps Workshop favorites through export, import and merge', () => {
    const workshop = [workshopEntryId(1), workshopEntryId(2)];
    const code = expectOk(buildMigrationCode({
      favorites: [workshop[0], 'wiki:139', workshop[1]],
      returnTo: '/packages/dlc%3Adaoyuan.template_character',
      exportedAt: '2026-11-10T00:00:00.000Z',
    }));

    const { favorites } = expectOk(decodeMigrationCode(code));
    expect(favorites).toEqual([workshop[0], 'wiki:139', workshop[1]]);
    expect(mergeImportedFavoriteLists(favorites, [workshop[1]!, 'wiki:2']))
      .toEqual([workshop[0], 'wiki:139', workshop[1], 'wiki:2']);
    expect(favoriteListStorageCodec.decodeJson(encodeFavoriteListPreference(favorites)).data).toEqual(favorites);
  });

  it('converts v1 and v2 favorite names to entry IDs and strips unknown fields', () => {
    const fields = {
      defaultVersion: 'v51' as const,
      returnTo: '/v51',
      exportedAt: '2026-07-02T00:00:00.000Z',
    };
    const expected = { favorites: ['wiki:139'], ...fields };
    expect(expectOk(decodeMigrationCode(encodeUnknownPayload({
      schemaVersion: 1,
      favorites: ['韩立'],
      ...fields,
      ignored: true,
    })))).toEqual(expected);
    expect(expectOk(decodeMigrationCode(encodeUnknownPayload({
      schemaVersion: 2,
      data: { favorites: ['韩立'], ...fields, ignored: true },
      ignoredEnvelopeField: true,
    })))).toEqual(expected);
    expect(expectOk(decodeMigrationCode(encodeUnknownPayload({
      schemaVersion: 3,
      data: { ...expected, ignored: true },
      ignoredEnvelopeField: true,
    })))).toEqual(expected);
  });

  it('decodes the shipped legacy v1 migration code as frozen bytes', () => {
    // Frozen base64url transport bytes of the shipped v1 writer. They carry the
    // Example payload: schema version 1, two favorite names, a default version, a return path, and an export timestamp.
    const frozenMigrationPayloadV1Code =
      'eyJzY2hlbWFWZXJzaW9uIjoxLCJmYXZvcml0ZXMiOlsi6Z-p56uLIiwi5p6X6Iul5oKgIl0sImRlZmF1bHRWZXJzaW9uIjoidjUxIiwicmV0dXJuVG8iOiIvdjUxIiwiZXhwb3J0ZWRBdCI6IjIwMjYtMDctMDJUMDA6MDA6MDAuMDAwWiJ9';

    expect(expectOk(decodeMigrationCode(frozenMigrationPayloadV1Code))).toEqual({
      favorites: ['wiki:139', 'wiki:2'],
      defaultVersion: 'v51',
      returnTo: '/v51',
      exportedAt: '2026-07-02T00:00:00.000Z',
    });
  });

  it('decodes a v2 migration code as frozen bytes, dropping names the registry does not know', () => {
    // Base64url of {"schemaVersion":2,"data":{"favorites":["林若悠","云无羁","宫银叶","林若悠"],
    // "defaultVersion":"v54","returnTo":"/v54","exportedAt":"2026-10-01T00:00:00.000Z"}}.
    const frozenMigrationPayloadV2Code =
      'eyJzY2hlbWFWZXJzaW9uIjoyLCJkYXRhIjp7ImZhdm9yaXRlcyI6WyLmnpfoi6XmgqAiLCLkupHml6DnvoEiLCLlrqvpk7blj7YiLCLmnpfoi6XmgqAiXSwiZGVmYXVsdFZlcnNpb24iOiJ2NTQiLCJyZXR1cm5UbyI6Ii92NTQiLCJleHBvcnRlZEF0IjoiMjAyNi0xMC0wMVQwMDowMDowMC4wMDBaIn19';

    expect(expectOk(decodeMigrationCode(frozenMigrationPayloadV2Code))).toEqual({
      favorites: ['wiki:2', 'wiki:3'],
      defaultVersion: 'v54',
      returnTo: '/v54',
      exportedAt: '2026-10-01T00:00:00.000Z',
    });
  });

  it('rejects malformed base64url, malformed JSON, and unknown schema versions', () => {
    expect(decodeMigrationCode('not valid+code')).toMatchObject({ ok: false, code: 'invalid_migration_code_format' });

    const malformedJson = encodeBase64Url(new TextEncoder().encode('not-json'));
    expect(decodeMigrationCode(malformedJson)).toMatchObject({ ok: false, code: 'invalid_migration_code_content' });
    // 'bm90LWpzb24' with nonzero unused bits in its final character.
    expect(decodeMigrationCode('bm90LWpzb25')).toMatchObject({ ok: false, code: 'invalid_migration_code_format' });

    const unsupportedPayload = {
      schemaVersion: 4,
      data: {
        favorites: [],
        returnTo: '/v52',
        exportedAt: '2026-07-02T00:00:00.000Z',
      },
    };
    const unsupportedCode = encodeUnknownPayload(unsupportedPayload);

    expect(decodeMigrationCode(unsupportedCode)).toMatchObject({
      ok: false,
      code: 'unsupported_migration_code_version',
      error: 'Migration code version is not supported.',
    });
  });

  it('enforces the favorite count limit and requires entry IDs', () => {
    expect(validateMigrationFavorites(Array.from({ length: MIGRATION_MAX_FAVORITES + 1 }, (_, index) => `wiki:${index + 1}`))).toMatchObject({ ok: false, code: 'migration_favorite_limit_exceeded' });
    expect(validateMigrationFavorites(['韩立'])).toMatchObject({ ok: false, code: 'invalid_migration_favorites' });
  });

  it('keeps the v1 and v2 favorite name limits in their readers', () => {
    const fields = { returnTo: '/v52', exportedAt: '2026-07-02T00:00:00.000Z' };
    for (const favorites of [['a'.repeat(81)], Array.from({ length: 51 }, () => '韩立')]) {
      expect(decodeMigrationCode(encodeUnknownPayload({ schemaVersion: 1, favorites, ...fields })))
        .toMatchObject({ ok: false, code: 'invalid_migration_code_content' });
      expect(decodeMigrationCode(encodeUnknownPayload({ schemaVersion: 2, data: { favorites, ...fields } })))
        .toMatchObject({ ok: false, code: 'invalid_migration_code_content' });
    }
    expect(expectOk(decodeMigrationCode(encodeUnknownPayload({
      schemaVersion: 1,
      favorites: ['a'.repeat(80), '韩立'],
      ...fields,
    }))).favorites).toEqual(['wiki:139']);
  });

  it('rejects oversized encoded payloads', () => {
    const payload: MigrationPayload = {
      favorites: Array.from({ length: MIGRATION_MAX_FAVORITES }, (_, index) => workshopEntryId(index)),
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    };

    expect(encodeMigrationPayload(payload)).toMatchObject({ ok: false, code: 'migration_data_too_large_to_encode' });
  });

  it('validates safe return paths and falls back for unsafe values', () => {
    expect(sanitizeReturnToPath('/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female')).toBe('/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female');
    expect(sanitizeReturnToPath('//evil.example/path')).toBe(`/${DEFAULT_VERSION_KEY}`);
    expect(sanitizeReturnToPath('https://evil.example/v52')).toBe(`/${DEFAULT_VERSION_KEY}`);
    expect(sanitizeReturnToPath('/v52#secret')).toBe(`/${DEFAULT_VERSION_KEY}`);
  });

  it('merges imported favorites idempotently with imported order first', () => {
    expect(mergeImportedFavoriteLists(['wiki:139', 'wiki:2'], ['wiki:2', 'wiki:251'])).toEqual(['wiki:139', 'wiki:2', 'wiki:251']);
    expect(mergeImportedFavoriteLists(['wiki:139'], ['wiki:139'])).toEqual(['wiki:139']);
  });

  it('filters corrupt export favorites but rejects corrupt import favorites', () => {
    expect(expectOk(createMigrationPayload({
      favorites: ['wiki:139', 1, null, 'wiki:2'],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    })).favorites).toEqual(['wiki:139', 'wiki:2']);

    const validCode = expectOk(encodeMigrationPayload({
      favorites: ['wiki:139'],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));
    const decoded = expectOk(decodeMigrationCode(validCode));
    expect(decoded.favorites).toEqual(['wiki:139']);

    for (const favorites of [['wiki:139', 1], ['韩立']]) {
      expect(decodeMigrationCode(encodeUnknownPayload({
        schemaVersion: 3,
        data: { favorites, returnTo: '/v52', exportedAt: '2026-07-02T00:00:00.000Z' },
      }))).toMatchObject({ ok: false, code: 'invalid_migration_code_content' });
    }

    const corruptCode = encodeUnknownPayload({
      schemaVersion: 1,
      favorites: ['韩立', 1],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    });

    expect(decodeMigrationCode(corruptCode)).toMatchObject({ ok: false, code: 'invalid_migration_code_content' });
  });

  it('ignores invalid imported default versions instead of failing the import', () => {
    const invalidVersionPayload = {
      schemaVersion: 1,
      favorites: ['韩立'],
      defaultVersion: 'latest',
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    };
    const code = encodeUnknownPayload(invalidVersionPayload);

    expect(expectOk(decodeMigrationCode(code))).toEqual({
      favorites: ['wiki:139'],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    });
  });

  it('matches configured legacy origins and builds import URLs', () => {
    expect(isConfiguredLegacyOrigin('https://old.example/anything', 'https://old.example')).toBe(true);
    expect(isConfiguredLegacyOrigin('https://new.example', 'https://old.example')).toBe(false);
    expect(expectOk(buildMigrationImportUrl('https://new.example/base', 'abc'))).toBe('https://new.example/migrate#import=abc');
    expect(buildMigrationImportUrl('', 'abc')).toMatchObject({ ok: false, code: 'migration_domain_unconfigured' });
  });
});
