import { fileURLToPath } from 'node:url';

import { cloudflare } from '@cloudflare/vite-plugin';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';
import { cdnAdapter } from '@vinext/cloudflare/cache/cdn-adapter';
import { imagesOptimizer } from '@vinext/cloudflare/images/images-optimizer';
import { defineConfig, type Plugin } from 'vite';
import vinext from 'vinext';

import { readRegistryBuildTrustRoot } from './registry-build-trust-root.mjs';
import workshopPackage from './package.json' with { type: 'json' };

resolvePlatformProvider(
  process.env,
  'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
);

// Worker scripts do not receive the client `process.env` shim, so the
// Registry trust material must be inlined by the transform pipeline instead
// of resolved at runtime.
const registryBuildTrustRoot = readRegistryBuildTrustRoot();

function inlineRegistryBuildTrustRoot(): Plugin {
  const replacements = new Map([
    [
      'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY',
      JSON.stringify(registryBuildTrustRoot.publicKeyRegistryJson),
    ],
    [
      'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL',
      JSON.stringify(registryBuildTrustRoot.contentBaseUrl),
    ],
  ]);
  return {
    name: 'inline-registry-build-trust-root',
    transform(code, id) {
      if (!id.includes('/src/')) return;
      let output = code;
      for (const [expression, value] of replacements) {
        if (output.includes(expression)) {
          output = output.replaceAll(expression, value);
        }
      }
      return output === code ? undefined : output;
    },
  };
}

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
    // Exact aliases make the build-time Provider choice invariant across every
    // environment without leaking Worker package conditions into the browser.
    alias: {
      ...cloudflareProviderAliases,
      '@daoyuan/schema/runtime-environment': cloudflareSharedRuntimeEnvironment,
    },
  },
  environments: {
    rsc: {
      resolve: {
        conditions: ['cloudflare', 'workerd', 'module'],
      },
    },
    ssr: {
      resolve: {
        conditions: ['cloudflare', 'workerd', 'module'],
      },
    },
  },
  plugins: [
    inlineRegistryBuildTrustRoot(),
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
