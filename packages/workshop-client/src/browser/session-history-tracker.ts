import { createEmbedRandomId } from '@daoyuan/embed/host/random-id';

import {
  sessionHistoryMarker,
  withSessionHistoryMarker,
  type SessionHistoryMarker,
} from './session-history';

export type WorkshopHistoryTracker = {
  current: SessionHistoryMarker | null;
};

const WORKSHOP_HISTORY_TRACKER_KEY = '__daoyuanWorkshopHistoryTrackerV1' as const;

type TrackedWindow = Window & {
  [WORKSHOP_HISTORY_TRACKER_KEY]?: WorkshopHistoryTracker;
};

// `crypto.randomUUID` needs a secure context, which Workshop lacks in an HTTPS
// frame beneath an HTTP Tavern host; the marker only needs uniqueness.
function newHistoryMarker(browser: Window): SessionHistoryMarker {
  return { sessionId: createEmbedRandomId(browser, 16), position: 0 };
}

/**
 * Installs one page-lifetime tracker that marks every Workshop history entry
 * with its session position. Consumers (the draft navigation guard) read the
 * markers; they never wrap History themselves.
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
    originalPushState.call(history, withSessionHistoryMarker(state, marker), unused, url);
    // A primitive caller state cannot carry the marker; the session position
    // still advanced, so later entries keep counting from it.
    tracker.current = marker;
  };
  history.replaceState = (state, unused, url) => {
    const marker = tracker.current ?? sessionHistoryMarker(state) ?? newHistoryMarker(browser);
    originalReplaceState.call(history, withSessionHistoryMarker(state, marker), unused, url);
    // Replacing keeps the entry's position, including shallow URL updates.
    tracker.current = marker;
  };
  browser.addEventListener('popstate', (event) => {
    tracker.current = sessionHistoryMarker(event.state);
  });
  return tracker;
}
