import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Release lifecycle models, PGlite repositories and the workerd artifact
// build are CPU-bound, so the pool shares the worker budget.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Workshop code reports to the reporter every Workshop entry installs; tests capture it.
    setupFiles: ['@daoyuan/workshop-observability/testing/vitest-setup'],
  },
}, {
  heavy: true,
  probes: ['src/server/artifact-builder-heap.test.ts', 'src/server/artifact-runtime.workerd.test.ts'],
});
