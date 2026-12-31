import react from '@vitejs/plugin-react';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

// The draft change model runs on Node; PGlite authoring repositories are
// CPU-bound, so the pool shares the worker budget; component suites opt into
// jsdom per file.
export default defineDaoyuanVitestConfig({
  plugins: [react()],
  ssr: { noExternal: ['next-intl', 'nuqs'] },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./vitest.setup.ts'],
  },
}, {
  heavy: true,
  // By layer: the draft model, the authoring server and the authoring UI.
  // After a change here, run `pnpm check:ci groups`.
  groups: {
    root: new URL('./', import.meta.url),
    suites: {
      domain: ['src/authoring/domain/**', 'src/domain/**'],
      // It loads a module by a computed path, so it stays in `unit`.
      server: ['src/authoring/server/**', 'src/drafts/**', '!src/authoring/server/package-mutations.test.ts'],
      // The guide suite reads the document Workshop serves, so it stays in `unit`.
      ui: ['src/authoring/ui/**', 'src/ui/**', '!src/authoring/ui/webmcp/authoring-guide.test.ts'],
    },
  },
});
