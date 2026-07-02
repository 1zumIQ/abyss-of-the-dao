import { describe, expect, it } from '@jest/globals';
import {
  characterImageFor,
  characterOgImageFor,
  characterPortraitAssetFor,
  hasFemalePortraitVariant,
  normalizePortraitVariant,
} from './character';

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
});
