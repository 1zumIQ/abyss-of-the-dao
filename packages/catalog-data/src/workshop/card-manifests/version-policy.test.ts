import { describe, expect, it } from 'vitest';

import {
  getCatalogVersionRegistration,
  PUBLISHED_VERSION_KEYS,
} from '@daoyuan/catalog/versioning';

import {
  CARD_MANIFEST_CATALOG_VERSIONS,
  CARD_MANIFEST_CORE_VERSIONS,
  CARD_MANIFEST_VERSION_CAPABILITIES,
  getCardManifestCatalogVersionLineage,
} from './version-policy';

describe('CardManifest version policy', () => {
  it('publishes an independent subset of Catalog versions and core versions', () => {
    expect(CARD_MANIFEST_CATALOG_VERSIONS.every((catalogVersion) => (
      PUBLISHED_VERSION_KEYS.includes(catalogVersion)
    ))).toBe(true);
    expect(CARD_MANIFEST_CORE_VERSIONS).toEqual(
      CARD_MANIFEST_CATALOG_VERSIONS.map(
        (catalogVersion) => getCatalogVersionRegistration(catalogVersion).coreVersion,
      ),
    );
  });

  it('resolves each configured lineage from the current version to its ancestors', () => {
    for (const capability of CARD_MANIFEST_VERSION_CAPABILITIES) {
      const lineage = getCardManifestCatalogVersionLineage(
        capability.catalogVersion,
      );
      expect(lineage[0]).toBe(capability.catalogVersion);
      if ('inheritsFrom' in capability) {
        expect(lineage[1]).toBe(capability.inheritsFrom);
      } else {
        expect(lineage).toHaveLength(1);
      }
      expect(new Set(lineage).size).toBe(lineage.length);
    }
  });
});
