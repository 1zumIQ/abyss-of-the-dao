import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  developmentInspectorPort,
  developmentPort,
  developmentPortOffset,
  shiftDevelopmentOriginPort,
} from '@daoyuan/config/development-ports';

import { wikiDevelopmentOrigins } from '../../dev/development-origins.ts';

const zones = ['wiki', 'workshop', 'scripts', 'check-ip', 'notifications'] as const;
const inspectedZones = ['wiki', 'workshop', 'check-ip', 'notifications'] as const;
const environmentAt = (offset: number) => ({ DAOYUAN_DEV_PORT_OFFSET: String(offset) });

/** The largest offset the module accepts, found from its own behaviour. */
function maximumOffset(): number {
  let low = 0;
  let high = 65_535;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    try {
      developmentPortOffset(environmentAt(middle));
      low = middle;
    } catch {
      high = middle - 1;
    }
  }
  return low;
}

describe('development ports', () => {
  const maximum = maximumOffset();

  it('for every accepted offset, gives every zone and inspector its own valid TCP port', () => {
    for (let offset = 0; offset <= maximum; offset += 1) {
      const environment = environmentAt(offset);
      const ports = [
        ...zones.map((zone) => developmentPort(zone, environment)),
        ...inspectedZones.map((zone) => developmentInspectorPort(zone, environment)),
      ];
      if (new Set(ports).size !== ports.length || ports.some((port) => port < 1 || port > 65_535)) {
        expect.fail(`offset ${offset} yields ports ${ports.join(', ')}`);
      }
    }
  });

  it('for every accepted offset, keeps the Wiki origins on its shifted listener', () => {
    expect(wikiDevelopmentOrigins(environmentAt(0))).toEqual({});
    for (let offset = 1; offset <= maximum; offset += 1) {
      const environment = environmentAt(offset);
      const origin = `http://127.0.0.1:${developmentPort('wiki', environment)}`;
      const origins = wikiDevelopmentOrigins(environment);
      if (Object.values(origins).some((value) => value !== origin) || Object.keys(origins).length !== 3) {
        expect.fail(`offset ${offset} yields ${JSON.stringify(origins)}`);
      }
    }
  });

  it('accepts an offset exactly when it is a whole number no port overflows at', () => {
    fc.assert(fc.property(
      // The offset arrives as text, which has one spelling for zero.
      fc.oneof(fc.integer({ min: -10, max: 70_000 }), fc.double({ noNaN: true, min: -5, max: 70_000 }))
        .map((offset) => (offset === 0 ? 0 : offset)),
      (offset) => {
        const accepted = Number.isInteger(offset) && offset >= 0 && offset <= maximum;
        if (accepted) expect(developmentPortOffset(environmentAt(offset))).toBe(offset);
        else expect(() => developmentPortOffset(environmentAt(offset))).toThrow(Error);
      },
    ), { numRuns: 300, seed: 20261208 });
  });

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
