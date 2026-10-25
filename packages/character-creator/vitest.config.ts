import vue from '@vitejs/plugin-vue';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

export default defineDaoyuanVitestConfig({
  plugins: [vue()],
  test: {
    pool: 'threads',
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
}, {
  allowUnexpectedConsole: 'Character creator failure tests still log their failures without capturing them.',
});
