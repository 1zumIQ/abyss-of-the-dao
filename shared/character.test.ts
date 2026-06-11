import { describe, expect, it } from 'vitest';
import { characterImageFor } from './character';

describe('shared character helpers', () => {
  it('reads the version-scoped image stored on the character record', () => {
    expect(characterImageFor({ image: 'v50.png' }, 'v51')).toBe('v50.png');
    expect(characterImageFor({ image: 'v50.png' }, 'v50')).toBe('v50.png');
  });

  it('keeps latest callers on the same data-record contract', () => {
    expect(characterImageFor({ image: 'fresh.png' }, 'latest')).toBe('fresh.png');
  });
});
