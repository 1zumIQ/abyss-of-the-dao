import { describe, expect, it } from 'vitest';
import { createLoader } from 'nuqs';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { CharacterEntry } from '@/features/modal/character/character-entry';
import { characterFacetFilterHrefs } from '@/features/modal/character/character-facet-filters';

import { galleryFilterSearchParams } from './gallery-filter-search-params';

const loadGalleryFilters = createLoader(galleryFilterSearchParams);

/** The gallery path and the filters the gallery reads from a fact's link. */
function readLink(href: string | undefined) {
  const url = new URL(href!, 'https://wiki.test');
  const filters = loadGalleryFilters(url.searchParams);
  return { path: url.pathname, world: filters.world, realm: filters.realm, affiliation: filters.affiliation };
}

const builtin = (character: Partial<CharacterRecord>): CharacterEntry => ({
  kind: 'builtin',
  version: 'v55',
  character: { world: '玄天界', realmTier: '大乘期', affiliation: '广寒宫', ...character } as CharacterRecord,
});

describe('a character fact’s gallery filter link', () => {
  it('opens its version’s gallery filtered by the fact, as the gallery reads its own filters', () => {
    const hrefs = characterFacetFilterHrefs(builtin({}));

    expect(readLink(hrefs.world)).toMatchObject({ path: '/v55', world: ['玄天界'] });
    expect(readLink(hrefs.realm)).toMatchObject({ path: '/v55', realm: ['大乘期'] });
    expect(readLink(hrefs.affiliation)).toMatchObject({ path: '/v55', affiliation: ['广寒宫'] });
    // Every other facet stays at its default: everything selected.
    expect(readLink(hrefs.world).affiliation.length).toBeGreaterThan(1);
  });

  it('filters by each of several factions the gallery knows', () => {
    const hrefs = characterFacetFilterHrefs(builtin({ affiliation: '广寒宫/蜀山剑门/无名小派' }));

    expect(readLink(hrefs.affiliation).affiliation).toEqual(['广寒宫', '蜀山剑门']);
  });

  it('leaves an unknown fact without a link', () => {
    const hrefs = characterFacetFilterHrefs(builtin({ world: '未知', realmTier: '未知', affiliation: '' }));

    expect(hrefs).toEqual({});
  });

  it('opens the Workshop gallery with the exact world and faction the package names', () => {
    const entry = {
      kind: 'workshop',
      workshop: { document: { facets: { world: 'Sky%2CSea', affiliation: 'Sky%2CSea、Sword Hall', realmTier: '未知' } } },
    } as unknown as CharacterEntry;
    const hrefs = characterFacetFilterHrefs(entry);

    expect(readLink(hrefs.world)).toMatchObject({ path: '/characters/workshop', world: ['Sky%2CSea'] });
    expect(readLink(hrefs.affiliation).affiliation).toEqual(['Sky%2CSea', 'Sword Hall']);
    expect(hrefs.realm).toBeUndefined();
  });
});
