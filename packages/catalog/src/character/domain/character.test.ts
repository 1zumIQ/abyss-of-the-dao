import { describe, expect, it } from 'vitest';
import {
  characterImageFor,
  characterOgImageFor,
  characterPortraitAssetFor,
  characterPortraitAssetsFor,
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  hasSpecialPortraitVariant,
  normalizePortraitVariant,
} from './index';

function portrait(url: string) {
  return {
    url,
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
  it('reads the version-scoped image stored on the character record', () => {
    expect(characterImageFor({ image: 'v50.png' }, 'v49')).toBe('v50.png');
    expect(characterImageFor({ image: 'v50.png' }, 'v51')).toBe('v50.png');
    expect(characterImageFor({ image: 'v50.png' }, 'v50')).toBe('v50.png');
  });

  it('prefers the OG JPEG image and avoids WebP fallbacks', () => {
    expect(characterOgImageFor({ image: 'portrait.webp', imageOg: 'portrait.og.jpg' })).toBe('portrait.og.jpg');
    expect(characterOgImageFor({ image: 'portrait.jpg' })).toBe('portrait.jpg');
    expect(characterOgImageFor({ image: 'portrait.webp' })).toBe('');
  });

  it('normalizes only supported portrait variant hints', () => {
    expect(normalizePortraitVariant('male')).toBe('male');
    expect(normalizePortraitVariant('female')).toBe('female');
    expect(normalizePortraitVariant(' FEMALE ')).toBe('female');
    expect(normalizePortraitVariant(' SPECIAL ')).toBe('special');
    expect(normalizePortraitVariant('other')).toBeUndefined();
    expect(normalizePortraitVariant(undefined)).toBeUndefined();
  });

  it('resolves female portrait assets only for male characters with a valid variant', () => {
    const character = {
      name: '韩立',
      gender: '男' as const,
      image: 'male.webp',
      imageThumb: 'male.thumb.webp',
      imageOg: 'male.og.jpg',
      portraitVariants: {
        female: {
          image: 'female.webp',
          imageThumb: 'female.thumb.webp',
          imageOg: 'female.og.jpg',
        },
      },
    };

    expect(hasFemalePortraitVariant(character)).toBe(true);
    expect(characterPortraitAssetFor(character, 'female')).toEqual({
      image: 'female.webp',
      imageThumb: 'female.thumb.webp',
      imageOg: 'female.og.jpg',
    });
    expect(characterImageFor(character, 'v52', 'female')).toBe('female.webp');
    expect(characterOgImageFor(character, 'female')).toBe('female.og.jpg');
  });

  it('falls back to the default portrait when female assets are unavailable', () => {
    const maleWithoutFemale = { name: '韩立', gender: '男' as const, image: 'male.webp', imageOg: 'male.og.jpg' };
    const femaleCharacter = {
      name: '林若悠',
      gender: '女' as const,
      image: 'female-default.webp',
      portraitVariants: {
        female: { image: 'female-alt.webp' },
      },
    };

    expect(hasFemalePortraitVariant(maleWithoutFemale)).toBe(false);
    expect(characterImageFor(maleWithoutFemale, 'v52', 'female')).toBe('male.webp');
    expect(hasFemalePortraitVariant(femaleCharacter)).toBe(false);
    expect(characterImageFor(femaleCharacter, 'v52', 'female')).toBe('female-default.webp');
  });

  it('selects the first canonical default, female, or special portrait', () => {
    const defaultPortrait = portrait('default.webp');
    const secondDefaultPortrait = portrait('default-2.webp');
    const femalePortrait = portrait('female.webp');
    const specialPortrait = portrait('special.webp');
    const character = {
      gender: '男' as const,
      portraits: {
        default: [defaultPortrait, secondDefaultPortrait],
        female: [femalePortrait],
        special: [specialPortrait],
      },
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
      portraits: { default: [defaultPortrait], female: [], special: [] },
    }, 'female')).toBe(defaultPortrait);
    expect(characterPrimaryPortraitFor({
      portraits: { default: [defaultPortrait], female: [], special: [] },
    }, 'special')).toBe(defaultPortrait);
    expect(hasSpecialPortraitVariant({
      portraits: { default: [defaultPortrait], female: [], special: [] },
    })).toBe(false);
    expect(characterPrimaryPortraitFor({}, 'female')).toBeUndefined();
  });

  it('detects special portrait variants and resolves special assets', () => {
    const defaultPortrait = portrait('default.webp');
    const specialPortrait = portrait('special.webp');
    const character = {
      gender: '女' as const,
      portraits: {
        default: [defaultPortrait],
        female: [],
        special: [specialPortrait],
      },
    };

    expect(hasSpecialPortraitVariant(character)).toBe(true);
    expect(characterPrimaryPortraitFor(character, 'special')).toBe(specialPortrait);
    expect(hasSpecialPortraitVariant({ portraits: { default: [defaultPortrait], female: [], special: [] } })).toBe(false);
    expect(hasSpecialPortraitVariant({})).toBe(false);
  });

  it('selects default portraits by index and clamps out-of-range indices', () => {
    const firstPortrait = portrait('default-1.webp');
    const secondPortrait = portrait('default-2.webp');
    const character = {
      portraits: {
        default: [firstPortrait, secondPortrait],
        female: [],
        special: [portrait('special.webp')],
      },
    };

    expect(characterPortraitAssetsFor(character)).toEqual([firstPortrait, secondPortrait]);
    expect(characterPortraitAssetsFor(character, 'special')).toHaveLength(1);
    expect(characterPortraitAssetsFor({}, 'male')).toEqual([]);
    expect(characterPrimaryPortraitFor(character, 'male', 1)).toBe(secondPortrait);
    expect(characterPrimaryPortraitFor(character, 'male', 5)).toBe(firstPortrait);
  });
});
