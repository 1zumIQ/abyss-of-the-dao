import { v4 as uuidV4 } from 'uuid';

import {
  sessionHistoryMarker,
  withSessionHistoryMarker,
  type SessionHistoryMarker,
} from '@daoyuan/workshop-client/browser/session-history';

import type { DraftCoordinatorSnapshot } from './draft-mutation-coordinator';

export type DraftNavigationBlockReason = 'dirty' | 'saving' | 'conflict';

export type WorkshopHistoryTracker = {
  current: SessionHistoryMarker | null;
};

const WORKSHOP_HISTORY_TRACKER_KEY = '__daoyuanWorkshopHistoryTrackerV1' as const;

type TrackedWindow = Window & {
  [WORKSHOP_HISTORY_TRACKER_KEY]?: WorkshopHistoryTracker;
};

function newHistoryMarker(): SessionHistoryMarker {
  return { sessionId: uuidV4(), position: 0 };
}

/**
 * Installs one page-lifetime tracker instead of stacking per-draft wrappers.
 * It composes with Next whether Next wraps History before or after this call,
 * and deliberately remains installed when the Workshop layout unmounts.
 */
export function installWorkshopHistoryTracker(browser: Window): WorkshopHistoryTracker {
  const trackedWindow = browser as TrackedWindow;
  const existing = trackedWindow[WORKSHOP_HISTORY_TRACKER_KEY];
  if (existing) return existing;

  const history = browser.history;
  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;
  const tracker: WorkshopHistoryTracker = {
    current: sessionHistoryMarker(history.state),
  };
  trackedWindow[WORKSHOP_HISTORY_TRACKER_KEY] = tracker;

  if (!tracker.current) {
    const marker = newHistoryMarker();
    const state = withSessionHistoryMarker(history.state, marker);
    if (sessionHistoryMarker(state)) {
      originalReplaceState.call(history, state, '', browser.location.href);
      tracker.current = marker;
    }
  }

  history.pushState = (state, unused, url) => {
    const marker = tracker.current
      ? { ...tracker.current, position: tracker.current.position + 1 }
      : newHistoryMarker();
    const nextState = withSessionHistoryMarker(state, marker);
    originalPushState.call(history, nextState, unused, url);
    tracker.current = sessionHistoryMarker(nextState);
  };
  history.replaceState = (state, unused, url) => {
    const marker = tracker.current ?? sessionHistoryMarker(state) ?? newHistoryMarker();
    const nextState = withSessionHistoryMarker(state, marker);
    originalReplaceState.call(history, nextState, unused, url);
    tracker.current = sessionHistoryMarker(nextState);
  };
  browser.addEventListener('popstate', (event) => {
    tracker.current = sessionHistoryMarker(event.state);
  });
  return tracker;
}

/** Returns the stable destination key of a cancelable, replayable traversal. */
export function draftTraverseNavigationKey(event: Readonly<{
  navigationType: string;
  cancelable: boolean;
  canIntercept: boolean;
  destination: Readonly<{
    sameDocument: boolean;
    key: string;
  }>;
}>): string | null {
  if (
    event.navigationType !== 'traverse'
    || !event.cancelable
    || !event.canIntercept
    || !event.destination.sameDocument
    || event.destination.key.length === 0
  ) return null;
  return event.destination.key;
}

export function draftNavigationBlockReason(
  snapshot: DraftCoordinatorSnapshot,
): DraftNavigationBlockReason | null {
  if (
    snapshot.blocked
    || Object.values(snapshot.sections).some(({ state }) => state === 'conflict')
  ) return 'conflict';
  if (Object.values(snapshot.sections).some(({ state }) => (
    state === 'saving' || state === 'reconciling'
  ))) return 'saving';
  if (Object.values(snapshot.sections).some((section) => (
    section.generation !== section.savedGeneration || section.state === 'dirty'
  ))) return 'dirty';
  return null;
}

export function draftPendingSaveSectionIds(
  snapshot: DraftCoordinatorSnapshot,
): readonly string[] {
  return Object.entries(snapshot.sections)
    .filter(([, section]) => (
      section.generation !== section.savedGeneration
      || section.state === 'saving'
      || section.state === 'reconciling'
      || section.state === 'error'
    ))
    .map(([sectionId]) => sectionId);
}
