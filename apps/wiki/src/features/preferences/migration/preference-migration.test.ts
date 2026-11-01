import { describe, expect, it } from 'vitest';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import {
  MIGRATION_MAX_FAVORITES,
  MIGRATION_MAX_FAVORITE_NAME_LENGTH,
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

function expectOk<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}

function encodeUnknownPayload(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeUnknownPayload(code: string): unknown {
  const base64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64);
  return JSON.parse(new TextDecoder().decode(
    Uint8Array.from(binary, (character) => character.charCodeAt(0)),
  )) as unknown;
}

describe('preference migration helpers', () => {
  it('encodes current envelopes and decodes normalized payloads with Chinese favorite names', () => {
    const code = expectOk(buildMigrationCode({
      favorites: ['韩立', '林若悠'],
      defaultVersion: 'v52',
      returnTo: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));

    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeUnknownPayload(code)).toEqual({
      schemaVersion: 2,
      data: {
        favorites: ['韩立', '林若悠'],
        defaultVersion: 'v52',
        returnTo: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
        exportedAt: '2026-07-02T00:00:00.000Z',
      },
    });
    expect(expectOk(decodeMigrationCode(code))).toEqual({
      favorites: ['韩立', '林若悠'],
      defaultVersion: 'v52',
      returnTo: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
      exportedAt: '2026-07-02T00:00:00.000Z',
    });
  });

  it('normalizes legacy v1 and strips unknown current fields', () => {
    const expected = {
      favorites: ['韩立'],
      defaultVersion: 'v51' as const,
      returnTo: '/v51',
      exportedAt: '2026-07-02T00:00:00.000Z',
    };
    expect(expectOk(decodeMigrationCode(encodeUnknownPayload({
      schemaVersion: 1,
      ...expected,
      ignored: true,
    })))).toEqual(expected);
    expect(expectOk(decodeMigrationCode(encodeUnknownPayload({
      schemaVersion: 2,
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
      favorites: ['韩立', '林若悠'],
      defaultVersion: 'v51',
      returnTo: '/v51',
      exportedAt: '2026-07-02T00:00:00.000Z',
    });
  });

  it('rejects malformed base64url, malformed JSON, and unknown schema versions', () => {
    expect(decodeMigrationCode('not valid+code')).toMatchObject({ ok: false, code: 'invalid_migration_code_format' });

    const malformedJson = btoa('not-json').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    expect(decodeMigrationCode(malformedJson)).toMatchObject({ ok: false, code: 'invalid_migration_code_content' });

    const unsupportedPayload = {
      schemaVersion: 3,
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

  it('enforces favorite count and favorite name length limits', () => {
    expect(validateMigrationFavorites(Array.from({ length: MIGRATION_MAX_FAVORITES + 1 }, (_, index) => `角色${index}`))).toMatchObject({ ok: false, code: 'migration_favorite_limit_exceeded' });
    expect(validateMigrationFavorites(['a'.repeat(MIGRATION_MAX_FAVORITE_NAME_LENGTH + 1)])).toMatchObject({ ok: false, code: 'migration_favorite_name_too_long' });
  });

  it('rejects oversized encoded payloads', () => {
    const payload: MigrationPayload = {
      favorites: Array.from({ length: MIGRATION_MAX_FAVORITES }, (_, index) => `角色${String(index).padStart(2, '0')}${'很长'.repeat(8)}`),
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
    expect(mergeImportedFavoriteLists(['韩立', '林若悠'], ['林若悠', '乔梦玉'])).toEqual(['韩立', '林若悠', '乔梦玉']);
    expect(mergeImportedFavoriteLists(['韩立'], ['韩立'])).toEqual(['韩立']);
  });

  it('filters corrupt export favorites but rejects corrupt import favorites', () => {
    expect(expectOk(createMigrationPayload({
      favorites: ['韩立', 1, null, '林若悠'],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    })).favorites).toEqual(['韩立', '林若悠']);

    const validCode = expectOk(encodeMigrationPayload({
      favorites: ['韩立'] as string[],
      returnTo: '/v52',
      exportedAt: '2026-07-02T00:00:00.000Z',
    }));
    const decoded = expectOk(decodeMigrationCode(validCode));
    expect(decoded.favorites).toEqual(['韩立']);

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
      favorites: ['韩立'],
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
