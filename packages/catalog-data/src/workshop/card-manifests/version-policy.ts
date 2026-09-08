import {
  CATALOG_VERSION_REGISTRY,
  getCatalogVersionRegistration,
  type PublishedVersionKey,
} from '@daoyuan/catalog/versioning';

type CardManifestVersionCapability = Readonly<{
  catalogVersion: PublishedVersionKey;
  inheritsFrom?: PublishedVersionKey;
}>;

/**
 * CardManifest publication is a separate capability from Catalog publication.
 * A version may inherit reviewed identities from an earlier manifest only when
 * the exact source locator still exists; source-plan construction enforces that
 * rule and still requires complete coverage.
 */
export const CARD_MANIFEST_VERSION_CAPABILITIES = [
  { catalogVersion: 'v49' },
  { catalogVersion: 'v50' },
  { catalogVersion: 'v51' },
  { catalogVersion: 'v52' },
  { catalogVersion: 'v53', inheritsFrom: 'v52' },
  { catalogVersion: 'v54', inheritsFrom: 'v53' },
] as const satisfies readonly CardManifestVersionCapability[];

export type CardManifestCatalogVersion =
  (typeof CARD_MANIFEST_VERSION_CAPABILITIES)[number]['catalogVersion'];

type CatalogVersionRegistration = (typeof CATALOG_VERSION_REGISTRY)[number];

export type CardManifestCoreVersion = Extract<
  CatalogVersionRegistration,
  { key: CardManifestCatalogVersion }
>['coreVersion'];

export const CARD_MANIFEST_CATALOG_VERSIONS = Object.freeze(
  CARD_MANIFEST_VERSION_CAPABILITIES.map(({ catalogVersion }) => catalogVersion),
) as readonly CardManifestCatalogVersion[];

export const CARD_MANIFEST_CORE_VERSIONS = Object.freeze(
  CARD_MANIFEST_CATALOG_VERSIONS.map(
    (catalogVersion) => getCatalogVersionRegistration(catalogVersion).coreVersion,
  ),
) as readonly CardManifestCoreVersion[];

const CAPABILITY_BY_CATALOG_VERSION = new Map<
  CardManifestCatalogVersion,
  CardManifestVersionCapability
>(
  CARD_MANIFEST_VERSION_CAPABILITIES.map((capability) => [
    capability.catalogVersion,
    capability,
  ]),
);

export function getCardManifestCatalogVersionLineage(
  catalogVersion: CardManifestCatalogVersion,
): readonly CardManifestCatalogVersion[] {
  const lineage: CardManifestCatalogVersion[] = [];
  const visited = new Set<CardManifestCatalogVersion>();
  let current: CardManifestCatalogVersion | undefined = catalogVersion;

  while (current) {
    if (visited.has(current)) {
      throw new Error(`Cyclic CardManifest version inheritance at ${current}`);
    }
    visited.add(current);
    lineage.push(current);

    const capability = CAPABILITY_BY_CATALOG_VERSION.get(current);
    if (!capability) {
      throw new Error(`Unsupported CardManifest Catalog version: ${current}`);
    }
    const parent = capability.inheritsFrom;
    if (parent === undefined) break;
    if (!CAPABILITY_BY_CATALOG_VERSION.has(parent as CardManifestCatalogVersion)) {
      throw new Error(
        `CardManifest ${current} inherits unsupported Catalog version ${parent}`,
      );
    }
    current = parent as CardManifestCatalogVersion;
  }

  return Object.freeze(lineage);
}
