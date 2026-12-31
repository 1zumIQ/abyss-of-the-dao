import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { zoneOfPathname } from '@daoyuan/content/zones';

import {
  createRegistryLosslessCanonicalWireSchema,
  REGISTRY_CURRENT_PATHNAME_V1,
  REGISTRY_DISCOVERY_PATH_V1,
  registryContentUrl,
  registryIndexPathnameSchemaV1,
  registryIndexPathnameV1,
  registryOpeningDirectoryPathnameV1,
} from './authority';
import { registryOpeningDirectoryPathnameSchemaV1 } from './snapshot-common';

describe('Workshop Registry object pathnames', () => {
  const sha256 = 'a'.repeat(64);

  it('keeps the shipped V1 pathnames, served inside the Workshop zone', () => {
    expect(REGISTRY_CURRENT_PATHNAME_V1).toBe('workshop-static/registry/v1/current.json');
    expect(REGISTRY_DISCOVERY_PATH_V1).toBe('/workshop-static/registry/v1/current.json');
    expect(registryIndexPathnameV1(sha256)).toBe(`workshop-static/registry/v1/indexes/${sha256}.json`);
    expect(registryOpeningDirectoryPathnameV1(sha256))
      .toBe(`workshop-static/registry/v1/opening-directories/${sha256}.json`);
    expect(zoneOfPathname(REGISTRY_DISCOVERY_PATH_V1)).toBe('workshop');
  });

  it('accepts only the hash-addressed pathnames it builds', () => {
    expect(registryIndexPathnameSchemaV1.safeParse(registryIndexPathnameV1(sha256)).success).toBe(true);
    expect(registryOpeningDirectoryPathnameSchemaV1.safeParse(
      registryOpeningDirectoryPathnameV1(sha256),
    ).success).toBe(true);
    expect(registryIndexPathnameSchemaV1.safeParse(
      registryIndexPathnameV1(sha256).replace('.json', 'xjson'),
    ).success).toBe(false);
    expect(registryOpeningDirectoryPathnameSchemaV1.safeParse(
      registryIndexPathnameV1(sha256),
    ).success).toBe(false);
  });
});

describe('Registry content URLs', () => {
  const base = 'https://registry.example/content/';

  it('resolves a pathname inside the authenticated content base', () => {
    expect(registryContentUrl(base, 'packages/a/release-document.json'))
      .toBe(`${base}packages/a/release-document.json`);
  });

  it.each([
    '../escape.json',
    'packages/../../escape.json',
    '/escape.json',
    '//evil.example/a.json',
    'https://evil.example/a.json',
    'packages\\a.json',
  ])('refuses %s, which resolves elsewhere', (pathname) => {
    expect(registryContentUrl(base, pathname)).toBeNull();
  });
});

describe('Workshop Registry lossless canonical wire schema', () => {
  it('preserves domain issue paths', () => {
    const schema = createRegistryLosslessCanonicalWireSchema(z.object({
      payload: z.object({ value: z.string().min(2) }),
    }));

    const result = schema.safeParse({ payload: { value: '' } });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['payload', 'value'] }),
    ]);
  });

  it('rejects members stripped by the domain schema', () => {
    const schema = createRegistryLosslessCanonicalWireSchema(z.object({
      value: z.string(),
    }));

    const result = schema.safeParse({ value: 'kept', untrusted: true });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: [],
        message: 'Registry wire decoding must preserve every JSON member',
      }),
    ]);
  });

  it('applies canonical byte limits to UTF-8 bytes', () => {
    const schema = createRegistryLosslessCanonicalWireSchema(z.string(), {
      maxCanonicalByteLength: 4,
    });

    const result = schema.safeParse('道');

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: [],
        message: 'Registry canonical JSON exceeds 4 bytes',
      }),
    ]);
  });
});
