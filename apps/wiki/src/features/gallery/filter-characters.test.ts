import { describe, expect, it } from 'vitest';
import { inPlaces } from './components/WorldMapFilter';
import { normalizeRealmTier } from '@daoyuan/content/character/domain';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import type { BuiltinGalleryCharacter } from '@/features/gallery/gallery';
import { createCatalogReader } from '@/shared/catalog/reader';
import { projectGalleryCharacter } from './gallery-data';
import {
  BUILTIN_GALLERY_FILTER_OPTIONS,
  carriedGalleryFilterOptions,
  facetFilters,
  facetsWithinWorlds,
  filterCharacters,
  type CharacterFilters,
  type FacetFilters,
  type GalleryFacet,
  type GalleryFilterOptions,
} from "./filter-characters";

const characters: BuiltinGalleryCharacter[] = [
  {
    id: 1,
    entryId: 'wiki:1',
    name: '林若悠',
    aliases: ['玉灵宫圣女'],
    affiliation: '玉灵宫',
    gender: '女',
    world: '仙界',
    realm: '玄仙初期',
    realmTier: '玄仙境',
    cardSummary: '玉灵宫圣女',
  },
  {
    id: 2,
    entryId: 'wiki:2',
    name: '乔梦玉',
    aliases: ['阵天宗宗主'],
    affiliation: '阵天宗',
    gender: '女',
    world: '玄天界',
    realm: '合体后期',
    realmTier: '合体期',
    cardSummary: '阵天宗宗主',
  },
  {
    id: 8,
    entryId: 'wiki:8',
    name: '未知人',
    aliases: [],
    affiliation: '',
    gender: '未知',
    world: '未知',
    realm: '',
    realmTier: '未知',
    cardSummary: '',
  },
  {
    id: 4,
    entryId: 'wiki:4',
    name: '苏媚',
    aliases: ['苏贵妃'],
    affiliation: '合欢宗、南梁古国',
    affiliations: ['合欢宗', '南梁古国'],
    gender: '女',
    world: '玄天界',
    realm: '金丹后期',
    realmTier: '金丹期',
    cardSummary: '合欢宗暗子',
  },
  {
    id: 5,
    entryId: 'wiki:5',
    name: '孔灵月',
    aliases: ['孔雀'],
    affiliation: '五色孔雀族',
    affiliations: ['五色孔雀族'],
    gender: '女',
    world: '玄天界',
    realm: '八阶初期妖帝',
    realmTier: '大乘期',
    cardSummary: '五色孔雀族长',
  },
];

const shownBy = (...input: Parameters<typeof filterCharacters>) => filterCharacters(...input).shown;

type Selection = Partial<Record<GalleryFacet, readonly string[]>>;

/** The options' facet filters: every option selected, except in the facets a selection names. */
function facets(selection: Selection = {}, options: GalleryFilterOptions = BUILTIN_GALLERY_FILTER_OPTIONS): FacetFilters {
  return facetFilters(options, (facet, values) => new Set(selection[facet] ?? values));
}

function filters(selection: Selection = {}, overrides: Partial<CharacterFilters> = {}): CharacterFilters {
  return { facets: facets(selection), packageIds: null, favoritesOnly: false, favoriteIds: new Set(), ...overrides };
}

describe('normalizeRealmTier', () => {
  it('maps detailed realm text to canonical tiers', () => {
    expect(normalizeRealmTier('玄仙初期')).toBe('玄仙境');
    expect(normalizeRealmTier('合体后期')).toBe('合体期');
    expect(normalizeRealmTier('凡人（未修炼）')).toBe('凡人');
    expect(normalizeRealmTier('')).toBe('未知');
  });
});

describe('carriedGalleryFilterOptions', () => {
  it('lists the values the characters carry, game values in the game\'s order and each faction once', () => {
    expect(carriedGalleryFilterOptions([characters[3]!, characters[2]!, characters[1]!])).toEqual({
      gender: [{ values: ['女', '未知'] }],
      world: [{ values: ['玄天界', '未知'] }],
      realm: [
        { title: 'xuantianRealms', world: '玄天界', values: ['金丹期', '合体期'] },
        { title: 'unknownRealm', values: ['未知'] },
      ],
      affiliation: [{ values: ['未知', '合欢宗', '南梁古国', '阵天宗'] }],
    });
    expect(carriedGalleryFilterOptions([characters[2]!])).toEqual({
      gender: [{ values: ['未知'] }],
      world: [{ values: ['未知'] }],
      realm: [{ title: 'unknownRealm', values: ['未知'] }],
      affiliation: [{ values: ['未知'] }],
    });
  });
});

describe('filterCharacters reach', () => {
  it('offers what a filter would show if it were set anew', () => {
    const { options, mapped } = filterCharacters(characters, filters({ gender: ['女'], realm: ['合体期'] }, { inPlace: inPlaces(new Set(['qianzhen'])) }));
    // Only 乔梦玉 passes every filter; the others fail the place too, so no other option would show them.
    expect([...options.realm]).toEqual(['合体期']);
    expect([...options.gender]).toEqual(['女']);
    expect(mapped.map(({ name }) => name)).toEqual(['乔梦玉']);
  });

  it('counts a filter as open to what it alone holds back', () => {
    const { options, mapped } = filterCharacters(characters, filters({ realm: ['合体期'] }));
    expect([...options.realm].sort()).toEqual(['合体期', '大乘期', '未知', '玄仙境', '金丹期'].sort());
    expect([...options.world]).toEqual(['玄天界']);
    expect(mapped.map(({ name }) => name)).toEqual(['乔梦玉']);
  });
});

describe('facetsWithinWorlds', () => {
  const within = (selection: Selection, ...worlds: string[]) => facetsWithinWorlds(BUILTIN_GALLERY_FILTER_OPTIONS, facets(selection), new Set(worlds));

  it('lets go of the options of a world that is left', () => {
    expect(within({ affiliation: ['玉灵宫', '阵天宗'] }, '玄天界')).toEqual({ affiliation: new Set(['阵天宗']) });
    expect(within({ affiliation: ['玉灵宫', '穿越者'] }, '仙界')).toEqual({ affiliation: new Set(['玉灵宫']) });
  });

  it('selects every option again when none is left', () => {
    expect(within({ realm: ['玄仙境'] }, '玄天界').realm).toEqual(new Set(facets().realm.options));
  });

  it('leaves realms alone that Workshop characters carry in any world', () => {
    const options = carriedGalleryFilterOptions([characters[1]!, { ...characters[3]!, world: '魔界' as never }]);
    expect(facetsWithinWorlds(options, facets({ realm: ['金丹期'] }, options), new Set(['魔界']))).toEqual({});
  });

  it('leaves facets alone that filter nothing, or while both worlds are chosen', () => {
    expect(within({}, '仙界')).toEqual({});
    expect(within({ realm: ['玄仙境'] }, '玄天界', '仙界')).toEqual({});
  });
});

describe('filterCharacters shown', () => {
  it('keeps the characters of any selected map location', () => {
    const [template] = characters;
    const named = (name: string, affiliation: string): BuiltinGalleryCharacter => ({ ...template!, name, affiliation, affiliations: [affiliation] });
    const all = [named('白薇', '蜀山剑门'), named('绯月', '血神宫'), named('霜甄', '守护者'), named('韩立', '散修')];
    const namesIn = (...ids: string[]) => shownBy(all, filters({}, { inPlace: ids.length ? inPlaces(new Set(ids)) : undefined })).map(({ name }) => name);
    expect(namesIn()).toHaveLength(all.length);
    expect(namesIn('shushan')).toEqual(['白薇']);
    expect(namesIn('nanli', 'jianzhong')).toEqual(['绯月', '霜甄']);
    expect(namesIn('unrecorded')).toEqual(['韩立']);
  });

  it('filters by the options the characters carry, their own factions and the unknown value included', () => {
    const own = { ...characters[1]!, affiliation: '青木商会', affiliations: ['青木商会'] };
    const unknown = characters[2]!;
    const carried = carriedGalleryFilterOptions([own, unknown]);
    const select = (selection: Selection) => ({ ...filters(), facets: facets(selection, carried) });

    expect(shownBy([own, unknown], select({}))).toEqual([own, unknown]);
    expect(shownBy([own, unknown], select({ gender: ['未知'] }))).toEqual([unknown]);
    // The unknown character names no faction, which the unknown option stands for.
    expect(shownBy([own, unknown], select({ affiliation: ['未知'] }))).toEqual([unknown]);
    expect(shownBy([own, unknown], select({ affiliation: [] }))).toEqual([]);
  });

  it('keeps a character of an unknown gender, world or realm only while every option of that facet is selected', () => {
    const unknown = characters[2]!;

    expect(shownBy([unknown], filters())).toEqual([unknown]);
    expect(shownBy([unknown], filters({ gender: ['女'] }))).toEqual([]);
    expect(shownBy([unknown], filters({ world: ['仙界'] }))).toEqual([]);
    expect(shownBy([unknown], filters({ realm: ['金丹期'] }))).toEqual([]);
  });

  it('combines filters without changing candidate order', () => {
    const result = shownBy(characters, filters({ gender: ['女'], world: ['玄天界', '仙界'], realm: ['合体期', '玄仙境'] }));

    expect(result.map((character) => character.name)).toEqual(['林若悠', '乔梦玉']);
  });

  it('returns no characters when no affiliations are selected', () => {
    expect(shownBy(characters, filters({ affiliation: [] }))).toEqual([]);
  });

  it('filters favorites by permanent character ID', () => {
    const result = shownBy(characters, filters({}, {
      favoritesOnly: true,
      favoriteIds: new Set(['wiki:1', 'wiki:999']),
    }));

    expect(result.map((character) => character.name)).toEqual(['林若悠']);
  });

  it('keeps a favorite for the same character in another version', () => {
    // Another version's record of character 1, with its own display data.
    const otherVersion = { ...characters[0]!, realm: '玄仙后期', cardSummary: '另一版本' };
    const favoriteIds = new Set(['wiki:1']);

    expect(shownBy([characters[0]!], filters({}, { favoritesOnly: true, favoriteIds })))
      .toEqual([characters[0]]);
    expect(shownBy([otherVersion], filters({}, { favoritesOnly: true, favoriteIds })))
      .toEqual([otherVersion]);
  });

  it('matches any affiliation when a character belongs to multiple factions', () => {
    const result = shownBy(characters, filters({ affiliation: ['南梁古国'] }));
    expect(result.map((character) => character.name)).toEqual(['苏媚']);
  });

  it.each([['v51', 15], ['v57', 23]] as const)('selects only travelers from the two built-in DLCs in %s', async (version, count) => {
    const catalog = createCatalogReader({ source: generatedCatalogSource, assetOrigin: () => null });
    const cards = (await catalog.getGalleryCharacters(version)).map(projectGalleryCharacter);
    const travelers = shownBy(cards, filters({ affiliation: ['穿越者'] }));
    const names = travelers.map(({ name }) => name);

    expect(names).toHaveLength(count);
    expect(names).toEqual(expect.arrayContaining(['韩立', '小显示', '苏辰']));
    expect(names).not.toContain('海伊');
    expect(names).not.toContain('檀虹羽');
    expect(names).not.toContain('苏灿灿');
    expect(shownBy(travelers, filters({ affiliation: ['符韵门'] })).map(({ name }) => name)).toEqual(['黑姬结灯']);
  });

  it('keeps specific real-data factions visible under the default affiliation filter', () => {
    expect(shownBy(characters, filters()).map((character) => character.name)).toContain('孔灵月');
  });

  it.each(['斩仙盟', '空娆谷'] as const)('includes %s in default and explicit affiliation filters', (affiliation) => {
    const character = { ...characters[1]!, affiliation, affiliations: [affiliation] };

    expect(shownBy([character], filters())).toEqual([character]);
    expect(shownBy([character], filters({ affiliation: [affiliation] })))
      .toEqual([character]);
    expect(shownBy([character], filters({ affiliation: ['蜀山剑门'] })))
      .toEqual([]);
  });

  it('keeps a character naming no listed faction only while every listed faction is selected', () => {
    const unlisted = { ...characters[1]!, id: 6, entryId: 'wiki:6', affiliation: '天剑宗', affiliations: ['天剑宗'] };
    const mixed = { ...unlisted, id: 7, entryId: 'wiki:7', affiliation: '天剑宗、蜀山剑门', affiliations: ['天剑宗', '蜀山剑门'] };

    expect(shownBy([unlisted, mixed], filters())).toEqual([unlisted, mixed]);
    expect(shownBy([unlisted, mixed], filters({ affiliation: ['蜀山剑门'] }))).toEqual([mixed]);
    expect(shownBy([characters[2]!], filters())).toEqual([characters[2]]);
    expect(shownBy([characters[2]!], filters({ affiliation: facets().affiliation.options.slice(1) }))).toEqual([]);
  });

  it('filters Workshop characters by package and favorites by their entry ID', () => {
    const workshop = { ...characters[0]!, entryId: 'workshop:0198c0de-0000-7000-8000-000000000001', packageId: 'dlc:daoyuan.sky' };
    const { id: _id, ...workshopCharacter } = workshop;

    expect(shownBy([workshopCharacter], filters({}, { packageIds: new Set(['dlc:daoyuan.sky']) }))).toEqual([workshopCharacter]);
    expect(shownBy([workshopCharacter], filters({}, { packageIds: new Set() }))).toEqual([]);
    expect(shownBy([workshopCharacter], filters({}, {
      favoritesOnly: true,
      favoriteIds: new Set([workshopCharacter.entryId]),
    }))).toEqual([workshopCharacter]);
  });
});
