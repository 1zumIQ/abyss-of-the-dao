import { describe, expect, it } from '@jest/globals';

import type { DraftCoordinatorSnapshot, DraftSaveState } from './draft-mutation-coordinator';
import {
  draftHistoryMarker,
  draftHistoryMarkersEqual,
  draftHistoryTraversalDelta,
  draftNavigationBlockReason,
  draftNavigationFlushSectionIds,
  draftTraverseNavigationTarget,
  withDraftHistoryMarker,
} from './navigation-guard';

function snapshot(input: Readonly<{
  blocked?: boolean;
  state?: DraftSaveState;
  generation?: number;
  savedGeneration?: number;
}> = {}): DraftCoordinatorSnapshot {
  return {
    revision: 4,
    blocked: input.blocked ?? false,
    activeSection: null,
    sections: {
      basic: {
        value: {},
        generation: input.generation ?? 0,
        savedGeneration: input.savedGeneration ?? 0,
        state: input.state ?? 'clean',
        message: null,
      },
    },
  };
}

describe('draftNavigationBlockReason', () => {
  it('allows a clean acknowledged draft to use normal SPA links', () => {
    expect(draftNavigationBlockReason(snapshot())).toBeNull();
  });

  it('blocks dirty and in-flight states before internal navigation', () => {
    expect(draftNavigationBlockReason(snapshot({ generation: 2, savedGeneration: 1 }))).toBe('dirty');
    expect(draftNavigationBlockReason(snapshot({ state: 'saving' }))).toBe('saving');
    expect(draftNavigationBlockReason(snapshot({ state: 'reconciling' }))).toBe('saving');
  });

  it('gives a global conflict precedence over every section state', () => {
    expect(draftNavigationBlockReason(snapshot({ blocked: true, state: 'dirty' }))).toBe('conflict');
    expect(draftNavigationBlockReason(snapshot({ state: 'conflict' }))).toBe('conflict');
  });

  it('flushes every dirty or in-flight section before replaying navigation', () => {
    const base = snapshot();
    expect(draftNavigationFlushSectionIds({
      ...base,
      sections: {
        clean: base.sections.basic!,
        dirty: { ...base.sections.basic!, generation: 2, savedGeneration: 1, state: 'dirty' },
        saving: { ...base.sections.basic!, state: 'saving' },
        reconciling: { ...base.sections.basic!, state: 'reconciling' },
        settledError: { ...base.sections.basic!, state: 'error' },
      },
    })).toEqual(['dirty', 'saving', 'reconciling']);
  });
});

describe('draft history markers', () => {
  it('preserves framework state while attaching a global history position', () => {
    const state = withDraftHistoryMarker(
      { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['workshop'] } },
      { sessionId: 'session-a', position: 7 },
    );

    expect(state).toMatchObject({
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['workshop'] },
    });
    expect(draftHistoryMarker(state)).toEqual({ sessionId: 'session-a', position: 7 });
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
      expect(draftHistoryMarker(state)).toBeNull();
    },
  );

  it.each([null, 'state', ['state']])(
    'does not change native non-object history state: %p',
    (state) => {
      expect(withDraftHistoryMarker(state, { sessionId: 'session-a', position: 1 })).toBe(state);
    },
  );

  it('computes exact Back, Forward, and multi-step deltas only within one session', () => {
    const origin = { sessionId: 'session-a', position: 4 };

    expect(draftHistoryTraversalDelta(origin, { sessionId: 'session-a', position: 1 })).toBe(-3);
    expect(draftHistoryTraversalDelta(origin, { sessionId: 'session-a', position: 6 })).toBe(2);
    expect(draftHistoryTraversalDelta(origin, { sessionId: 'session-b', position: 6 })).toBeNull();
    expect(draftHistoryTraversalDelta(origin, null)).toBeNull();
    expect(draftHistoryMarkersEqual(origin, { ...origin })).toBe(true);
    expect(draftHistoryMarkersEqual(origin, { sessionId: 'session-a', position: 3 })).toBe(false);
  });
});

describe('Navigation API traverse eligibility', () => {
  const eligible = {
    navigationType: 'traverse',
    cancelable: true,
    canIntercept: true,
    destination: {
      sameDocument: true,
      key: 'entry-key',
      index: 3,
    },
  } as const;

  it('returns the stable key and exact index for a guardable traversal', () => {
    expect(draftTraverseNavigationTarget(eligible)).toEqual({ key: 'entry-key', index: 3 });
  });

  it.each([
    { ...eligible, navigationType: 'push' },
    { ...eligible, cancelable: false },
    { ...eligible, canIntercept: false },
    { ...eligible, destination: { ...eligible.destination, sameDocument: false } },
    { ...eligible, destination: { ...eligible.destination, key: '' } },
    { ...eligible, destination: { ...eligible.destination, index: -1 } },
  ])('rejects a traversal that cannot be canceled and replayed: %p', (event) => {
    expect(draftTraverseNavigationTarget(event)).toBeNull();
  });
});
