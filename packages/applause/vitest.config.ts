import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Components, the client store and Widget elements need a DOM; domain,
// protocol, server and tooling tests use Node's native APIs.
const browserTests = [
  'src/**/*.test.tsx',
  'src/client/client-store.test.ts',
  'src/widget/**/*.test.ts',
];

export default defineDaoyuanVitestConfig({
  plugins: [react()],
  test: {
    projects: [
      {
        test: {
          name: 'node',
          pool: 'threads',
          environment: 'node',
          include: ['src/**/*.test.ts', 'tooling/**/*.test.ts'],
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
    setupFiles: ['./vitest-setup.ts'],
  },
}, { heavy: true });
