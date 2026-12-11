/**
 * Starts a test at `url` the way a navigation does. nuqs keeps a flushed URL
 * update queued until its router adapter shows the new URL, which a mocked
 * `next/navigation` never does, so the previous test's query state would win
 * over this test's URL. A `pushState` that nuqs did not make counts as a
 * navigation, and nuqs empties that queue in the microtask after it.
 */
export async function startQueryStateNavigation(url: string): Promise<void> {
  window.history.pushState({}, '', url);
  await Promise.resolve();
}
