import { fileURLToPath } from 'node:url';

import { cloudflare } from '@cloudflare/vite-plugin';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';
import { cdnAdapter } from '@vinext/cloudflare/cache/cdn-adapter';
import { imagesOptimizer } from '@vinext/cloudflare/images/images-optimizer';
import { defineConfig } from 'vite';
import vinext from 'vinext';

import workshopPackage from './package.json' with { type: 'json' };

resolvePlatformProvider(
  process.env,
  'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
);

const cloudflareProviderAliases = Object.fromEntries(
  Object.entries(workshopPackage.imports).flatMap(([specifier, target]) => {
    if (
      !specifier.startsWith('#workshop/provider/')
      || typeof target !== 'object'
      || target === null
      || !('cloudflare' in target)
      || typeof target.cloudflare !== 'string'
    ) return [];
    return [[
      specifier,
      fileURLToPath(new URL(target.cloudflare, import.meta.url)),
    ]];
  }),
);
const cloudflareSharedRuntimeEnvironment = fileURLToPath(new URL(
  './src/platform/providers/cloudflare/shared-runtime-environment.ts',
  import.meta.url,
));

export default defineConfig({
  resolve: {
    // Vite environments may refine their own condition lists. Exact aliases
    // make the build-time Provider choice invariant across every environment.
    alias: {
      ...cloudflareProviderAliases,
      '@daoyuan/schema/runtime-environment': cloudflareSharedRuntimeEnvironment,
    },
    conditions: ['cloudflare', 'workerd', 'module', 'browser'],
  },
  plugins: [
    vinext({
      cache: {
        cdn: cdnAdapter(),
      },
      images: {
        optimizer: imagesOptimizer(),
      },
    }),
    cloudflare({
      // Fixed per-zone inspector port so simultaneous zone dev servers
      // never race for the same free port fallback.
      inspectorPort: 9232,
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
});
