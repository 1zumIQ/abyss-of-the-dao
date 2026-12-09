// @vitest-environment jsdom

import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { readHistoryEntryValue, writeHistoryEntryValue } from './history-entry-state';
import {
  sessionHistoryMarker,
  sessionHistoryMarkersEqual,
  sessionHistoryTraversalDelta,
  withSessionHistoryMarker,
} from './session-history';

const markerArb = fc.record({
  sessionId: fc.string({ minLength: 1, maxLength: 8 }),
  position: fc.nat({ max: 1_000 }),
});
/** History states routers and shallow URL updates write: objects, nothing, primitives and arrays. */
const stateArb = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.dictionary(fc.constantFrom('__NA', 'tree', 'key', 'scroll'), fc.jsonValue(), { maxKeys: 3 }),
  fc.oneof(fc.string(), fc.integer(), fc.boolean()),
  fc.array(fc.jsonValue(), { maxLength: 3 }),
);

afterEach(() => { window.history.replaceState(null, ''); });

describe('session history markers', () => {
  it('carries a marker on any object or absent state, keeping the state, and leaves primitives and arrays alone', () => {
    fc.assert(
      fc.property(stateArb, markerArb, (state, marker) => {
        const marked = withSessionHistoryMarker(state, marker);
        if (state === null || state === undefined || (typeof state === 'object' && !Array.isArray(state))) {
          expect(sessionHistoryMarker(marked)).toEqual(marker);
          if (state) expect(marked).toMatchObject(state);
        } else {
          expect(marked).toBe(state);
          expect(sessionHistoryMarker(marked)).toBeNull();
        }
      }),
      { numRuns: 200, seed: 20261248 },
    );
  });

  it('reads only well-formed markers: a non-empty session and a non-negative safe position', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.string({ maxLength: 4 }), fc.integer(), fc.constant(undefined)),
        fc.oneof(fc.integer({ min: -3, max: 3 }), fc.double(), fc.constant(Number.MAX_SAFE_INTEGER + 2), fc.string()),
        (sessionId, position) => {
          const state = withSessionHistoryMarker({}, { sessionId, position } as never);
          const valid = typeof sessionId === 'string' && sessionId !== ''
            && Number.isSafeInteger(position) && (position as number) >= 0;
          expect(sessionHistoryMarker(state)).toEqual(valid ? { sessionId, position } : null);
        },
      ),
      { numRuns: 200, seed: 20261249 },
    );
  });

  it('measures traversal within one session as a difference of positions, and none across sessions', () => {
    fc.assert(
      fc.property(markerArb, markerArb, markerArb, (first, second, third) => {
        const delta = sessionHistoryTraversalDelta(first, second);
        if (first.sessionId !== second.sessionId) {
          expect(delta).toBeNull();
          return;
        }
        expect(delta).toBe(second.position - first.position);
        expect(sessionHistoryTraversalDelta(second, first)).toBe(-delta! || 0);
        expect(delta === 0).toBe(sessionHistoryMarkersEqual(first, second));
        if (third.sessionId === first.sessionId) {
          expect(delta! + sessionHistoryTraversalDelta(second, third)!).toBe(sessionHistoryTraversalDelta(first, third));
        }
      }),
      { numRuns: 200, seed: 20261250 },
    );
  });
});

describe('history entry state', () => {
  it('reads back the last value written per key, keeping router state and the session marker', () => {
    const writeArb = fc.record({ key: fc.constantFrom('page', 'tab', 'selection'), value: fc.jsonValue() });
    fc.assert(
      fc.property(markerArb, fc.array(writeArb, { maxLength: 8 }), (marker, writes) => {
        window.history.replaceState(withSessionHistoryMarker({ __NA: true }, marker), '');
        const model = new Map<string, unknown>();
        for (const { key, value } of writes) {
          writeHistoryEntryValue(key, value);
          model.set(key, value);
        }
        for (const key of ['page', 'tab', 'selection']) {
          expect(readHistoryEntryValue(key, (value) => value)).toEqual(model.has(key) ? model.get(key) : null);
        }
        expect(window.history.state).toMatchObject({ __NA: true });
        expect(sessionHistoryMarker(window.history.state)).toEqual(marker);
      }),
      { numRuns: 100, seed: 20261251 },
    );
  });
});
