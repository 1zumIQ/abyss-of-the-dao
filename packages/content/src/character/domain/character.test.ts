import { describe, expect, it } from 'vitest';
import {
  characterPortraitAssetsFor,
  characterPrimaryPortraitFor,
  findCharacterByNameOrAlias,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  normalizePortraitVariant,
  splitAffiliations,
} from './index';

function portrait(url: string, theme = 'default') {
  return {
    url,
    theme,
    tags: [],
    width: 1024,
    height: 1536,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: `${url}.jpg`,
      width: 512,
      height: 768,
    },
  };
}

describe('character helpers', () => {
  it('resolves a canonical name before an earlier alias, then the first alias', () => {
    const characters = [
      { name: '甲', aliases: ['青衣', '圣女'] },
      { name: '乙', aliases: ['圣女', '__proto__', 'toString'] },
      { name: '青衣', aliases: [] },
    ];

    expect(findCharacterByNameOrAlias(characters, '青衣')?.name).toBe('青衣');
    expect(findCharacterByNameOrAlias(characters, '圣女')?.name).toBe('甲');
    expect(findCharacterByNameOrAlias(characters, '__proto__')?.name).toBe('乙');
    expect(findCharacterByNameOrAlias(characters, 'constructor')).toBeUndefined();
  });

  it('splits an affiliation text at every separator it is written with', () => {
    expect(splitAffiliations(' 蜀山剑门、昆仑道门,散修，天庭;玉灵宫；极乐宗/阴煞宗／太古王族+散修、、 '))
      .toEqual(['蜀山剑门', '昆仑道门', '散修', '天庭', '玉灵宫', '极乐宗', '阴煞宗', '太古王族', '散修']);
    expect(splitAffiliations(' 、')).toEqual([]);
  });

  it('normalizes only supported portrait variant hints', () => {
    expect(normalizePortraitVariant('male')).toBe('male');
    expect(normalizePortraitVariant('female')).toBe('female');
    expect(normalizePortraitVariant(' FEMALE ')).toBe('female');
    expect(normalizePortraitVariant(' SPECIAL ')).toBe('special');
    expect(normalizePortraitVariant('other')).toBeUndefined();
    expect(normalizePortraitVariant(undefined)).toBeUndefined();
  });

  it('selects the first canonical default, female, or special portrait', () => {
    const defaultPortrait = portrait('default.webp');
    const secondDefaultPortrait = portrait('default-2.webp');
    const femalePortrait = portrait('female.webp', 'female');
    const specialPortrait = portrait('special.webp', 'special');
    const character = {
      gender: '男' as const,
      images: [defaultPortrait, secondDefaultPortrait, femalePortrait, specialPortrait],
    };

    expect(characterPrimaryPortraitFor(character)).toBe(defaultPortrait);
    expect(characterPrimaryPortraitFor(character, 'male')).toBe(defaultPortrait);
    expect(characterPrimaryPortraitFor(character, 'female')).toBe(femalePortrait);
    expect(characterPrimaryPortraitFor(character, 'special')).toBe(specialPortrait);
    expect(hasFemalePortraitVariant(character)).toBe(true);
    expect(hasSpecialPortraitVariant(character)).toBe(true);
  });

  it('falls back to the canonical default when an alternate or any portrait is missing', () => {
    const defaultPortrait = portrait('default.webp');

    expect(characterPrimaryPortraitFor({
      images: [defaultPortrait],
    }, 'female')).toBe(defaultPortrait);
    expect(characterPrimaryPortraitFor({
      images: [defaultPortrait],
    }, 'special')).toBe(defaultPortrait);
    expect(hasSpecialPortraitVariant({
      images: [defaultPortrait],
    })).toBe(false);
    expect(characterPrimaryPortraitFor({}, 'female')).toBeUndefined();
  });

  it('detects special portrait variants and resolves special assets', () => {
    const defaultPortrait = portrait('default.webp');
    const specialPortrait = portrait('special.webp', 'special');
    const character = {
      gender: '女' as const,
      images: [defaultPortrait, specialPortrait],
    };

    expect(hasSpecialPortraitVariant(character)).toBe(true);
    expect(characterPrimaryPortraitFor(character, 'special')).toBe(specialPortrait);
    expect(hasSpecialPortraitVariant({})).toBe(false);
  });

  it('selects default portraits by index and clamps out-of-range indices', () => {
    const firstPortrait = portrait('default-1.webp');
    const secondPortrait = portrait('default-2.webp');
    const character = {
      images: [firstPortrait, secondPortrait, portrait('winter.webp', 'winter'), portrait('special.webp', 'special')],
    };

    expect(characterPortraitAssetsFor(character)).toEqual([firstPortrait, secondPortrait, portrait('winter.webp', 'winter')]);
    expect(characterPortraitAssetsFor(character, 'special')).toHaveLength(1);
    expect(characterPortraitAssetsFor({}, 'male')).toEqual([]);
    expect(characterPrimaryPortraitFor(character, 'male', 1)).toBe(secondPortrait);
    expect(characterPrimaryPortraitFor(character, 'male', 5)).toBe(firstPortrait);
  });

  it('independently excludes opt-in image themes from the default bucket', () => {
    const defaultPortrait = portrait('default.webp');
    const naiPortrait = portrait('nai.webp', 'nai');
    const realPortrait = portrait('real.webp', 'real');
    const character = {
      images: [
        defaultPortrait,
        naiPortrait,
        realPortrait,
        portrait('winter.webp', 'winter'),
        portrait('special.webp', 'special'),
      ],
    };

    expect(characterPortraitAssetsFor(character, 'male', { excludedThemes: new Set(['nai', 'real']) }))
      .toEqual([defaultPortrait, portrait('winter.webp', 'winter')]);
    expect(characterPortraitAssetsFor(character, 'male', { excludedThemes: new Set(['real']) }))
      .toEqual([defaultPortrait, naiPortrait, portrait('winter.webp', 'winter')]);
    expect(characterPortraitAssetsFor(character, 'male', { excludedThemes: new Set(['nai']) }))
      .toEqual([defaultPortrait, realPortrait, portrait('winter.webp', 'winter')]);
    expect(characterPortraitAssetsFor(character, 'male')).toContain(naiPortrait);
    expect(characterPortraitAssetsFor(character, 'male')).toContain(realPortrait);
    expect(characterPortraitAssetsFor(character, 'special', { excludedThemes: new Set(['nai', 'real']) })).toHaveLength(1);
    expect(characterPrimaryPortraitFor(character, 'male', 1, { excludedThemes: new Set(['nai', 'real']) }))
      .toEqual(portrait('winter.webp', 'winter'));
    expect(characterPrimaryPortraitFor({ images: [naiPortrait] }, 'male', 0, { excludedThemes: new Set(['nai']) }))
      .toBeUndefined();
    expect(characterPrimaryPortraitFor({ images: [realPortrait] }, 'male', 0, { excludedThemes: new Set(['real']) }))
      .toBeUndefined();
  });
});
