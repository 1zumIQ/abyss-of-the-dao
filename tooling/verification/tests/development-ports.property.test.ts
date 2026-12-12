import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { shiftDevelopmentOriginPort } from '@daoyuan/config/development-ports';

describe('development ports', () => {
  it('shifts an origin\'s port by the offset and nothing else, or refuses', () => {
    fc.assert(fc.property(
      fc.constantFrom('http', 'https'),
      fc.constantFrom('127.0.0.1', 'localhost', 'wiki.localhost'),
      fc.integer({ min: 1, max: 65_535 }),
      fc.integer({ min: 1, max: 65_535 }),
      (scheme, host, port, offset) => {
        // A scheme's default port is not written in an origin, so it cannot be shifted.
        fc.pre(port !== (scheme === 'http' ? 80 : 443));
        const origin = `${scheme}://${host}:${port}`;
        if (port + offset > 65_535) {
          expect(() => shiftDevelopmentOriginPort(origin, offset)).toThrow(Error);
          return;
        }
        const shifted = new URL(shiftDevelopmentOriginPort(origin, offset));
        expect([shifted.protocol, shifted.hostname]).toEqual([`${scheme}:`, host]);
        expect(Number(shifted.port || (scheme === 'http' ? 80 : 443))).toBe(port + offset);
      },
    ), { numRuns: 300, seed: 20261208 });
  });
});
