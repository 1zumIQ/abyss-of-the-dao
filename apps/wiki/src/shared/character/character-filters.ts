import {
  WIKI_CHARACTER_FACET_FIELDS,
  WIKI_CHARACTER_FACET_UNKNOWN,
  builtinWikiCharacterFacetValues,
  wikiCharacterFacetOptions,
  type WikiCharacterFacetField,
  type WikiCharacterFacets,
} from '@daoyuan/content/wiki-dataset/character-facets';

/**
 * Character filters over facets and extras, for any character expressed as
 * `{ facets, extras }`: a Workshop character's summary, or a builtin record's
 * fields under the facet names. Options come from the characters themselves.
 */

export type FilterableCharacter = Readonly<{
  facets: WikiCharacterFacets;
  extras?: Readonly<Record<string, string>>;
}>;

/** What a filter group reads: a facet, or one of a package's own extras. */
type CharacterFilterSource =
  | Readonly<{ kind: 'facet'; field: WikiCharacterFacetField }>
  | Readonly<{ kind: 'extra'; name: string }>;

export type CharacterFilterGroup = Readonly<{
  key: string;
  source: CharacterFilterSource;
  options: readonly string[];
}>;

/** Selected options by group key; a group without an entry has every option selected. */
export type CharacterFilterSelections = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * The option of a character whose value is unknown. No value is empty, so it
 * never names a value.
 */
export const CHARACTER_FILTER_UNKNOWN = '';

/** `realm` is display text; its tier is what a gallery filters by. */
const FILTER_FACETS = WIKI_CHARACTER_FACET_FIELDS.filter((field) => field !== 'realm');

function sourceKey(source: CharacterFilterSource): string {
  return source.kind === 'facet' ? `facet:${source.field}` : `extra:${source.name}`;
}

/** The options a character takes in a group; none when its value is unknown. */
function characterOptions(source: CharacterFilterSource, character: FilterableCharacter): readonly string[] {
  if (source.kind === 'facet') return wikiCharacterFacetOptions(source.field, character.facets);
  const value = character.extras?.[source.name];
  // A builtin-style "unknown" spelling is the unknown option, as it is for a facet.
  return value === undefined || value === WIKI_CHARACTER_FACET_UNKNOWN ? [] : [value];
}

/**
 * A group's options: the known values, those the game defines first in its
 * order, then the others as they first appear, then Unknown when some
 * character has no value.
 */
function groupOptions(
  source: CharacterFilterSource,
  builtin: readonly string[],
  characters: readonly FilterableCharacter[],
): readonly string[] {
  const seen = new Set<string>();
  let unknown = false;
  for (const character of characters) {
    const options = characterOptions(source, character);
    if (options.length === 0) unknown = true;
    for (const option of options) seen.add(option);
  }
  const builtinSet = new Set(builtin);
  return [
    ...builtin.filter((value) => seen.has(value)),
    ...[...seen].filter((value) => !builtinSet.has(value)),
    ...(unknown ? [CHARACTER_FILTER_UNKNOWN] : []),
  ];
}

/**
 * The filter groups of a set of characters: the filtered facets in field
 * order, then each extras name of `extrasOf` as it first appears, with
 * options over those characters. Extras are a package's own names, so a list
 * across packages passes the characters of one package, or none. A group
 * with fewer than two options separates nothing and is left out.
 */
export function characterFilterGroups(
  characters: readonly FilterableCharacter[],
  extrasOf: readonly FilterableCharacter[] = characters,
): readonly CharacterFilterGroup[] {
  const extraNames = [...new Set(extrasOf.flatMap(({ extras }) => Object.keys(extras ?? {})))];
  const sources: Array<readonly [CharacterFilterSource, readonly string[], readonly FilterableCharacter[]]> = [
    ...FILTER_FACETS.map((field) => [
      { kind: 'facet', field },
      builtinWikiCharacterFacetValues(field),
      characters,
    ] as const),
    ...extraNames.map((name) => [{ kind: 'extra', name }, [], extrasOf] as const),
  ];
  return sources.flatMap(([source, builtin, members]) => {
    const options = groupOptions(source, builtin, members);
    return options.length < 2 ? [] : [{ key: sourceKey(source), source, options }];
  });
}

/** What a selection reads of a group; other list filters share it. */
type SelectableFilterGroup = Pick<CharacterFilterGroup, 'key' | 'options'>;

/** A group's selected options: its own selection, or all of its options. */
export function selectedCharacterFilterOptions(
  group: SelectableFilterGroup,
  selections: CharacterFilterSelections,
): ReadonlySet<string> {
  return selections.get(group.key) ?? new Set(group.options);
}

/** The groups whose selection leaves out some option. */
export function activeCharacterFilterCount(
  groups: readonly SelectableFilterGroup[],
  selections: CharacterFilterSelections,
): number {
  return groups.filter((group) => {
    const selected = selectedCharacterFilterOptions(group, selections);
    return group.options.some((option) => !selected.has(option));
  }).length;
}

/**
 * Whether a character passes every group: one of its options is selected, or,
 * when its value is unknown, Unknown is.
 */
export function matchesCharacterFilters(
  character: FilterableCharacter,
  groups: readonly CharacterFilterGroup[],
  selections: CharacterFilterSelections,
): boolean {
  return groups.every((group) => {
    const selected = selections.get(group.key);
    if (selected === undefined) return true;
    const options = characterOptions(group.source, character);
    return options.length === 0
      ? selected.has(CHARACTER_FILTER_UNKNOWN)
      : options.some((option) => selected.has(option));
  });
}
