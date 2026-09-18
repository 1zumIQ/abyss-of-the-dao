import { describe, expect, it, vi } from 'vitest';
import { createEmbedRandomId } from './random-id';

describe('embed random identifiers', () => {
  it('uses engine randomness when the window provides it', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => bytes.fill(0xab));
    const id = createEmbedRandomId({
      crypto: { getRandomValues },
    } as unknown as Window, 4);

    expect(getRandomValues).toHaveBeenCalledOnce();
    expect(id).toBe('abababab');
  });

  it('falls back to a time-based identifier without engine randomness', () => {
    const id = createEmbedRandomId({} as unknown as Window, 4);

    expect(id).toMatch(/^[a-z0-9]+_[a-z0-9]+$/u);
  });
});
