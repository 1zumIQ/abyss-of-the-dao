import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// Card-manifest, character-pool and opening regeneration is CPU-bound.
export default defineDaoyuanVitestConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}, { heavy: true });
