import { describe, expect, it } from 'vitest';

import { loadPublishedCardManifestSnapshot } from './published';
import { cardManifestDataSchemaV1 } from '@daoyuan/catalog-data/workshop-card-manifests/definition';

import {
  REGISTERED_VERSION_KEYS,
} from '@daoyuan/catalog/versioning';

import {
  CARD_MANIFEST_REGISTRY,
  CARD_MANIFEST_CORE_VERSIONS,
} from './version-policy';

describe('CardManifest version policy', () => {
  it('keeps exact patch publications independent within the same Wiki series', async () => {
    const original = await loadPublishedCardManifestSnapshot('5.4.0');
    const patch = await loadPublishedCardManifestSnapshot('5.4.2');
    expect(original.manifest.source.catalogVersion).toBe('v54');
    expect(patch.manifest.source.catalogVersion).toBe('v54');
    expect(original.manifest.source.formalName).toBe('《道渊》v5.4');
    expect(patch.manifest.source.formalName).toBe('《道渊》v5.4.2');
    expect(patch.cardManifestHash).not.toBe(original.cardManifestHash);
    expect(cardManifestDataSchemaV1.safeParse({
      ...patch.manifest,
      source: { ...patch.manifest.source, catalogVersion: 'v53' },
    }).success).toBe(false);
    expect(cardManifestDataSchemaV1.safeParse({
      ...patch.manifest,
      coreVersion: '5.4.1',
    }).success).toBe(false);
  });

  it('registers exact cores while retaining Wiki series publication', () => {
    expect(CARD_MANIFEST_REGISTRY.every(({ catalogVersion }) => (
      REGISTERED_VERSION_KEYS.includes(catalogVersion)
    ))).toBe(true);
    expect(new Set(CARD_MANIFEST_CORE_VERSIONS).size).toBe(CARD_MANIFEST_REGISTRY.length);
    expect(CARD_MANIFEST_CORE_VERSIONS).toContain('5.4.0');
    expect(CARD_MANIFEST_CORE_VERSIONS).toContain('5.4.2');
  });

});
