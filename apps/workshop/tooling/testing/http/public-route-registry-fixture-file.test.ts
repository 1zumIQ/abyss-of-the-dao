import { describe, expect, it } from 'vitest';

import {
  decodePublicRouteRegistryFixture,
  encodePublicRouteRegistryFixture,
} from './public-route-registry-fixture-file';

/**
 * Frozen bytes of the v1 fixture-file writer. The persisted envelope is a
 * single-version lineage whose shape has stayed stable since introduction, so
 * one fixture pins those bytes through the public decode boundary.
 */
const frozenPublicRouteRegistryFixtureV1 = `{"schemaVersion":1,"data":{"contentBaseUrl":"https://content.workshop.test/","currentPathname":"/workshop-static/registry/v1/current.json","descriptorBase64":"QUJDREVG","indexBase64":"QUJDREVG","indexPathname":"/workshop-static/registry/v1/index.json","trustedPublicKeyRegistry":"test-trusted-public-key-registry"}}`;
const descriptorBytes = new Uint8Array([65, 66, 67, 68, 69, 70]);

describe('public route registry fixture file codec', () => {
  it('reads frozen v1 fixture-file bytes without reinterpretation', () => {
    const fixture = decodePublicRouteRegistryFixture(frozenPublicRouteRegistryFixtureV1);

    expect(fixture.contentBaseUrl).toBe('https://content.workshop.test/');
    expect(fixture.currentPathname).toBe('/workshop-static/registry/v1/current.json');
    expect(fixture.indexPathname).toBe('/workshop-static/registry/v1/index.json');
    expect(fixture.trustedPublicKeyRegistry).toBe('test-trusted-public-key-registry');
    // The base64 payload is transparently mapped back to its registry bytes.
    expect(Array.from(fixture.descriptorBytes)).toEqual([...descriptorBytes]);
    expect(Array.from(fixture.indexBytes)).toEqual([...descriptorBytes]);
  });

  it('round-trips the current writer through the same v1 envelope', () => {
    const encoded = encodePublicRouteRegistryFixture({
      contentBaseUrl: 'https://content.workshop.test/',
      currentPathname: '/workshop-static/registry/v1/current.json',
      descriptorBytes,
      indexBytes: descriptorBytes,
      indexPathname: '/workshop-static/registry/v1/index.json',
      trustedPublicKeyRegistry: 'test-trusted-public-key-registry',
    });

    const decoded = decodePublicRouteRegistryFixture(encoded);
    expect(decoded.descriptorBytes).toEqual(descriptorBytes);
    expect(JSON.parse(encoded)).toMatchObject({ schemaVersion: 1 });
  });
});
