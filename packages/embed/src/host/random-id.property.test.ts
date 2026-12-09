import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { createEmbedRandomId } from './random-id';

describe('embed random identifiers', () => {
  it('spell every random byte as two lowercase hex digits, in order', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 64 }), (bytes) => {
        const target = {
          crypto: { getRandomValues: (array: Uint8Array) => { array.set(bytes); return array; } },
        } as unknown as Window;

        const id = createEmbedRandomId(target, bytes.length);
        expect(id).toMatch(/^(?:[0-9a-f]{2})*$/u);
        expect(Buffer.from(id, 'hex')).toEqual(Buffer.from(bytes));
      }),
      { numRuns: 200, seed: 20261215 },
    );
  });
});
