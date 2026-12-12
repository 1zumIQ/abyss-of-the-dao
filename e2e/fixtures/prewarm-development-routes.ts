import { performance } from 'node:perf_hooks';

import { chromium, devices } from '@playwright/test';

import { selectedWikiSuite, type DevelopmentZone } from './wiki-suites';

const origin = 'http://127.0.0.1:3000';
const character = encodeURIComponent('林若悠');
const noMatch = 'q=zz-no-matching-entry-zz';
const termEmbedPath = `/workshop/embed/packages/${encodeURIComponent(`mod:pub_v1_${'a'.repeat(32)}.term_overlay`)}`
  + '/releases/1.2.3/entries/entry_01890d57-02d8-7cc1-98a1-123456789abc';

/**
 * The routes specs open first, by zone. A development server compiles a route,
 * and each version's search index, on its first request; these are the ones
 * whose first compile otherwise lands inside some test's own budget.
 */
const routes: Readonly<Partial<Record<DevelopmentZone, readonly string[]>>> = {
  wiki: [
    '/v52',
    `/embed/v52/characters/${character}`,
    `/v51?q=${character}`,
    `/v51/characters/${character}`,
    '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    `/v53?q=${character}`,
    `/embed/v53/characters/${encodeURIComponent('白小纯')}`,
    '/v54',
    `/v55?${noMatch}`,
    `/v55/lore?${noMatch}`,
    `/v55/fortunes?${noMatch}`,
    '/changelog',
  ],
  workshop: [
    '/workshop',
    '/workshop/configurations?tavernSurface=1',
    `/workshop/embed/access-gate/unauthenticated?${new URLSearchParams({ returnTo: termEmbedPath })}`,
  ],
  scripts: ['/scripts/fixture.html?no-auto=1'],
};

/**
 * Playwright global setup for the development servers. They report ready
 * before they compile what the specs open, so this loads each route once in
 * the suite's own browser profile after the servers are ready and before any
 * worker starts.
 *
 * Only anonymous page loads: they write no application state, and no spec here
 * asserts a cold development cache. The cache budgets run only against a
 * production artifact, where Playwright starts no server and so no prewarm.
 */
export default async function prewarmDevelopmentRoutes(): Promise<void> {
  const started = performance.now();
  // A Wiki suite warms only the zones it starts.
  const zones = selectedWikiSuite(process.env.DAOYUAN_E2E_SUITE)?.zones;
  const selected = Object.entries(routes)
    .filter(([zone]) => !zones || (zones as readonly string[]).includes(zone))
    .map(([, zoneRoutes]) => zoneRoutes);
  const browser = await chromium.launch();
  try {
    await Promise.all(selected.map(async (zoneRoutes) => {
      const context = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      try {
        for (const route of zoneRoutes) {
          try {
            await page.goto(`${origin}${route}`, { timeout: 180_000 });
          } catch (error) {
            // The spec that opens this route reports the failure with its own evidence.
            console.warn(`[playwright] could not prewarm ${route}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
            continue;
          }
          // In the isolated CI fixture weekly rankings have no backing store.
          // Polling continues after load, so waiting for idle stalls every route.
          if (process.env.DAOYUAN_E2E_LOCAL_WORKSHOP === 'true') continue;
          // Client modules load after the document, and a dependency the server
          // optimizes on first sight reloads the page once more. A page that
          // keeps polling never goes idle; its modules have loaded by then.
          await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined);
        }
      } finally {
        await context.close();
      }
    }));
  } finally {
    await browser.close();
  }
  const count = selected.reduce((total, zoneRoutes) => total + zoneRoutes.length, 0);
  console.log(`[playwright] compiled ${count} development routes before the workers started (${((performance.now() - started) / 1000).toFixed(1)} s)`);
}
