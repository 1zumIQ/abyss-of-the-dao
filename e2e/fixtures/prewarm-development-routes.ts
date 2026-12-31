import { performance } from 'node:perf_hooks';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { chromium, devices, type Browser } from '@playwright/test';
import * as Effect from 'effect/Effect';

import { wikiOrigin } from './wiki-origin';
import { selectedWikiSuite, wikiSuites, type DevelopmentZone } from './wiki-suites';

const character = encodeURIComponent('林若悠');
const noMatch = 'q=zz-no-matching-entry-zz';
const termEmbedPath = `/workshop/embed/packages/${encodeURIComponent(`mod:pub_v1_${'a'.repeat(32)}.term_overlay`)}`
  + '/releases/1.2.3/entries/entry_01890d57-02d8-7cc1-98a1-123456789abc';

const suite = selectedWikiSuite(process.env.DAOYUAN_E2E_SUITE);

function wikiRoutes(): string[] {
  const gallery = `/v53?q=${character}`;
  const pages = [
    '/v52', gallery, '/v54',
    `/v55?${noMatch}`,
    `/v55/lore?${noMatch}`,
    `/v55/fortunes?${noMatch}`,
    '/changelog',
  ];
  const routing = [
    `/embed/v52/characters/${character}`,
    `/v51?q=${character}`,
    `/v51/characters/${character}`,
    '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    `/embed/v53/characters/${encodeURIComponent('白小纯')}`,
  ];
  if (suite === wikiSuites.pages) return pages;
  if (suite === wikiSuites.routing) return [...routing, gallery, `/v49?q=${character}`, '/changelog'];
  if (suite === wikiSuites.layout) return [gallery, '/embed/v53/lore/势力/77-大周仙朝'];
  return [...pages, ...routing];
}

/**
 * The routes specs open first, by zone. A development server compiles a route,
 * and each version's search index, on its first request; these are the ones
 * whose first compile otherwise lands inside some test's own budget.
 */
const routes: Readonly<Partial<Record<DevelopmentZone, readonly string[]>>> = {
  wiki: wikiRoutes(),
  workshop: [
    '/workshop',
    '/workshop/configurations?tavernSurface=1',
    `/workshop/embed/access-gate/unauthenticated?${new URLSearchParams({ returnTo: termEmbedPath })}`,
  ],
  scripts: ['/scripts/fixture.html?no-auto=1'],
};

const isolated = process.env.DAOYUAN_E2E_LOCAL_WORKSHOP === 'true';
const warmupBudget = 180_000;

const warmZone = Effect.fn('wiki.warmZone')(function* (browser: Browser, paths: readonly string[]) {
  const context = yield* Effect.acquireRelease(
    portStep(() => browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } })),
    (owned) => Effect.promise(() => owned.close()),
  );
  const page = yield* portStep(() => context.newPage());
  let loaded = 0;
  for (const route of paths) {
    const opened = yield* portStep(() => page.goto(`${wikiOrigin}${route}`, { timeout: warmupBudget })).pipe(
      Effect.as(true),
      // The spec opening this route reports failures with its own evidence.
      Effect.catch((error) => Effect.sync(() => {
        console.warn(`[playwright] could not prewarm ${route}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
        return false;
      })),
    );
    if (!opened) continue;
    loaded++;
    // The isolated rankings fixture keeps polling after load. Elsewhere,
    // allow client modules to settle, even if a page never goes idle.
    if (!isolated) yield* portStep(() => page.waitForLoadState('networkidle', { timeout: 60_000 })).pipe(
      Effect.orElseSucceed(() => undefined),
    );
  }
  return loaded;
});

const warmRoutes = Effect.fn('wiki.warmRoutes')(function* (selected: readonly (readonly string[])[]) {
  const browser = yield* Effect.acquireRelease(
    portStep(() => chromium.launch()),
    (owned) => Effect.promise(() => owned.close()),
  );
  const counts = yield* Effect.forEach(selected, (paths) => Effect.scoped(warmZone(browser, paths)), { concurrency: 3 });
  return counts.reduce((sum, count) => sum + count, 0);
});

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
  const zones = suite?.zones;
  const selected = Object.entries(routes)
    .filter(([zone]) => !zones || (zones as readonly string[]).includes(zone))
    .map(([, zoneRoutes]) => zoneRoutes);
  // A stalled server used to spend up to three minutes per route. In CI
  // close the contexts and browser once the shared warmup budget expires.
  const warmup = Effect.scoped(warmRoutes(selected));
  const count = await runPromise(isolated ? warmup.pipe(Effect.timeoutOrElse({
    duration: warmupBudget,
    orElse: () => Effect.succeed(undefined),
  })) : warmup);
  if (count === undefined) {
    console.warn('[playwright] development route warmup timed out, continuing with the browser tests');
    return;
  }
  console.log(`[playwright] compiled ${count} development routes before the workers started (${((performance.now() - started) / 1000).toFixed(1)} s)`);
}
