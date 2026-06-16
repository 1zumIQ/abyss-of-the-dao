import { describe, expect, it } from '@jest/globals';
import { characterImageFor, characterOgImageFor } from './character';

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
});
