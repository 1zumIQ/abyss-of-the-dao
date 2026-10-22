import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Card-manifest and dataset regeneration is CPU-bound.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
}, { heavy: true });
