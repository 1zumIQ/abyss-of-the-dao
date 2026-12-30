import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { DevelopmentZone } from '@daoyuan/config/development-ports';

export type { DevelopmentZone };

/**
 * The Wiki browser specs under `e2e/`, grouped by the servers they need.
 *
 * Each suite is its own Turbo task (`test:wiki-<suite>` in `e2e/turbo.json`)
 * with only its specs, fixtures and the sources of the zones it starts in its
 * cache key. A change to Workshop or Scripts server code then replays the
 * fixture and Wiki page suites, and a spec edit reruns only its own suite.
 * Every spec belongs to exactly one suite; the repository tests reject an
 * unclassified spec.
 */
type WikiSuite = Readonly<{
  /** Zones the launcher starts. Workshop is the signed local Worker in CI. */
  zones: readonly DevelopmentZone[];
  /** Spec files, relative to `e2e/`. */
  specs: readonly string[];
}>;

export const wikiSuites = {
  // Static pages and fixture servers the specs start themselves. No zone,
  // route warmup or Workshop build.
  fixtures: {
    zones: [],
    specs: [
      'changelog-virtualization.spec.ts',
      'fortune-category-contrast.spec.ts',
      'mobile-controls.spec.ts',
      'mobile-filters.spec.ts',
      'modal-portrait-index-rail.spec.ts',
      'wiki-detail-long-values.spec.ts',
      'wiki-modal-overlays.spec.ts',
    ],
  },
  // Independent Wiki servers keep Gallery navigation, layout comparisons
  // and page interactions from competing for one development server.
  pages: {
    zones: ['wiki'],
    specs: [
      'applause-quota.spec.ts',
      'auth/embed-cookie-probe.spec.ts',
      'auth/wiki-runtime.spec.ts',
      'gallery-query-state.spec.ts',
      'modal-paint-stability.spec.ts',
      'shared-markdown-list-markers.spec.ts',
      'wiki-gallery-reorder.spec.ts',
      'wiki-prefetch-budget.spec.ts',
      'wiki-region-navigation.spec.ts',
      'wiki-scroll-navigation.spec.ts',
      'wiki-sidebar-reflow.spec.ts',
      'world-map-login.spec.ts',
    ],
  },
  routing: {
    zones: ['wiki'],
    specs: [
      'gallery-modal-routing.spec.ts',
      'modal-background-identity.spec.ts',
      'modal-body-continuity.spec.ts',
      'modal-opening-layout.spec.ts',
    ],
  },
  layout: {
    zones: ['wiki'],
    specs: [
      'modal-layout-parity.spec.ts',
      'modal-portrait-switch.spec.ts',
    ],
  },
  // Pages that cross from the Wiki into Scripts or Workshop: locale and
  // embed routing through the Wiki proxy, Tavern hosts and Workshop sign-in.
  'cross-zone': {
    zones: ['wiki', 'scripts', 'workshop'],
    specs: [
      'cross-zone/applause-external-auth.spec.ts',
      'cross-zone/applause-nested-surface.spec.ts',
      'cross-zone/tavern-term-widget.spec.ts',
      'cross-zone/workshop-tavern.spec.ts',
      'locale-routing.spec.ts',
      'workshop-prefetch-budget.spec.ts',
    ],
  },
} as const satisfies Record<string, WikiSuite>;

type WikiSuiteName = keyof typeof wikiSuites;

/** The suite `DAOYUAN_E2E_SUITE` names, or none for every spec and zone. */
export function selectedWikiSuite(name: string | undefined): WikiSuite | undefined {
  if (name === undefined || name === '') return undefined;
  if (!Object.hasOwn(wikiSuites, name)) {
    throw new Error(`Unknown DAOYUAN_E2E_SUITE ${name}; expected one of ${Object.keys(wikiSuites).join(', ')}.`);
  }
  return wikiSuites[name as WikiSuiteName];
}

/** Playwright's default `testMatch`, which the Wiki configuration keeps without a suite. */
const testFile = /\.(?:spec|test)\.[cm]?[jt]sx?$/u;

/**
 * Test files Playwright would find under `testDirectory` that no suite lists,
 * relative to it. Like Playwright, skips installed dependencies and does not
 * follow linked directories.
 */
export function unclassifiedSpecs(testDirectory: string): string[] {
  const classified = new Set<string>(Object.values(wikiSuites).flatMap((suite): readonly string[] => suite.specs));
  const unclassified: string[] = [];
  const visit = (directory: string, prefix: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = `${prefix}${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') visit(join(directory, entry.name), `${file}/`);
      } else if (entry.isFile() && testFile.test(entry.name) && !classified.has(file)) {
        unclassified.push(file);
      }
    }
  };
  visit(testDirectory, '');
  return unclassified.sort();
}
