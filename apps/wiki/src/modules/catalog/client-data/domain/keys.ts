import type { VersionKey } from '@daoyuan/catalog/versioning';

export type WikiCatalogDataKey =
  | readonly [
      'wiki-catalog-data',
      'characters',
      'search-index',
      VersionKey,
      string,
    ]
  | readonly [
      'wiki-catalog-data',
      'lore',
      'search-index',
      VersionKey,
      string,
    ]
  | readonly [
      'wiki-catalog-data',
      'fortunes',
      'descriptions',
      VersionKey,
      string,
    ];

export const wikiCatalogDataKeys = Object.freeze({
  gallerySearchIndex(
    version: VersionKey,
    revision: string,
  ): WikiCatalogDataKey {
    return [
      'wiki-catalog-data',
      'characters',
      'search-index',
      version,
      revision,
    ] as const;
  },
  loreSearchIndex(
    version: VersionKey,
    revision: string,
  ): WikiCatalogDataKey {
    return [
      'wiki-catalog-data',
      'lore',
      'search-index',
      version,
      revision,
    ] as const;
  },
  fortuneDescriptions(
    version: VersionKey,
    revision: string,
  ): WikiCatalogDataKey {
    return [
      'wiki-catalog-data',
      'fortunes',
      'descriptions',
      version,
      revision,
    ] as const;
  },
});
