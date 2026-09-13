import { describe, expect, it } from 'vitest';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { decodeRegistryIndex } from './transport-rules-support';

const bytes = (value: unknown) => new TextEncoder().encode(requireCanonicalJson(value));
const base = { cardManifests: [], packages: [] };
const openingDirectory = { pathname: `workshop-static/registry/v1/opening-directories/${'a'.repeat(64)}.json`, sha256: 'a'.repeat(64), byteLength: 128 };

describe('Scripts Registry Index transport versions', () => {
  it('retains V1 without a directory', () => {
    expect(decodeRegistryIndex(bytes({ ...base, schemaVersion: 1 })).schemaVersion).toBe(1);
  });
  it.each([2, 3])('retains the V%s directory losslessly', schemaVersion => {
    const input = { ...base, schemaVersion, openingDirectory };
    expect(decodeRegistryIndex(bytes(input))).toEqual(input);
    expect(() => decodeRegistryIndex(bytes({ ...base, schemaVersion }))).toThrow();
  });
  it('rejects an added V1 directory and unknown future versions', () => {
    expect(() => decodeRegistryIndex(bytes({ ...base, schemaVersion: 1, openingDirectory }))).toThrow();
    expect(() => decodeRegistryIndex(bytes({ ...base, schemaVersion: 4, openingDirectory }))).toThrow();
  });
});
