import { describe, expect, it } from 'vitest';

import {
  parseWorkshopRegistryPackageListQuery,
  parseWorkshopRegistryPublisherPackageListQuery,
  parseWorkshopRegistryTargetsQuery,
} from './query';

function request(path: string): Request {
  return new Request(`https://daoyuan.example${path}`);
}

describe('Workshop Registry query parsing', () => {
  it('normalizes package-list query values and applies V1 defaults', () => {
    expect(parseWorkshopRegistryPackageListQuery(request(
      '/workshop/api/registry/packages',
    ))).toEqual({
      schemaVersion: 1,
      data: { query: null, type: 'all', tag: null, cursor: null, limit: 30 },
    });
    expect(parseWorkshopRegistryPackageListQuery(request(
      '/workshop/api/registry/packages?schemaVersion=1&query=%20cafe%CC%81%20%09snow%20%20&type=mod&tag=character&cursor=abc_123&limit=100',
    ))).toEqual({
      schemaVersion: 1,
      data: {
        query: 'café snow',
        type: 'mod',
        tag: 'character',
        cursor: 'abc_123',
        limit: 100,
      },
    });
  });

  it.each([
    '?unknown=value',
    '?type=mod&type=mod',
    '?schemaVersion=2',
    '?type=MOD',
    '?tag=unknown',
    '?tag=story&tag=visual',
    '?limit=0',
    '?limit=01',
    '?limit=101',
    '?cursor=',
    '?cursor=not+base64url',
  ])('rejects an unknown, repeated, future, or non-canonical list query: %s', (query) => {
    expect(parseWorkshopRegistryPackageListQuery(request(
      `/workshop/api/registry/packages${query}`,
    ))).toBeNull();
  });

  it('keeps publisher pagination scoped to MOD search without a type input', () => {
    const path = '/workshop/api/registry/publishers/pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/packages';
    expect(parseWorkshopRegistryPublisherPackageListQuery(request(
      `${path}?query=%20snow%20&cursor=abc&limit=10`,
    ))).toEqual({
      schemaVersion: 1,
      data: { query: 'snow', cursor: 'abc', limit: 10 },
    });
    expect(parseWorkshopRegistryPublisherPackageListQuery(request(
      `${path}?type=mod`,
    ))).toBeNull();
    expect(parseWorkshopRegistryPublisherPackageListQuery(request(
      `${path}?query=snow&query=ice`,
    ))).toBeNull();
  });

  it('requires a bounded target search and accepts opaque pagination', () => {
    const path = '/workshop/api/registry/targets';
    expect(parseWorkshopRegistryTargetsQuery(request(path))).toBeNull();
    expect(parseWorkshopRegistryTargetsQuery(request(`${path}?query=%20%20`))).toBeNull();
    expect(parseWorkshopRegistryTargetsQuery(request(
      `${path}?schemaVersion=1&query=%20core%20&cursor=abc_123&limit=50`,
    ))).toEqual({
      schemaVersion: 1,
      data: { query: 'core', cursor: 'abc_123', limit: 50 },
    });
    expect(parseWorkshopRegistryTargetsQuery(request(`${path}?query=c`))).toBeNull();
    expect(parseWorkshopRegistryTargetsQuery(request(
      `${path}?query=${'a'.repeat(256)}`,
    ))).toEqual({
      schemaVersion: 1,
      data: { query: 'a'.repeat(256), cursor: null, limit: 20 },
    });
    expect(parseWorkshopRegistryTargetsQuery(request(
      `${path}?query=${'a'.repeat(257)}`,
    ))).toBeNull();
    expect(parseWorkshopRegistryTargetsQuery(request(`${path}?query=core&limit=51`)))
      .toBeNull();
    expect(parseWorkshopRegistryTargetsQuery(request(
      `${path}?query=core&query=snow`,
    ))).toBeNull();
  });
});
