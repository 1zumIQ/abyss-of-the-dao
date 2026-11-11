import { describe, expect, it } from 'vitest';

import {
  builtinWikiCharacterFacetValues,
  normalizeWikiCharacterFacets,
  normalizeWikiCharacterFacetValue,
  WIKI_CHARACTER_FACET_UNKNOWN,
  wikiCharacterFacetOptions,
} from '@daoyuan/content/wiki-dataset/character-facets';

describe('Wiki character facet values', () => {
  it('trims a value and takes the builtin spelling of a builtin value', () => {
    expect(normalizeWikiCharacterFacetValue('world', ' 玄天界 ')).toBe('玄天界');
    // Spacing inside the value and compatibility forms (U+2FA6 KANGXI RADICAL GOLD) still name it.
    expect(normalizeWikiCharacterFacetValue('realmTier', '⾦丹 期')).toBe('金丹期');
    expect(normalizeWikiCharacterFacetValue('gender', '女')).toBe('女');
  });

  it('treats an empty value and "unknown" as no value', () => {
    for (const value of ['', '  ', WIKI_CHARACTER_FACET_UNKNOWN, ` ${WIKI_CHARACTER_FACET_UNKNOWN} `]) {
      expect(normalizeWikiCharacterFacetValue('gender', value)).toBeNull();
      expect(normalizeWikiCharacterFacetValue('affiliation', value)).toBeNull();
    }
  });

  it('keeps a value the game does not define as written', () => {
    expect(normalizeWikiCharacterFacetValue('world', ' 洪荒界')).toBe('洪荒界');
    expect(normalizeWikiCharacterFacetValue('realmTier', '金丹 后期')).toBe('金丹 后期');
    expect(normalizeWikiCharacterFacetValue('realm', '金丹初期')).toBe('金丹初期');
  });

  it('splits an affiliation into distinct values and joins them the builtin way', () => {
    expect(normalizeWikiCharacterFacetValue('affiliation', '散修，青云门/ 散修;未知')).toBe('散修、青云门');
    expect(normalizeWikiCharacterFacetValue('affiliation', '、，')).toBeNull();
    // Only an affiliation names several values.
    expect(normalizeWikiCharacterFacetValue('world', '玄天界/仙界')).toBe('玄天界/仙界');
  });

  it('normalizes every facet and leaves unknown ones out, in field order', () => {
    const facets = normalizeWikiCharacterFacets({
      affiliation: '散修',
      world: '未知',
      gender: ' 男 ',
      realm: '',
      realmTier: undefined,
    });
    expect(facets).toEqual({ gender: '男', affiliation: '散修' });
    expect(Object.keys(facets)).toEqual(['gender', 'affiliation']);
  });
});

describe('Wiki character facet options', () => {
  it('lists the game\'s values without "unknown", and none where it defines none', () => {
    expect(builtinWikiCharacterFacetValues('world')).toEqual(['玄天界', '仙界']);
    expect(builtinWikiCharacterFacetValues('realmTier')).not.toContain(WIKI_CHARACTER_FACET_UNKNOWN);
    expect(builtinWikiCharacterFacetValues('realm')).toEqual([]);
  });

  it('gives each value of a facet as one option and none for an unknown facet', () => {
    expect(wikiCharacterFacetOptions('affiliation', { affiliation: '散修、青云门' })).toEqual(['散修', '青云门']);
    expect(wikiCharacterFacetOptions('world', { world: '玄天界' })).toEqual(['玄天界']);
    // A builtin record spells unknown out; a Workshop character leaves the facet out.
    expect(wikiCharacterFacetOptions('gender', { gender: WIKI_CHARACTER_FACET_UNKNOWN })).toEqual([]);
    expect(wikiCharacterFacetOptions('gender', {})).toEqual([]);
  });
});
