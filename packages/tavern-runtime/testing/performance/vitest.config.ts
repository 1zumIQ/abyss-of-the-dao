import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Run by `pnpm benchmark:tavern-save`, never by `test:unit`: one case, one
// forked process with an exposed collector so phase memory is comparable.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'jsdom',
    include: ['testing/performance/save-cycle.benchmark.ts'],
    pool: 'forks',
    maxWorkers: 1,
    testTimeout: 600_000,
    execArgv: ['--expose-gc'],
  },
});
