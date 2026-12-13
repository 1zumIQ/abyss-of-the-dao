import { describe, expect, it } from 'vitest';

import {
  sessionHistoryMarker,
  sessionHistoryMarkersEqual,
  sessionHistoryTraversalDelta,
} from './session-history';

describe('session history markers', () => {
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
