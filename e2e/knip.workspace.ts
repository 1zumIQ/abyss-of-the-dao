import type { WorkspaceKnipConfig } from '../tooling/verification/code-health/knip.config.ts';

export default {
  entry: [
    'fixtures/*-client.tsx',
    'fixtures/mobile-controls/{app.tsx,preview.ts}',
    'fixtures/modal-layout-ssr.tsx',
    'fixtures/cookie-auth-browser.ts',
    'fixtures/dpop-auth-repositories.ts',
    // The root config's global setup, which it omits when Knip loads it with a platform provider.
    'fixtures/prewarm-development-routes.ts',
  ],
} satisfies WorkspaceKnipConfig;
