import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Route state reads browser history and needs a DOM; domain and protocol
// tests use Node's native APIs without loading the shared DOM setup.
const browserTests = [
  'src/character/routes/portrait-route-state.test.ts',
];

export default defineDaoyuanVitestConfig({
  test: {
    pool: 'vmThreads',
    // Bound retained VM modules per worker instead of using a fraction of
    // the entire machine's memory while other workspace pools are running.
    vmMemoryLimit: '256MiB',
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: browserTests,
        },
      },
      {
        test: {
          name: 'browser',
          environment: 'jsdom',
          include: browserTests,
        },
      },
    ],
  },
}, { heavy: true });
