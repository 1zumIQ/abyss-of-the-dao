import { describe, expect, it } from 'vitest';
import { characterImageFor, normalizeImageVersion } from './character';

describe('shared character helpers', () => {
  it('normalizes image versions for API and frontend callers', () => {
    expect(normalizeImageVersion('v49')).toBe('v49');
    expect(normalizeImageVersion(' V50 ')).toBe('v50');
    expect(normalizeImageVersion('bad')).toBeUndefined();
  });

  it('falls back to the next available character image version', () => {
    expect(characterImageFor({ images: { v49: '', v50: 'v50.png', v51: '' } }, 'v51')).toBe('v50.png');
  });
});
