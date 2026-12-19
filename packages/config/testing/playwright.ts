/// <reference types="node" />

/** Full CI retries a functional failure once. Benchmarks override this with zero. */
export const retries = process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0;

// Avoid recording DOM snapshots on every passing CI run.
export const trace = retries ? 'on-first-retry' : 'retain-on-failure';

/** Static fixture suites share one compiler for the run. */
export const fixtureDefaults = {
  retries,
  globalSetup: '@daoyuan/config/testing/browser-fixture',
  use: { trace },
} as const;
