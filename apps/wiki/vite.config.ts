import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

import { cloudflare } from '@cloudflare/vite-plugin';
import { developmentInspectorPort } from '@daoyuan/config/development-ports';
import { vinextBrowserSentryRelease } from '@daoyuan/cli/sentry';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';
import { defineConfig } from 'vite';
import vinext from 'vinext';

import { cloudflareProviderAliases } from './tooling/build/platform/cloudflare-provider-aliases';
import { wikiResponseStoreAdapter } from './tooling/build/response-store-adapter';
import { workshopDevelopmentProxy } from './tooling/build/platform/workshop-development-proxy';
import { notificationDevelopmentProxy, notificationDevelopmentSockets } from './tooling/build/platform/notification-development-proxy';
import { wikiCloudflareBuildBoundaries } from './tooling/build/performance/cloudflare-build-boundaries';
import { catalogServerChunkName } from './tooling/build/catalog/server-data-chunks';

const serverBuild = {
  sourcemap: true,
  rolldownOptions: {
    output: {
      codeSplitting: { groups: [{ name: catalogServerChunkName }] },
    },
  },
};

// The browser suite serves catalog images from its own origin; a process value
// replaces the file's asset origin and nothing else.
const processAssetOrigin = process.env.DAOYUAN_ASSET_ORIGIN;
const localCloudflareVariables = process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV === 'true'
  ? {
    ...Object.fromEntries(Object.entries(parseEnv(
      readFileSync(new URL('./.env.cloudflare.preview', import.meta.url), 'utf8'),
    )).filter((entry): entry is [string, string] => (
      entry[0] !== 'CLOUDFLARE_ACCOUNT_ID' && entry[1] !== undefined
    ))),
    ...(processAssetOrigin ? { DAOYUAN_ASSET_ORIGIN: processAssetOrigin } : {}),
  }
  : undefined;

if (resolvePlatformProvider(process.env, 'DAOYUAN_WIKI_PLATFORM_PROVIDER') !== 'cloudflare') {
  throw new Error('Wiki Cloudflare provider selection is required');
}

export default defineConfig({
  // Release builds emit hidden browser maps for the Sentry upload only.
  build: { sourcemap: process.env.DAOYUAN_SENTRY_SOURCE_MAPS === 'true' ? 'hidden' : false },
  server: {
    strictPort: true,
    proxy: { ...notificationDevelopmentProxy(process.env), ...workshopDevelopmentProxy(process.env) },
  },
  environments: {
    // Browser code resolves browser builds: a `workerd` export (such as the
    // @sentry/nextjs edge SDK) belongs to the Worker environments only.
    client: {
      resolve: { conditions: ['cloudflare', 'module', 'browser'] },
    },
    // The server-side dep optimizer externalizes these packages' transitive
    // deps into bare imports that pnpm's layout cannot resolve from the chunk
    // location. Server environments load them from source instead; the client
    // keeps the default pre-bundling (its CJS interop is required).
    rsc: {
      build: serverBuild,
      optimizeDeps: { exclude: ['@base-ui/react', 'vaul'] },
      resolve: { conditions: ['cloudflare', 'workerd', 'module', 'browser'] },
    },
    ssr: {
      build: serverBuild,
      optimizeDeps: { exclude: ['@base-ui/react', 'vaul'] },
      resolve: { conditions: ['cloudflare', 'workerd', 'module', 'browser'] },
    },
  },
  resolve: {
    alias: {
      ...cloudflareProviderAliases,
      ...(process.env.DAOYUAN_WIKI_FIXTURE_MANIFEST ? {
        '@/features/modal/assets/generated/manifest': fileURLToPath(new URL(process.env.DAOYUAN_WIKI_FIXTURE_MANIFEST, import.meta.url)),
      } : {}),
    },
  },
  plugins: [
    notificationDevelopmentSockets(process.env),
    vinextBrowserSentryRelease(),
    wikiCloudflareBuildBoundaries(),
    vinext({
      react: { compiler: true },
      cache: wikiResponseStoreAdapter,
    }),
    cloudflare({
      ...(localCloudflareVariables
        ? { config: { vars: localCloudflareVariables } }
        : {}),
      // Fixed per-zone inspector port so simultaneous zone dev servers
      // never race for the same free port fallback.
      inspectorPort: developmentInspectorPort('wiki', process.env),
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
});
