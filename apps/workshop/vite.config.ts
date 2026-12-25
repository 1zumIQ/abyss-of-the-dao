import { fileURLToPath } from 'node:url';

import { cloudflare } from '@cloudflare/vite-plugin';
import { developmentInspectorPort } from '@daoyuan/config/development-ports';
import { setPreviewRouteHost } from '@daoyuan/workers-builds/wrangler-source';
import { SENTRY_SOURCE_MAPS_ENV, vinextBrowserSentryRelease } from '@daoyuan/cli/sentry';
import { assertCloudflarePlatform } from '@daoyuan/schema/platform-provider';
import { imagesOptimizer } from '@vinext/cloudflare/images/images-optimizer';
import { defineConfig, type Alias, type Plugin } from 'vite';
import vinext from 'vinext';

import { workshopResponseStoreAdapter } from './tooling/build/response-store-adapter';
import { stageScriptReviewImageContext } from './tooling/deployment/script-review-image';
import { resolveCloudflareFlagshipAppId } from './tooling/environment/cloudflare-environment';
import { WORKSHOP_DEVELOPMENT_CONFIG_PATH_VARIABLE } from './tooling/environment/cloudflare-development-runtime';
import { cloudWorkerProxy } from './tooling/environment/cloud-worker-proxy';

import { readRegistryBuildTrustRoot } from './registry-build-trust-root.mjs';
import workshopPackage from './package.json' with { type: 'json' };
import { findStaticClosureModule, isBundledPackage } from '@daoyuan/build-analysis/static-chunk-closure';
import { workshopCloudflareClientBoundaries } from './tooling/build/cloudflare-build-boundaries';
import {
  WORKSHOP_DEVELOPMENT_ASSET_BASE,
  workshopDevelopmentBase,
} from './tooling/environment/cloudflare-development-base';

assertCloudflarePlatform(
  process.env,
  'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
);

// Worker scripts do not receive the client `process.env` shim, so the
// Registry trust material must be inlined by the transform pipeline instead
// of resolved at runtime.
const registryBuildTrustRoot = readRegistryBuildTrustRoot();
const isCloudflareDevelopment = process.env.DAOYUAN_ENVIRONMENT === 'development';
// The top-level Wrangler configuration is the local Worker. Deployed
// environments reference the published image and never stage a Docker build.
if (!process.env.CLOUDFLARE_ENV) stageScriptReviewImageContext(import.meta.dirname);
const cloudflareDevelopmentProviderRoot = fileURLToPath(new URL(
  './src/platform/providers/cloudflare/development',
  import.meta.url,
));
const cloudflareLocalPreviewWorkerEntries = new Set([
  fileURLToPath(new URL(
    './src/platform/providers/client/cloudflare/workshop-preview.worker.ts',
    import.meta.url,
  )),
  fileURLToPath(new URL(
    './src/platform/providers/client/cloudflare/resolver.worker.ts',
    import.meta.url,
  )),
]);
const publishedCardManifestPayloadRoot = fileURLToPath(new URL(
  '../../packages/card-data/src/manifests/published-manifests',
  import.meta.url,
));
// Workshop failure reporting and the App's consented Sentry binding stay out
// of the browser entry; only the loader that defers them may be static.
const workshopObservabilityRoots = [
  fileURLToPath(new URL('../../packages/workshop-observability/src', import.meta.url)),
  fileURLToPath(new URL('./src/platform/observability', import.meta.url)),
];
const workshopObservabilityLoader = fileURLToPath(new URL(
  './src/platform/observability/client/loader.ts',
  import.meta.url,
));
// The directory's Preview dock loads its configuration workbench only when it opens.
const previewDockWorkbenchModule = fileURLToPath(new URL(
  '../../packages/previewer/src/workshop/panel/PreviewDockWorkbench.tsx',
  import.meta.url,
));

function isOptionalBrowserObservabilityModule(moduleId: string): boolean {
  const cleanModuleId = moduleId.split('?', 1)[0]!;
  return cleanModuleId !== workshopObservabilityLoader
    && (workshopObservabilityRoots.some((root) => (
      cleanModuleId === root || cleanModuleId.startsWith(`${root}/`)
    ))
      || cleanModuleId.includes('/node_modules/.pnpm/@sentry+')
      || cleanModuleId.includes('/node_modules/@sentry/')
      || cleanModuleId.includes('/node_modules/.pnpm/zod@')
      || cleanModuleId.includes('/node_modules/zod/'));
}

function isDeferredPreviewDockModule(moduleId: string): boolean {
  return moduleId.split('?', 1)[0] === previewDockWorkbenchModule;
}

function isNodeNativeSharpModule(moduleId: string): boolean {
  return moduleId.includes('/node_modules/.pnpm/sharp@')
    || moduleId.includes('/node_modules/sharp/')
    || moduleId.includes('/node_modules/.pnpm/@img+sharp-')
    || moduleId.includes('/node_modules/@img/sharp-');
}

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

function cloudflareProviderTarget(target: unknown): string | null {
  if (typeof target === 'string') return target;
  if (typeof target !== 'object' || target === null || Array.isArray(target)) {
    return null;
  }
  const variants = target as Readonly<Record<string, unknown>>;
  const selected = isCloudflareDevelopment
    ? variants['cloudflare-development'] ?? variants.default
    : variants.default;
  return typeof selected === 'string' ? selected : null;
}

const escapeRegExp = (value: string) => value.replace(/[$()*+.?[\\\]^{|}]/gu, '\\$&');

// Exact keys precede the pattern key, which they override as in Node.
const cloudflareProviderAliases = Object.entries(workshopPackage.imports)
  .flatMap(([specifier, target]): Alias[] => {
    if (!specifier.startsWith('#workshop/provider/')) return [];
    const selected = cloudflareProviderTarget(target);
    if (selected === null) return [];
    const replacement = fileURLToPath(new URL(selected, import.meta.url));
    if (!specifier.includes('*')) return [{ find: specifier, replacement }];
    const [prefix = '', suffix = ''] = specifier.split('*');
    return [{
      find: new RegExp(`^${escapeRegExp(prefix)}(.+)${escapeRegExp(suffix)}$`, 'u'),
      replacement: replacement.replace('*', '$1'),
    }];
  })
  .sort((left, right) => Number(left.find instanceof RegExp) - Number(right.find instanceof RegExp));
/**
 * The Agents SDK imports its optional `just-bash` peer only to run skill
 * scripts, which Script Review does not enable, so the Worker bundles a module
 * that refuses them instead of a simulated shell.
 */
function unavailableSkillScriptShell(): Plugin {
  const moduleId = '\0workshop:unavailable-just-bash';
  const refusal = 'throw new Error("Skill scripts are not enabled in Workshop")';
  return {
    name: 'workshop:unavailable-just-bash',
    enforce: 'pre',
    resolveId: (source) => source === 'just-bash' ? moduleId : null,
    load: (id) => id === moduleId
      ? `export class Bash { constructor() { ${refusal}; } }\nexport function defineCommand() { ${refusal}; }\n`
      : null,
  };
}

function enforceCloudflareBundleBoundaries(): Plugin {
  return {
    name: 'enforce-cloudflare-bundle-boundaries',
    generateBundle(_options, bundle) {
      const developmentPrefix = `${cloudflareDevelopmentProviderRoot}/`;
      const publishedManifestPrefix = `${publishedCardManifestPayloadRoot}/`;
      const findStaticModule = (
        entry: Parameters<typeof findStaticClosureModule>[0][number],
        isForbidden: (moduleId: string) => boolean,
      ) => findStaticClosureModule([entry], (fileName) => {
        const importedOutput = bundle[fileName];
        return importedOutput?.type === 'chunk' ? importedOutput : undefined;
      }, isForbidden);
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        const cleanModuleIds = Object.keys(output.modules).map(
          (moduleId) => moduleId.split('?', 1)[0]!,
        );
        const nodeNativeSharpModule = cleanModuleIds.find(isNodeNativeSharpModule);
        if (nodeNativeSharpModule !== undefined) {
          throw new Error([
            `Cloudflare bundle ${output.fileName} contains Node-native Sharp`,
            `Node-native module: ${nodeNativeSharpModule}`,
          ].join('\n'));
        }
        if (!isCloudflareDevelopment) {
          const bundledDevelopmentModule = cleanModuleIds.find(
            (moduleId) => moduleId === cloudflareDevelopmentProviderRoot
              || moduleId.startsWith(developmentPrefix),
          );
          if (bundledDevelopmentModule !== undefined) {
            throw new Error(
              'Cloudflare deployment build contains a Development-only provider',
            );
          }
        }
        const appBrowserEntry = cleanModuleIds.some(
          moduleId => moduleId.includes('virtual:vinext-app-browser-entry'),
        );
        if (appBrowserEntry) {
          const optionalObservabilityModule = findStaticModule(output, isOptionalBrowserObservabilityModule);
          if (optionalObservabilityModule !== undefined) {
            throw new Error([
              `Vinext browser entry ${output.fileName} contains optional observability code`,
              `Optional module: ${optionalObservabilityModule}`,
            ].join('\n'));
          }
          const previewDockDependency = findStaticModule(output, isDeferredPreviewDockModule);
          if (previewDockDependency !== undefined) {
            throw new Error([
              `Vinext browser entry ${output.fileName} contains the deferred Preview dock workbench`,
              `Deferred module: ${previewDockDependency}`,
            ].join('\n'));
          }
        }
        const workerEntry = cleanModuleIds.find((moduleId) => (
          cloudflareLocalPreviewWorkerEntries.has(moduleId)
        ));
        if (workerEntry === undefined) continue;
        const publishedManifestModule = cleanModuleIds.find((moduleId) => (
          moduleId.startsWith(publishedManifestPrefix)
        ));
        if (publishedManifestModule !== undefined) {
          throw new Error([
            `Local Preview Worker ${output.fileName} contains a published CardManifest payload`,
            `Worker entry: ${workerEntry}`,
            `Published payload: ${publishedManifestModule}`,
          ].join('\n'));
        }
        // The resolver Worker decodes one solve request; its schemas are leaves.
        const tavernProtocolModule = workerEntry.endsWith('/resolver.worker.ts')
          ? findStaticModule(output, (moduleId) => moduleId.includes('/domain/src/tavern/contracts.'))
          : undefined;
        if (tavernProtocolModule !== undefined) {
          throw new Error(`Resolver Worker ${output.fileName} contains the Tavern host protocol: ${tavernProtocolModule}`);
        }
        const ed25519Fallback = findStaticModule(output, (moduleId) => isBundledPackage(moduleId, '@noble/curves'));
        if (ed25519Fallback !== undefined) {
          throw new Error([
            `Local Preview Worker ${output.fileName} starts with the Ed25519 fallback, which loads on demand`,
            `Fallback module: ${ed25519Fallback}`,
          ].join('\n'));
        }
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  build: { sourcemap: process.env[SENTRY_SOURCE_MAPS_ENV] === 'true' ? 'hidden' : false },
  // Development modules and HMR must stay inside the Workshop zone too.
  // assetPrefix only names built assets; Vite's source URLs use base instead.
  base: command === 'serve' ? WORKSHOP_DEVELOPMENT_ASSET_BASE : '/',
  server: {
    watch: {
      // Managed development reads variables from a private directory instead.
      ignored: [fileURLToPath(new URL('./.dev.vars', import.meta.url))],
    },
  },
  worker: {
    // The default format cannot split code, so it inlines what a Worker imports on demand.
    format: 'es',
    plugins: () => [enforceCloudflareBundleBoundaries()],
  },
  resolve: {
    // Exact aliases make the build-time Provider choice invariant across every
    // environment without leaking Worker package conditions into the browser.
    alias: [
      ...cloudflareProviderAliases,
    ],
  },
  environments: {
    rsc: {
      build: { sourcemap: true },
      resolve: {
        conditions: ['cloudflare', 'workerd', 'module'],
      },
      // The server-side dep optimizer externalizes these packages' transitive
      // deps into bare imports that pnpm's layout cannot resolve from the chunk
      // location. Server environments load them from source instead; the client
      // keeps the default pre-bundling (its CJS interop is required).
      optimizeDeps: { exclude: ['@base-ui/react', 'vaul'] },
    },
    ssr: {
      build: { sourcemap: true },
      resolve: {
        conditions: ['cloudflare', 'workerd', 'module'],
      },
      optimizeDeps: { exclude: ['@base-ui/react', 'vaul'] },
    },
  },
  plugins: [
    unavailableSkillScriptShell(),
    vinextBrowserSentryRelease(),
    workshopDevelopmentBase(),
    isCloudflareDevelopment && process.env[WORKSHOP_DEVELOPMENT_CONFIG_PATH_VARIABLE]
      ? cloudWorkerProxy(process.env)
      : undefined,
    inlineRegistryBuildTrustRoot(),
    workshopCloudflareClientBoundaries(),
    enforceCloudflareBundleBoundaries(),
    vinext({
      react: { compiler: true },
      cache: workshopResponseStoreAdapter,
      images: {
        optimizer: imagesOptimizer(),
      },
      // Each client component keeps its own chunk, as before vinext 1.4.8
      // grouped them per route. The deployment artifact check finds the
      // Registry client, and the trust root it must embed, by that chunk.
      disableNextLikeChunking: true,
    }),
    cloudflare({
      config: (config) => {
        const developmentConfigPath = process.env[WORKSHOP_DEVELOPMENT_CONFIG_PATH_VARIABLE];
        if (command === 'build' && config.vars?.DAOYUAN_ENVIRONMENT === 'preview' && process.env.PUBLIC_SITE_ORIGIN) {
          setPreviewRouteHost(config.routes, process.env.PUBLIC_SITE_ORIGIN);
        }
        return {
          // Wrangler resolves local secrets relative to userConfigPath. Vite
          // still watches the checked-in config through configPath.
          ...(command === 'serve' && developmentConfigPath
            ? { userConfigPath: developmentConfigPath }
            : {}),
          ...(process.env.DAOYUAN_WORKSHOP_SENTRY_ENABLED
            ? { vars: {
                ...config.vars,
                DAOYUAN_WORKSHOP_SENTRY_ENABLED: process.env.DAOYUAN_WORKSHOP_SENTRY_ENABLED,
                SENTRY_DSN: process.env.SENTRY_DSN ?? '',
              } }
            : {}),
          ...(config.vars?.DAOYUAN_ENVIRONMENT === 'production'
            ? { flagship: [{
                binding: 'WORKSHOP_ACCESS_FLAGS',
                app_id: resolveCloudflareFlagshipAppId('production', process.env),
                remote: true,
              }] }
            : {}),
          // The Script Review Sandbox needs Docker locally, so development opts in.
          ...(process.env.DAOYUAN_WORKSHOP_SCRIPT_REVIEW_CONTAINERS === 'true'
            ? { dev: { ...config.dev, enable_containers: true } }
            : {}),
          // Script Review classification is a billed remote AI Gateway call, so development opts in.
          ...(process.env.DAOYUAN_WORKSHOP_SCRIPT_REVIEW_AI === 'true'
            ? { ai: { binding: 'AI', remote: true } }
            : {}),
        };
      },
      // Fixed per-zone inspector port so simultaneous zone dev servers
      // never race for the same free port fallback.
      inspectorPort: developmentInspectorPort('workshop', process.env),
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
}));
