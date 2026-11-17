import type { WorkspaceKnipConfig } from '../tooling/verification/code-health/knip.config.ts';

export default {
  entry: [
    'fixtures/*-client.tsx',
    'fixtures/mobile-controls/{app.tsx,preview.ts}',
    'fixtures/modal-layout-ssr.tsx',
    'fixtures/cookie-auth-browser.ts',
    'fixtures/dpop-auth-repositories.ts',
  ],
} satisfies WorkspaceKnipConfig;
