import { describe, expect, it } from 'vitest';

import {
  sessionHistoryMarker,
  sessionHistoryMarkersEqual,
  sessionHistoryTraversalDelta,
  withSessionHistoryMarker,
} from './session-history';

describe('session history markers', () => {
  it('preserves framework state while attaching a global history position', () => {
    const state = withSessionHistoryMarker(
      { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['workshop'] } },
      { sessionId: 'session-a', position: 7 },
    );

    expect(state).toMatchObject({
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['workshop'] },
    });
    expect(sessionHistoryMarker(state)).toEqual({ sessionId: 'session-a', position: 7 });
  });

  it.each([
    null,
    'state',
    [],
    { __daoyuanWorkshopDraftHistory: { sessionId: '', position: 1 } },
    { __daoyuanWorkshopDraftHistory: { sessionId: 'session-a', position: -1 } },
    { __daoyuanWorkshopDraftHistory: { sessionId: 'session-a', position: 1.5 } },
  ])(
    'fails closed for malformed history state: %p',
    (state) => {
      expect(sessionHistoryMarker(state)).toBeNull();
    },
  );

  it.each([null, undefined])(
    'marks an absent history state written by shallow URL updates: %p',
    (state) => {
      const marked = withSessionHistoryMarker(state, { sessionId: 'session-a', position: 1 });

      expect(sessionHistoryMarker(marked)).toEqual({ sessionId: 'session-a', position: 1 });
    },
  );

  it.each(['state', ['state']])(
    'does not change native primitive or array history state: %p',
    (state) => {
      expect(withSessionHistoryMarker(state, { sessionId: 'session-a', position: 1 })).toBe(state);
    },
  );

  it('computes exact Back, Forward, and multi-step deltas only within one session', () => {
    const origin = { sessionId: 'session-a', position: 4 };

    expect(sessionHistoryTraversalDelta(origin, { sessionId: 'session-a', position: 1 })).toBe(-3);
    expect(sessionHistoryTraversalDelta(origin, { sessionId: 'session-a', position: 6 })).toBe(2);
    expect(sessionHistoryTraversalDelta(origin, { sessionId: 'session-b', position: 6 })).toBeNull();
    expect(sessionHistoryTraversalDelta(origin, null)).toBeNull();
    expect(sessionHistoryMarkersEqual(origin, { ...origin })).toBe(true);
    expect(sessionHistoryMarkersEqual(origin, { sessionId: 'session-a', position: 3 })).toBe(false);
  });
});
