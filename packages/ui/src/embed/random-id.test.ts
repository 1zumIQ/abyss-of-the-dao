// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createEmbedRandomId } from './random-id';

describe('embed random identifiers', () => {
  it('uses engine randomness when the window provides it', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => bytes.fill(0xab));
    const id = createEmbedRandomId({
      crypto: { getRandomValues },
    } as unknown as Window, 4);

    expect(id).toBe('abababab');
  });

  it('falls back to a time-based identifier without engine randomness', () => {
    const id = createEmbedRandomId({} as unknown as Window, 4);

    expect(id).toMatch(/^[a-z0-9]+_[a-z0-9]+$/u);
  });

  it('never touches the document on the hot path', () => {
    const targetWindow = {
      crypto: { getRandomValues: (bytes: Uint8Array) => bytes.fill(0x01) },
      get document(): never {
        throw new Error('document must not be probed for a random id');
      },
    } as unknown as Window;

    expect(() => createEmbedRandomId(targetWindow, 4)).not.toThrow();
  });
});
