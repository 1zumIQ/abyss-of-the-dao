import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Components, history and custom elements need a DOM; domain and protocol
// tests use Node's native APIs without loading the shared DOM setup.
const browserTests = [
  'src/**/*.test.tsx',
  'src/character/routes/portrait-route-state.test.ts',
  'src/terms/popover/term-popover-element.test.ts',
  'src/terms/popover/term-popover-host.test.ts',
  'src/embed/protocol/host-theme.test.ts',
];

export default defineDaoyuanVitestConfig({
  plugins: [react()],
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
