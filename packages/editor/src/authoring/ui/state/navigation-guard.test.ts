import { describe, expect, it } from 'vitest';

import type { DraftCoordinatorSnapshot, DraftSaveState } from './draft-mutation-coordinator';
import {
  draftNavigationBlockReason,
  draftPendingSaveSectionIds,
  draftTraverseNavigationKey,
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

  it('selects every dirty, in-flight, or failed section for saving', () => {
    const base = snapshot();
    expect(draftPendingSaveSectionIds({
      ...base,
      sections: {
        clean: base.sections.basic!,
        dirty: { ...base.sections.basic!, generation: 2, savedGeneration: 1, state: 'dirty' },
        saving: { ...base.sections.basic!, state: 'saving' },
        reconciling: { ...base.sections.basic!, state: 'reconciling' },
        settledError: { ...base.sections.basic!, state: 'error' },
      },
    })).toEqual(['dirty', 'saving', 'reconciling', 'settledError']);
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
    },
  } as const;

  it('returns the stable key for a guardable traversal', () => {
    expect(draftTraverseNavigationKey(eligible)).toBe('entry-key');
  });

  it.each([
    { ...eligible, navigationType: 'push' },
    { ...eligible, cancelable: false },
    { ...eligible, canIntercept: false },
    { ...eligible, destination: { ...eligible.destination, sameDocument: false } },
    { ...eligible, destination: { ...eligible.destination, key: '' } },
  ])('rejects a traversal that cannot be canceled and replayed: %p', (event) => {
    expect(draftTraverseNavigationKey(event)).toBeNull();
  });
});
