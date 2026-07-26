import { describe, expect, it } from 'vitest';

import { wikiCatalogDataKeys } from './keys';

describe('Wiki catalog SWR resource keys', () => {
  it('uses an app-local namespace and immutable resource identity', () => {
    expect(wikiCatalogDataKeys.gallerySearchIndex('v52', 'revision-gallery'))
      .toEqual([
        'wiki-catalog-data',
        'characters',
        'search-index',
        'v52',
        'revision-gallery',
      ]);
    expect(wikiCatalogDataKeys.loreSearchIndex('v52', 'revision-a')).toEqual([
      'wiki-catalog-data',
      'lore',
      'search-index',
      'v52',
      'revision-a',
    ]);
    expect(wikiCatalogDataKeys.fortuneDescriptions('v51', 'revision-b')).toEqual([
      'wiki-catalog-data',
      'fortunes',
      'descriptions',
      'v51',
      'revision-b',
    ]);
  });

  it('does not overlap the Workshop data namespace', () => {
    const serialized = JSON.stringify([
      wikiCatalogDataKeys.gallerySearchIndex('v52', 'revision'),
      wikiCatalogDataKeys.loreSearchIndex('v52', 'revision'),
      wikiCatalogDataKeys.fortuneDescriptions('v52', 'revision'),
    ]);

    expect(serialized).not.toContain('workshop-data');
  });
});
