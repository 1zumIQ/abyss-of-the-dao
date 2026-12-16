/// <reference types="node" />

/** Full CI retries a functional failure once. Benchmarks override this with zero. */
export const retries = process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0;

/** Static fixture suites share one compiler for the run. */
export const fixtureDefaults = {
  retries,
  globalSetup: '@daoyuan/config/testing/browser-fixture',
  // Avoid recording DOM snapshots on every passing CI run.
  use: { trace: retries ? 'on-first-retry' : 'retain-on-failure' },
} as const;
