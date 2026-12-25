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
import { characterLocations, type MapCharacter } from '@daoyuan/world-map/atlas';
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

/** A character as the world map places it. */
export const onMap = (character: GalleryCharacter): MapCharacter => ({ name: character.name, affiliations: characterAffiliations(character) });

/** Whether a character belongs to any of some world map locations. */
export const livesInOne = (character: GalleryCharacter, locationIds: ReadonlySet<string>) => [...characterLocations(onMap(character))].some((id) => locationIds.has(id));

/** The filters a gallery combines: a character is shown when it passes every one. */
export type GalleryFilter = GalleryFilterGroup['key'] | 'place' | 'favorites';

/** The filters a character does not pass. */
function filterFailures(filters: CharacterFilters): (character: GalleryCharacter) => GalleryFilter[] {
  const facetMatchers = GALLERY_FACETS.map((facet) => ({ facet, matches: facetMatcher(facet, filters.facets[facet]) }));
  return (character) => {
    const failures: GalleryFilter[] = facetMatchers.filter(({ matches }) => !matches(character)).map(({ facet }) => facet);
    if (filters.packageIds && 'packageId' in character && !filters.packageIds.has(character.packageId)) failures.push('package');
    if (filters.favoritesOnly && !filters.favoriteIds.has(character.entryId)) failures.push('favorites');
    if (filters.locationIds.size > 0 && !livesInOne(character, filters.locationIds)) failures.push('place');
    return failures;
  };
}

export function filterCharacters(
  characters: readonly GalleryCharacter[],
  filters: CharacterFilters,
): GalleryCharacter[] {
  const failuresOf = filterFailures(filters);
  return characters.filter((character) => failuresOf(character).length === 0);
}

/** What each filter could still show if it were set anew and the others stayed. */
export type FilterReach = Readonly<{
  /** The options that would show a character. */
  options: Readonly<Record<GalleryFilterGroup['key'], ReadonlySet<string>>>;
  /** The characters the world map could show. */
  mapped: readonly GalleryCharacter[];
}>;

export function filterReach(characters: readonly GalleryCharacter[], filters: CharacterFilters): FilterReach {
  const failuresOf = filterFailures(filters);
  const options = { gender: new Set<string>(), world: new Set<string>(), realm: new Set<string>(), affiliation: new Set<string>(), package: new Set<string>() };
  const mapped: GalleryCharacter[] = [];
  for (const character of characters) {
    const [failure, ...more] = failuresOf(character);
    if (more.length > 0) continue;
    for (const facet of GALLERY_FACETS) {
      if (failure === undefined || failure === facet) for (const value of FACET_VALUES[facet](character)) options[facet].add(value);
    }
    if ((failure === undefined || failure === 'package') && 'packageId' in character) options.package.add(character.packageId);
    if (failure === undefined || failure === 'place') mapped.push(character);
  }
  return { options, mapped };
}

/**
 * One group of the filter panel: its options, the ones selected and how a
 * new selection is made. The panel renders groups and knows no source.
 */
export type GalleryFilterGroup = Readonly<{
  key: GalleryFacet | 'package';
  sections: readonly (GalleryFilterSection & Readonly<{ disabled?: boolean }>)[];
  /** What an option is shown as when not its value, as a package's title. */
  optionLabels?: ReadonlyMap<string, string>;
  selected: ReadonlySet<string>;
  /** The options that would show a character while the other filters stay. */
  reach: ReadonlySet<string>;
  onChange: (selected: Set<string>) => void;
}>;

/** Every option of a group, whatever section it is in. */
export function groupOptions(group: GalleryFilterGroup): string[] {
  return filterSectionValues(group.sections);
}

/** Fewer options than this cannot tell characters apart, so a filter that has fewer is not offered. */
export const MIN_FILTER_OPTIONS = 2;

export function hasFilterOptions(group: GalleryFilterGroup): boolean {
  return groupOptions(group).length >= MIN_FILTER_OPTIONS;
}

/**
 * The facets a choice of worlds narrows: options of a world that is no longer selected are let go, so none of them
 * filters unseen. A facet left with none of its options selects every one again.
 */
export function facetsWithinWorlds(
  options: GalleryFilterOptions,
  filters: FacetFilters,
  worlds: ReadonlySet<string>,
): Partial<Record<GalleryFacet, ReadonlySet<string>>> {
  const narrowed: Partial<Record<GalleryFacet, ReadonlySet<string>>> = {};
  for (const facet of GALLERY_FACETS) {
    const gone = new Set(options[facet].flatMap(({ world, values }) => (world === undefined || worlds.has(world) ? [] : values)));
    if (gone.size === 0 || everyOptionSelected(filters[facet])) continue;
    const kept = new Set([...filters[facet].selected].filter((value) => !gone.has(value)));
    narrowed[facet] = kept.size > 0 ? kept : new Set(filters[facet].options);
  }
  return narrowed;
}

/** The facets' groups, a world's sections disabled while that world is not selected. */
export function galleryFacetFilterGroups(
  options: GalleryFilterOptions,
  filters: FacetFilters,
  reach: FilterReach['options'],
  onChange: (facet: GalleryFacet, selected: Set<string>) => void,
): GalleryFilterGroup[] {
  return GALLERY_FACETS.map((facet) => ({
    key: facet,
    sections: options[facet].map(({ title, world, values }) => ({
      title,
      world,
      values,
      disabled: world !== undefined && !filters.world.selected.has(world),
    })),
    selected: filters[facet].selected,
    reach: reach[facet],
    onChange: (selected: Set<string>) => onChange(facet, selected),
  }));
}
