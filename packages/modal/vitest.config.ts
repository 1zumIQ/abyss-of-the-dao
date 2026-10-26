import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

const browserTests = [
  'src/**/*.test.tsx',
  'src/embed/protocol/host-theme.test.ts',
];

export default defineDaoyuanVitestConfig({
  plugins: [react()],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: browserTests,
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          environment: 'jsdom',
          include: browserTests,
        },
      },
    ],
  },
});
