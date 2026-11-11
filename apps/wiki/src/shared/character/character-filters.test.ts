import { describe, expect, it } from 'vitest';

import {
  CHARACTER_FILTER_UNKNOWN,
  activeCharacterFilterCount,
  characterFilterGroups,
  matchesCharacterFilters,
  selectedCharacterFilterOptions,
  type FilterableCharacter,
} from './character-filters';

const lin: FilterableCharacter = {
  facets: { gender: '女', world: '玄天界', realm: '金丹后期', realmTier: '金丹期', affiliation: '天剑宗、蜀山剑门' },
  extras: { 灵根: '火' },
};
const su: FilterableCharacter = {
  facets: { gender: '男', world: '云海', realmTier: '筑基期', affiliation: '天剑宗' },
  extras: { 灵根: '水', 血脉: '龙' },
};
const elder: FilterableCharacter = { facets: { gender: '男', world: '云海', realmTier: '筑基期' } };
/** A builtin record spells unknown out; it is the same character as one that leaves the facet out. */
const builtinUnknown: FilterableCharacter = {
  facets: { gender: '男', world: '未知', realmTier: '筑基期', affiliation: '未知' },
};

function optionsOf(characters: readonly FilterableCharacter[]) {
  return Object.fromEntries(characterFilterGroups(characters).map(({ key, options }) => [key, options]));
}

describe('character filter groups', () => {
  it('orders the game\'s values first, then a package\'s own as they appear, then Unknown', () => {
    expect(optionsOf([su, lin, elder])).toEqual({
      'facet:gender': ['男', '女'],
      'facet:world': ['玄天界', '云海'],
      'facet:realmTier': ['筑基期', '金丹期'],
      'facet:affiliation': ['蜀山剑门', '天剑宗', CHARACTER_FILTER_UNKNOWN],
      'extra:灵根': ['水', '火', CHARACTER_FILTER_UNKNOWN],
      'extra:血脉': ['龙', CHARACTER_FILTER_UNKNOWN],
    });
  });

  it('lists only the game\'s values some character has, and no realm group', () => {
    const groups = characterFilterGroups([lin, su]);
    expect(groups.map(({ source }) => source)).not.toContainEqual({ kind: 'facet', field: 'realm' });
    expect(optionsOf([lin, su])['facet:gender']).toEqual(['男', '女']);
  });

  it('leaves out a group with fewer than two options', () => {
    expect(characterFilterGroups([elder])).toEqual([]);
    expect(characterFilterGroups([])).toEqual([]);
    expect(optionsOf([su, elder])).toEqual({
      'facet:affiliation': ['天剑宗', CHARACTER_FILTER_UNKNOWN],
      'extra:灵根': ['水', CHARACTER_FILTER_UNKNOWN],
      'extra:血脉': ['龙', CHARACTER_FILTER_UNKNOWN],
    });
  });

  it('reads a builtin unknown spelling as Unknown', () => {
    expect(optionsOf([su, builtinUnknown])).toEqual({
      'facet:world': ['云海', CHARACTER_FILTER_UNKNOWN],
      'facet:affiliation': ['天剑宗', CHARACTER_FILTER_UNKNOWN],
      'extra:灵根': ['水', CHARACTER_FILTER_UNKNOWN],
      'extra:血脉': ['龙', CHARACTER_FILTER_UNKNOWN],
    });
  });
});

describe('character filter predicate', () => {
  const characters = [lin, su, elder, builtinUnknown];
  const groups = characterFilterGroups(characters);
  const passing = (selections: ReadonlyMap<string, ReadonlySet<string>>) => (
    characters.filter((character) => matchesCharacterFilters(character, groups, selections))
  );

  it('selects every option by default', () => {
    const selections = new Map<string, ReadonlySet<string>>();
    expect(passing(selections)).toEqual(characters);
    expect(activeCharacterFilterCount(groups, selections)).toBe(0);
    expect(selectedCharacterFilterOptions(groups[0]!, selections)).toEqual(new Set(groups[0]!.options));
  });

  it('passes a character when one of its options is selected', () => {
    const selections = new Map([['facet:affiliation', new Set(['蜀山剑门'])]]);
    expect(passing(selections)).toEqual([lin]);
    expect(activeCharacterFilterCount(groups, selections)).toBe(1);
  });

  it('passes a character without a value when Unknown is selected', () => {
    expect(passing(new Map([['facet:affiliation', new Set([CHARACTER_FILTER_UNKNOWN])]]))).toEqual([elder, builtinUnknown]);
    expect(passing(new Map([['extra:血脉', new Set(['龙'])]]))).toEqual([su]);
  });

  it('requires every group to pass', () => {
    const selections = new Map([
      ['facet:gender', new Set(['男'])],
      ['extra:灵根', new Set(['水', CHARACTER_FILTER_UNKNOWN])],
    ]);
    expect(passing(selections)).toEqual([su, elder, builtinUnknown]);
    expect(passing(new Map([['facet:gender', new Set<string>()]]))).toEqual([]);
  });
});
