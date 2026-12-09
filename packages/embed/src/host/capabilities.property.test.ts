import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  listMissingEmbedCapabilities,
  readEmbedCapabilities,
  type EmbedCapabilities,
  type EmbedCapability,
} from './capabilities';

const none = readEmbedCapabilities(undefined);
const CAPABILITIES = Object.keys(none) as EmbedCapability[];
const labelOf = (capability: EmbedCapability) => listMissingEmbedCapabilities(none, [capability])[0];

const snapshotArb: fc.Arbitrary<EmbedCapabilities> = fc.record(
  Object.fromEntries(CAPABILITIES.map((capability) => [capability, fc.boolean()])) as Record<EmbedCapability, fc.Arbitrary<boolean>>,
);

// A window whose globals a host may have replaced with anything.
const globalValueArb = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.constant(() => undefined),
  fc.anything({ maxDepth: 1 }),
);
const windowArb = fc.option(fc.record({
  document: fc.oneof(globalValueArb, globalValueArb.map((element) => ({ createElement: () => element }))),
  fetch: globalValueArb,
  AbortController: globalValueArb,
  AbortSignal: fc.oneof(globalValueArb, fc.record({ prototype: globalValueArb, timeout: globalValueArb, any: globalValueArb })),
  customElements: globalValueArb,
  crypto: fc.oneof(globalValueArb, fc.record({ getRandomValues: globalValueArb, randomUUID: globalValueArb })),
  WebAssembly: fc.oneof(globalValueArb, fc.record({ instantiate: globalValueArb })),
}, { requiredKeys: [] }), { nil: undefined });

describe('embed capabilities', () => {
  it('gives every capability one distinct diagnostic label of letters, digits and _.:-', () => {
    const labels = CAPABILITIES.map(labelOf);
    for (const label of labels) expect(label).toMatch(/^[A-Za-z0-9_.:-]+$/u);
    expect(new Set(labels).size).toBe(CAPABILITIES.length);
  });

  it('names one label per missing requirement, in requirement order, and none for a present one', () => {
    fc.assert(
      fc.property(snapshotArb, fc.array(fc.constantFrom(...CAPABILITIES), { maxLength: 8 }), (snapshot, required) => {
        const missing = listMissingEmbedCapabilities(snapshot, required);
        expect(missing).toEqual(required.filter((capability) => !snapshot[capability]).map(labelOf));
        const everything = Object.fromEntries(CAPABILITIES.map((capability) => [capability, true])) as EmbedCapabilities;
        expect(listMissingEmbedCapabilities(everything, required)).toEqual([]);
      }),
      { numRuns: 200, seed: 20261216 },
    );
  });

  it('reads any window, whatever its globals hold, without throwing', () => {
    fc.assert(
      fc.property(windowArb, (target) => {
        const snapshot = readEmbedCapabilities(target as unknown as Window | undefined);
        expect(Object.keys(snapshot)).toEqual(CAPABILITIES);
        for (const capability of CAPABILITIES) expect(typeof snapshot[capability]).toBe('boolean');
      }),
      { numRuns: 300, seed: 20261217 },
    );
  });
});
