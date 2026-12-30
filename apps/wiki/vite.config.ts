import { fileURLToPath } from 'node:url';

import { cloudflare } from '@cloudflare/vite-plugin';
import { developmentInspectorPort, developmentPortOffset } from '@daoyuan/config/development-ports';
import { readLocalEnvironmentFile } from '@daoyuan/config/local-environment';
import { setPreviewRouteHost } from '@daoyuan/workers-builds/wrangler-source';
import { SENTRY_SOURCE_MAPS_ENV, vinextBrowserSentryRelease } from '@daoyuan/cli/sentry';
import { assertCloudflarePlatform } from '@daoyuan/schema/platform-provider';
import { defineConfig } from 'vite';
import vinext from 'vinext';

import { cloudflareProviderAliases } from './tooling/build/platform/cloudflare-provider-aliases';
import { wikiResponseStoreAdapter } from './tooling/build/response-store-adapter';
import { workshopDevelopmentProxy } from './tooling/build/platform/workshop-development-proxy';
import { notificationDevelopmentProxy, notificationDevelopmentSockets } from './tooling/build/platform/notification-development-proxy';
import { wikiCloudflareBuildBoundaries } from './tooling/build/performance/cloudflare-build-boundaries';
import { plainMapShaders } from './tooling/build/performance/map-shaders';

const serverBuild = { sourcemap: true };

const developmentServer = process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV === 'true';
const localEnvironment = (file: string) => fileURLToPath(new URL(file, import.meta.url));
// `node --env-file-if-exists=.env.local` has loaded the file when there is
// one. A cloud session without it reads its environment variables through the
// checked-in template; cloud setup writes the same values to the file.
const local = developmentServer
  ? readLocalEnvironmentFile(localEnvironment('./.env.local'), localEnvironment('./.env.example'))
  : {};
if (developmentServer) {
  for (const [name, value] of Object.entries(local)) process.env[name] ??= value;
  // A cloud environment names the Preview deployment's origins. Sign-in and
  // links belong to this listener: the local file's, unless the launcher
  // shifted every port and set them itself.
  if (developmentPortOffset(process.env) === 0) {
    for (const name of ['DAOYUAN_AUTH_ORIGIN', 'NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_CANONICAL_ORIGIN']) {
      if (local[name]) process.env[name] = local[name];
    }
  }
  // Wiki's local Worker holds no Cloudflare account credentials; Workshop's
  // development runtime alone receives them, and only in its own process.
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_API_TOKEN;
}

// The browser suite serves catalog images from its own origin; a process value
// replaces the file's asset origin and nothing else.
const processAssetOrigin = process.env.DAOYUAN_ASSET_ORIGIN;
const localCloudflareVariables = developmentServer
  ? {
    ...Object.fromEntries(Object.entries(readLocalEnvironmentFile(
      localEnvironment('./.env.cloudflare.preview'),
      localEnvironment('./.env.cloudflare.example'),
      { local },
    )).filter(([name]) => name !== 'CLOUDFLARE_ACCOUNT_ID')),
    ...(processAssetOrigin ? { DAOYUAN_ASSET_ORIGIN: processAssetOrigin } : {}),
  }
  : undefined;

assertCloudflarePlatform(process.env, 'DAOYUAN_WIKI_PLATFORM_PROVIDER');

export default defineConfig({
  // Release builds emit hidden browser maps for the Sentry upload only.
  build: { sourcemap: process.env[SENTRY_SOURCE_MAPS_ENV] === 'true' ? 'hidden' : false },
  server: {
    strictPort: true,
    proxy: { ...notificationDevelopmentProxy(process.env), ...workshopDevelopmentProxy(process.env) },
  },
  environments: {
    // Browser code resolves browser builds: a `workerd` export belongs to
    // the Worker environments only.
    client: {
      resolve: { conditions: ['cloudflare', 'module', 'browser'] },
      // Only the lazy map and its picture decoder load these. Found on the first click, they would reload the gallery.
      optimizeDeps: { include: ['effect/Semaphore', 'zod/mini'] },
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
    alias: cloudflareProviderAliases,
  },
  // The world map draws on a thread of its own, which loads the graphics API it needs by itself. Its pictures get the names that vinext
  // gives those of the pages, so that the two builds write each file once.
  worker: { format: 'es', plugins: () => [plainMapShaders()], rolldownOptions: { output: { assetFileNames: '_next/static/media/[name].[hash][extname]' } } },
  plugins: [
    notificationDevelopmentSockets(process.env),
    vinextBrowserSentryRelease(),
    wikiCloudflareBuildBoundaries(),
    plainMapShaders(),
    vinext({
      react: { compiler: true },
      cache: wikiResponseStoreAdapter,
    }),
    cloudflare({
      config(config) {
        if (localCloudflareVariables) return { vars: localCloudflareVariables };
        // Only a Preview deployment build names its host. vinext loads a local
        // build's `.env.local`, whose site URL is this machine's listener and
        // whose environment is development.
        if (
          process.env.CLOUDFLARE_ENV !== 'preview'
          || process.env.DAOYUAN_ENVIRONMENT !== 'preview'
          || !process.env.NEXT_PUBLIC_SITE_URL
        ) return;
        const host = setPreviewRouteHost(config.routes, process.env.NEXT_PUBLIC_SITE_URL);
        return {
          vars: { ...config.vars, DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: `https://workshop-objects.${host}` },
        };
      },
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
