/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest';

import { sessionHistoryMarker } from './session-history';
import { installWorkshopHistoryTracker } from './session-history-tracker';

describe('installWorkshopHistoryTracker', () => {
  it('marks the Workshop predecessor before draft pushes and installs only once', () => {
    const nextTree = { tree: ['workshop'] };
    window.history.replaceState({
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: nextTree,
    }, '', '/workshop');

    const tracker = installWorkshopHistoryTracker(window);
    const installedPushState = window.history.pushState;
    const dashboardMarker = sessionHistoryMarker(window.history.state);

    expect(dashboardMarker).toEqual(tracker.current);
    expect(window.history.state).toMatchObject({
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: nextTree,
    });

    window.history.pushState({
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['workshop', 'draft'] },
    }, '', '/workshop/drafts/draft-1/basic');
    const draftMarker = sessionHistoryMarker(window.history.state);

    expect(draftMarker).toEqual({
      sessionId: dashboardMarker?.sessionId,
      position: (dashboardMarker?.position ?? -1) + 1,
    });
    expect(installWorkshopHistoryTracker(window)).toBe(tracker);
    expect(window.history.pushState).toBe(installedPushState);
  });

  it('keeps the session position through shallow URL updates with absent state', () => {
    installWorkshopHistoryTracker(window);
    window.history.pushState({ __NA: true }, '', '/workshop');
    const directoryMarker = sessionHistoryMarker(window.history.state);

    // Shallow query updates (nuqs) replace the entry with a null state.
    window.history.replaceState(null, '', '/workshop?sort=latest');

    expect(window.location.search).toBe('?sort=latest');
    expect(sessionHistoryMarker(window.history.state)).toEqual(directoryMarker);

    window.history.pushState({ __NA: true }, '', '/workshop/packages/mod-a');

    expect(sessionHistoryMarker(window.history.state)).toEqual({
      sessionId: directoryMarker?.sessionId,
      position: (directoryMarker?.position ?? -1) + 1,
    });
  });
});
