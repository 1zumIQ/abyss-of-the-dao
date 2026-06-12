import { describe, expect, it } from '@jest/globals';
import { characterImageFor } from './character';

describe('shared character helpers', () => {
  it('reads the version-scoped image stored on the character record', () => {
    expect(characterImageFor({ image: 'v50.png' }, 'v49')).toBe('v50.png');
    expect(characterImageFor({ image: 'v50.png' }, 'v51')).toBe('v50.png');
    expect(characterImageFor({ image: 'v50.png' }, 'v50')).toBe('v50.png');
  });
});
