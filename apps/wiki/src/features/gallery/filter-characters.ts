import {
  characterAffiliations,
  IMMORTAL_AFFILIATIONS,
  IMMORTAL_REALM_TIERS,
  XUANTIAN_AFFILIATIONS,
  XUANTIAN_REALM_TIERS,
} from '@daoyuan/content/character/domain';
import {
  GENDERS,
  REALM_TIERS,
  WORLDS,
  type World,
} from '@daoyuan/content/character/domain/contracts';
import { builtinWikiCharacterFacetValues } from '@daoyuan/content/wiki-dataset/character-facets';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { characterLocations } from '@daoyuan/world-map/atlas';
import type { GalleryCharacter } from '@/features/gallery/gallery';

/**
 * How a gallery filters its characters, in three steps that every gallery
 * shares:
 *
 * 1. Options. A gallery's source says which values each facet offers
 *    (`galleryFilterOptions` in `gallery-source.ts`): the game's own lists for
 *    a version, the values the characters carry for the Workshop.
 * 2. Selection. The URL selects some of those options
 *    (`use-gallery-filters.ts`); absent, it selects every one.
 * 3. Matching and display. `filterCharacters` keeps the characters the
 *    selection passes, and `galleryFacetFilterGroups` describes the same
 *    options and selection to the filter panel.
 *
 * A source differs in step 1 only.
 */

/** The character facets a gallery filters by, in the order the panel lists them. */
export const GALLERY_FACETS = ['gender', 'world', 'realm', 'affiliation'] as const;
export type GalleryFacet = typeof GALLERY_FACETS[number];

/**
 * A run of a facet's options. Titled sections head their options in the
 * panel; one of a `world` is dimmed while that world is filtered out.
 */
type GalleryFilterSection = Readonly<{
  title?: 'xuantianRealms' | 'immortalRealms' | 'xuantianFactions' | 'immortalFactions';
  world?: World;
  values: readonly string[];
}>;

/** The options each facet offers. A facet with no option is not filtered by. */
export type GalleryFilterOptions = Readonly<Record<GalleryFacet, readonly GalleryFilterSection[]>>;

/** The game's own values: realms and factions by world, the unknown value never an option. */
export const BUILTIN_GALLERY_FILTER_OPTIONS: GalleryFilterOptions = {
  gender: [{ values: builtinWikiCharacterFacetValues('gender') }],
  world: [{ values: builtinWikiCharacterFacetValues('world') }],
  realm: [
    { title: 'xuantianRealms', world: '玄天界', values: XUANTIAN_REALM_TIERS },
    { title: 'immortalRealms', world: '仙界', values: IMMORTAL_REALM_TIERS },
  ],
  affiliation: [
    { title: 'xuantianFactions', world: '玄天界', values: XUANTIAN_AFFILIATIONS },
    { title: 'immortalFactions', world: '仙界', values: IMMORTAL_AFFILIATIONS },
  ],
};

/** The values of a character that each facet filters by. */
const FACET_VALUES: Readonly<Record<GalleryFacet, (character: GalleryCharacter) => readonly string[]>> = {
  gender: (character) => [character.gender],
  world: (character) => [character.world],
  realm: (character) => [character.realmTier],
  affiliation: characterAffiliations,
};

/** Where the game orders a facet's values; a facet it leaves open keeps the characters' order. */
const FACET_ORDER: Readonly<Partial<Record<GalleryFacet, readonly string[]>>> = {
  gender: GENDERS,
  world: WORLDS,
  realm: REALM_TIERS,
};

/**
 * The values the characters themselves carry, each once: an option exists
 * exactly when a character has it, the unknown value included.
 */
export function carriedGalleryFilterOptions(characters: readonly GalleryCharacter[]): GalleryFilterOptions {
  function carried(facet: GalleryFacet): GalleryFilterSection[] {
    const values = new Set(characters.flatMap(FACET_VALUES[facet]));
    const order = FACET_ORDER[facet];
    const ordered = order?.filter((value) => values.delete(value)) ?? [];
    return [{ values: [...ordered, ...values] }];
  }
  return { gender: carried('gender'), world: carried('world'), realm: carried('realm'), affiliation: carried('affiliation') };
}

/** A facet's options and the ones selected. */
export type FacetFilter = Readonly<{ options: readonly string[]; selected: ReadonlySet<string> }>;
export type FacetFilters = Readonly<Record<GalleryFacet, FacetFilter>>;

function filterSectionValues(sections: readonly GalleryFilterSection[]): string[] {
  return sections.flatMap((section) => section.values);
}

/** Each facet's options with the ones `select` picks among them. */
export function facetFilters(
  options: GalleryFilterOptions,
  select: (facet: GalleryFacet, options: readonly string[]) => ReadonlySet<string>,
): FacetFilters {
  function filter(facet: GalleryFacet): FacetFilter {
    const values = filterSectionValues(options[facet]);
    return { options: values, selected: select(facet, values) };
  }
  return { gender: filter('gender'), world: filter('world'), realm: filter('realm'), affiliation: filter('affiliation') };
}

export function everyOptionSelected({ options, selected }: FacetFilter): boolean {
  return options.every((option) => selected.has(option));
}

export interface CharacterFilters {
  facets: FacetFilters;
  /** The packages a Workshop character must come from; null when the gallery filters no package. */
  packageIds: ReadonlySet<string> | null;
  /** The world map locations a character must belong to one of; empty when the gallery filters by none. */
  locationIds: ReadonlySet<string>;
  favoritesOnly: boolean;
  favoriteIds: ReadonlySet<WikiEntryId>;
}

/**
 * A character passes a facet through one of its values. One that carries no
 * option of the facet, as an unknown gender or a faction the gallery does not
 * list, has nothing to select, so it passes exactly while every option is
 * selected.
 */
function facetMatcher(facet: GalleryFacet, filter: FacetFilter): (character: GalleryCharacter) => boolean {
  const options = new Set(filter.options);
  const every = everyOptionSelected(filter);
  return (character) => {
    const values = FACET_VALUES[facet](character);
    if (values.some((value) => filter.selected.has(value))) return true;
    return every && !values.some((value) => options.has(value));
  };
}

/** Whether a character belongs to any of the selected world map locations. */
function livesInOne(character: GalleryCharacter, locationIds: ReadonlySet<string>): boolean {
  const locations = characterLocations({ name: character.name, affiliations: characterAffiliations(character) });
  return [...locations].some((id) => locationIds.has(id));
}

export function filterCharacters(
  characters: readonly GalleryCharacter[],
  filters: CharacterFilters,
): GalleryCharacter[] {
  const facetMatchers = GALLERY_FACETS.map((facet) => facetMatcher(facet, filters.facets[facet]));
  return characters.filter((character) => {
    if (!facetMatchers.every((matches) => matches(character))) return false;
    if (filters.packageIds && 'packageId' in character && !filters.packageIds.has(character.packageId)) return false;
    if (filters.favoritesOnly && !filters.favoriteIds.has(character.entryId)) return false;
    if (filters.locationIds.size > 0 && !livesInOne(character, filters.locationIds)) return false;
    return true;
  });
}

/**
 * One group of the filter panel: its options, the ones selected and how a
 * new selection is made. The panel renders groups and knows no source.
 */
export type GalleryFilterGroup = Readonly<{
  key: GalleryFacet | 'package';
  sections: readonly Readonly<{ title?: GalleryFilterSection['title']; values: readonly string[]; disabled?: boolean }>[];
  /** What an option is shown as when not its value, as a package's title. */
  optionLabels?: ReadonlyMap<string, string>;
  selected: ReadonlySet<string>;
  onChange: (selected: Set<string>) => void;
}>;

/** A group with nothing to choose from is not shown. */
export function hasFilterOptions(group: GalleryFilterGroup): boolean {
  return group.sections.some((section) => section.values.length > 0);
}

/** The facets' groups, a world's sections disabled while that world is not selected. */
export function galleryFacetFilterGroups(
  options: GalleryFilterOptions,
  filters: FacetFilters,
  onChange: (facet: GalleryFacet, selected: Set<string>) => void,
): GalleryFilterGroup[] {
  return GALLERY_FACETS.map((facet) => ({
    key: facet,
    sections: options[facet].map(({ title, world, values }) => ({
      title,
      values,
      disabled: world !== undefined && !filters.world.selected.has(world),
    })),
    selected: filters[facet].selected,
    onChange: (selected: Set<string>) => onChange(facet, selected),
  }));
}
