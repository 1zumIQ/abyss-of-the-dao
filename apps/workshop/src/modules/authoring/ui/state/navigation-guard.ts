import type { DraftCoordinatorSnapshot } from './draft-mutation-coordinator';

export type DraftNavigationBlockReason = 'dirty' | 'saving' | 'conflict';

const DRAFT_HISTORY_STATE_KEY = '__daoyuanWorkshopDraftHistory';

export type DraftHistoryMarker = Readonly<{
  sessionId: string;
  position: number;
}>;

export type WorkshopHistoryTracker = {
  current: DraftHistoryMarker | null;
};

const WORKSHOP_HISTORY_TRACKER_KEY = '__daoyuanWorkshopHistoryTrackerV1' as const;

type TrackedWindow = Window & {
  [WORKSHOP_HISTORY_TRACKER_KEY]?: WorkshopHistoryTracker;
};

export function draftHistoryMarker(state: unknown): DraftHistoryMarker | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const value = (state as Record<string, unknown>)[DRAFT_HISTORY_STATE_KEY];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Partial<DraftHistoryMarker>;
  if (
    typeof candidate.sessionId !== 'string'
    || candidate.sessionId.length === 0
    || !Number.isSafeInteger(candidate.position)
    || (candidate.position as number) < 0
  ) return null;
  return {
    sessionId: candidate.sessionId,
    position: candidate.position as number,
  };
}

export function withDraftHistoryMarker(
  state: unknown,
  marker: DraftHistoryMarker,
): unknown {
  // History accepts arbitrary structured-cloneable values. Only augment object
  // states (including Next's __NA/router tree) so instrumentation never changes
  // the native meaning of null, primitive, or array state.
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  return {
    ...(state as Record<string, unknown>),
    [DRAFT_HISTORY_STATE_KEY]: marker,
  };
}

export function draftHistoryMarkersEqual(
  left: DraftHistoryMarker | null,
  right: DraftHistoryMarker | null,
): boolean {
  return left !== null
    && right !== null
    && left.sessionId === right.sessionId
    && left.position === right.position;
}

export function draftHistoryTraversalDelta(
  origin: DraftHistoryMarker | null,
  destination: DraftHistoryMarker | null,
): number | null {
  if (!origin || !destination || origin.sessionId !== destination.sessionId) return null;
  return destination.position - origin.position;
}

function newHistoryMarker(browser: Window): DraftHistoryMarker {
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
    current: draftHistoryMarker(history.state),
  };
  trackedWindow[WORKSHOP_HISTORY_TRACKER_KEY] = tracker;

  if (!tracker.current) {
    const marker = newHistoryMarker(browser);
    const state = withDraftHistoryMarker(history.state, marker);
    if (draftHistoryMarker(state)) {
      originalReplaceState.call(history, state, '', browser.location.href);
      tracker.current = marker;
    }
  }

  history.pushState = (state, unused, url) => {
    const marker = tracker.current
      ? { ...tracker.current, position: tracker.current.position + 1 }
      : newHistoryMarker(browser);
    const nextState = withDraftHistoryMarker(state, marker);
    originalPushState.call(history, nextState, unused, url);
    tracker.current = draftHistoryMarker(nextState);
  };
  history.replaceState = (state, unused, url) => {
    const marker = tracker.current ?? draftHistoryMarker(state) ?? newHistoryMarker(browser);
    const nextState = withDraftHistoryMarker(state, marker);
    originalReplaceState.call(history, nextState, unused, url);
    tracker.current = draftHistoryMarker(nextState);
  };
  browser.addEventListener('popstate', (event) => {
    tracker.current = draftHistoryMarker(event.state);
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

export function draftNavigationFlushSectionIds(
  snapshot: DraftCoordinatorSnapshot,
): readonly string[] {
  return Object.entries(snapshot.sections)
    .filter(([, section]) => (
      section.generation !== section.savedGeneration
      || section.state === 'saving'
      || section.state === 'reconciling'
    ))
    .map(([sectionId]) => sectionId);
}

export function navigationConfirmCopy(reason: DraftNavigationBlockReason): string {
  if (reason === 'conflict') {
    return '草稿存在版本冲突，本页输入尚未写入服务器。离开将放弃这些本地输入，确定继续吗？';
  }
  if (reason === 'saving') {
    return '草稿仍在保存或核对服务器结果。现在离开可能放弃尚未确认的输入，确定继续吗？';
  }
  return '草稿还有未保存的本地输入。离开将放弃这些输入，确定继续吗？';
}
