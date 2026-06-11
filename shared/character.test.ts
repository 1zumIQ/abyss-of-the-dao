import { describe, expect, it } from 'vitest';
import { characterImageFor } from './character';

describe('shared character helpers', () => {
  it('reads the selected concrete version image only', () => {
    expect(characterImageFor({ images: { v49: '', v50: 'v50.png', v51: '' } }, 'v51')).toBe('');
    expect(characterImageFor({ images: { v49: '', v50: 'v50.png', v51: '' } }, 'v50')).toBe('v50.png');
  });

  it('resolves latest to the current latest concrete version', () => {
    expect(characterImageFor({ images: { v49: '', v50: '', v51: 'fresh.png' } }, 'latest')).toBe('fresh.png');
  });
});
