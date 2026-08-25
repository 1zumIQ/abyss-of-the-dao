import {
  sessionHistoryMarker,
  sessionHistoryMarkersEqual,
  sessionHistoryTraversalDelta,
  withSessionHistoryMarker,
  type SessionHistoryMarker,
} from '@/platform/browser/session-history';

import type { DraftCoordinatorSnapshot } from './draft-mutation-coordinator';

export type DraftNavigationBlockReason = 'dirty' | 'saving' | 'conflict';

// 会话历史 marker 的纯函数部分已下沉到 platform/browser/session-history,
// 供公开区返回链接等非 authoring 消费者复用;此处保留既有导出名称。
export {
  sessionHistoryMarker as draftHistoryMarker,
  sessionHistoryMarkersEqual as draftHistoryMarkersEqual,
  sessionHistoryTraversalDelta as draftHistoryTraversalDelta,
  withSessionHistoryMarker as withDraftHistoryMarker,
  type SessionHistoryMarker as DraftHistoryMarker,
};

export type WorkshopHistoryTracker = {
  current: SessionHistoryMarker | null;
};

const WORKSHOP_HISTORY_TRACKER_KEY = '__daoyuanWorkshopHistoryTrackerV1' as const;

type TrackedWindow = Window & {
  [WORKSHOP_HISTORY_TRACKER_KEY]?: WorkshopHistoryTracker;
};

function newHistoryMarker(browser: Window): SessionHistoryMarker {
  const randomId = typeof browser.crypto.randomUUID === 'function'
    ? browser.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return { sessionId: randomId, position: 0 };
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
    const marker = newHistoryMarker(browser);
    const state = withSessionHistoryMarker(history.state, marker);
    if (sessionHistoryMarker(state)) {
      originalReplaceState.call(history, state, '', browser.location.href);
      tracker.current = marker;
    }
  }

  history.pushState = (state, unused, url) => {
    const marker = tracker.current
      ? { ...tracker.current, position: tracker.current.position + 1 }
      : newHistoryMarker(browser);
    const nextState = withSessionHistoryMarker(state, marker);
    originalPushState.call(history, nextState, unused, url);
    tracker.current = sessionHistoryMarker(nextState);
  };
  history.replaceState = (state, unused, url) => {
    const marker = tracker.current ?? sessionHistoryMarker(state) ?? newHistoryMarker(browser);
    const nextState = withSessionHistoryMarker(state, marker);
    originalReplaceState.call(history, nextState, unused, url);
    tracker.current = sessionHistoryMarker(nextState);
  };
  browser.addEventListener('popstate', (event) => {
    tracker.current = sessionHistoryMarker(event.state);
  });
  return tracker;
}

export type DraftTraverseNavigationTarget = Readonly<{
  key: string;
  index: number;
}>;

export function draftTraverseNavigationTarget(event: Readonly<{
  navigationType: string;
  cancelable: boolean;
  canIntercept: boolean;
  destination: Readonly<{
    sameDocument: boolean;
    key: string;
    index: number;
  }>;
}>): DraftTraverseNavigationTarget | null {
  if (
    event.navigationType !== 'traverse'
    || !event.cancelable
    || !event.canIntercept
    || !event.destination.sameDocument
    || event.destination.key.length === 0
    || !Number.isSafeInteger(event.destination.index)
    || event.destination.index < 0
  ) return null;
  return {
    key: event.destination.key,
    index: event.destination.index,
  };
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
