import { describe, expect, it } from 'vitest';

import {
  CardManifestCatalogIntegrityError,
  validateCardManifestCatalogIntegrity,
} from './catalog-integrity';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from './testing/v52-partial-manifest.fixture';

const bridgeNode = {
  id: 'dlc:daoyuan.bridge',
  dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
  conflicts: {},
} as const;

function manifestWithComponentRelations(
  componentId: string,
  relations: Readonly<{
    dependencies?: Readonly<Record<string, string>>;
    conflicts?: Readonly<Record<string, string>>;
  }>,
) {
  const manifest = structuredClone(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data);
  manifest.components = manifest.components.map((component) => (
    component.id === componentId
      ? { ...component, ...relations }
      : component
  ));
  return manifest;
}

describe('CardManifest frozen-catalog integrity', () => {
  it('accepts a complete built-in graph', () => {
    expect(validateCardManifestCatalogIntegrity(
      V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
    )).toEqual(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data);
  });

  it('fails closed on package edges unless the frozen inventory supplies them', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
    });

    expect(() => validateCardManifestCatalogIntegrity(manifest)).toThrow(
      'Unknown dependency target dlc:daoyuan.bridge',
    );
    expect(() => validateCardManifestCatalogIntegrity(
      manifest,
      [bridgeNode],
    )).not.toThrow();
  });

  it('requires every dependency and conflict target to exist', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      conflicts: { 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.missing': '*' },
    });

    expect(() => validateCardManifestCatalogIntegrity(manifest)).toThrow(
      'Unknown conflict target mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.missing',
    );
  });

  it('requires every non-core component to reach core through hard dependencies', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
    });
    const deadBridge = { ...bridgeNode, dependencies: {} };

    expect(() => validateCardManifestCatalogIntegrity(
      manifest,
      [deadBridge],
    )).toThrow('CardComponent daoyuan.聚宝乾坤 does not reach daoyuan.core');
  });

  it('rejects cycles that cross the manifest and package inventory boundary', () => {
    const manifest = manifestWithComponentRelations('daoyuan.聚宝乾坤', {
      dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
    });
    const cyclicBridge = {
      ...bridgeNode,
      dependencies: { 'daoyuan.聚宝乾坤': '>=5.2.0 <6.0.0' },
    };

    expect(() => validateCardManifestCatalogIntegrity(
      manifest,
      [cyclicBridge],
    )).toThrow(CardManifestCatalogIntegrityError);
    expect(() => validateCardManifestCatalogIntegrity(
      manifest,
      [cyclicBridge],
    )).toThrow('Resolver dependency cycle');
  });
});
