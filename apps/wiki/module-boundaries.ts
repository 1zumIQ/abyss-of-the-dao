import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  entries: [
    { id: 'platform.http.server', entryFile: 'apps/wiki/src/platform/http/server/index.ts', runtimeKind: 'server' },
    { id: 'platform.redis.server', entryFile: 'apps/wiki/src/platform/redis/server/index.ts', runtimeKind: 'server' },
    { id: 'platform.auth.server', entryFile: 'apps/wiki/src/platform/auth/server/index.ts', runtimeKind: 'server' },
    { id: 'platform.auth.repositories', entryFile: 'apps/wiki/src/platform/auth/repositories.ts', runtimeKind: 'server' },
    { id: 'platform.auth.server.principal', entryFile: 'apps/wiki/src/platform/auth/server/principal/index.ts', runtimeKind: 'server' },
    {
      id: 'platform.applause',
      entryFile: 'apps/wiki/src/platform/applause/index.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/wiki/src/platform/applause/config.ts',
      ],
    },
    {
      id: 'platform.sharing.server',
      entryFile: 'apps/wiki/src/platform/sharing/share-links.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/wiki/src/platform/sharing/og.ts',
        'apps/wiki/src/platform/sharing/og-assets.ts',
      ],
    },
    {
      id: 'platform.publishing.server',
      entryFile: 'apps/wiki/src/platform/publishing/server/site-url.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/wiki/src/platform/publishing/server/agent-markdown-routes.ts',
        'apps/wiki/src/platform/publishing/server/agent-markdown-paths.ts',
        'apps/wiki/src/platform/publishing/server/discovery-headers.ts',
        'apps/wiki/src/platform/publishing/server/agent-knowledge.ts',
      ],
    },
    {
      id: 'platform.publishing.metadata',
      entryFile: 'apps/wiki/src/platform/publishing/metadata.ts',
      runtimeKind: 'browser-safe',
      singleFile: true,
    },
    {
      id: 'platform.publishing.config',
      entryFile: 'apps/wiki/src/platform/publishing/config/agent-friendly.mjs',
      runtimeKind: 'browser-safe',
      additionalEntryFiles: [
        'apps/wiki/src/platform/publishing/config/public-discovery-cache.mjs',
      ],
    },
    {
      id: 'platform.observability.browser-sentry',
      entryFile: 'apps/wiki/src/platform/observability/browser-sentry.ts',
      runtimeKind: 'client',
      singleFile: true,
    },
    { id: 'platform.publishing.negotiated-routes', entryFile: 'apps/wiki/src/platform/publishing/negotiated-routes.ts', runtimeKind: 'browser-safe', singleFile: true },
    {
      id: 'platform.catalog',
      entryFile: 'apps/wiki/src/platform/catalog/index.ts',
      runtimeKind: 'server',
      // The Worker entry opens each request's pin scope and answers unusable
      // published bytes; the request-error hook records them; the Modal
      // projection applies the version rule to its pinned catalog.
      additionalEntryFiles: [
        'apps/wiki/src/platform/catalog/listed-versions.ts',
        'apps/wiki/src/platform/catalog/request-error.ts',
        'apps/wiki/src/platform/catalog/unavailable.ts',
      ],
    },
    { id: 'platform.datasets', entryFile: 'apps/wiki/src/platform/datasets/config.ts', runtimeKind: 'browser-safe' },
    { id: 'platform.analytics', entryFile: 'apps/wiki/src/platform/analytics/config.ts', runtimeKind: 'browser-safe' },
    { id: 'platform.assets', entryFile: 'apps/wiki/src/platform/assets/config.ts', runtimeKind: 'browser-safe' },
    { id: 'platform.fonts', entryFile: 'apps/wiki/src/platform/fonts/config.ts', runtimeKind: 'browser-safe' },
    { id: 'platform.image', entryFile: 'apps/wiki/src/platform/image/index.ts', runtimeKind: 'browser-safe' },
    { id: 'platform.image.client', entryFile: 'apps/wiki/src/platform/image/client/index.tsx', runtimeKind: 'client' },
    {
      id: 'platform.providers.server',
      entryFile: 'apps/wiki/src/platform/providers/cloudflare/assets.ts',
      runtimeKind: 'server',
      sourceRoot: 'apps/wiki/src/platform/providers',
      additionalEntryFiles: [
        'apps/wiki/src/platform/providers/cloudflare/cache-headers.ts',
        'apps/wiki/src/platform/providers/cloudflare/catalog-search.ts',
        'apps/wiki/src/platform/providers/cloudflare/character-registry-asset.ts',
        'apps/wiki/src/platform/providers/cloudflare/fonts.ts',
        'apps/wiki/src/platform/providers/cloudflare/image-optimization.ts',
        'apps/wiki/src/platform/providers/cloudflare/modal-route-boundary.ts',
        'apps/wiki/src/platform/providers/cloudflare/observability.ts',
        'apps/wiki/src/platform/providers/cloudflare/ranking-cache.ts',
        'apps/wiki/src/platform/providers/cloudflare/request-identity.ts',
        'apps/wiki/src/platform/providers/cloudflare/static-asset-boundary.ts',
        'apps/wiki/src/platform/providers/cloudflare/wiki-datasets.ts',
        'apps/wiki/src/platform/providers/cloudflare/zone-proxy.ts',
      ],
    },
    {
      id: 'platform.providers.client',
      entryFile: 'apps/wiki/src/platform/providers/client/cloudflare/image.tsx',
      runtimeKind: 'client',
      sourceRoot: 'apps/wiki/src/platform/providers/client',
    },
    { id: 'platform.monitoring', entryFile: 'apps/wiki/src/platform/monitoring/index.ts', runtimeKind: 'server' },
  ],
  privateAreas: [
    { id: 'platform.observability.browser-reporting', sourceRoot: 'apps/wiki/src/platform/observability/browser-reporting.ts', runtimeKind: 'client' },
    { id: 'shared.testing.image-adapter', sourceRoot: 'apps/wiki/src/shared/testing/catalog-image-adapter.tsx', runtimeKind: 'client' },
    { id: 'shared.testing', sourceRoot: 'apps/wiki/src/shared/testing', runtimeKind: 'build' },
    { id: 'shared.styles', sourceRoot: 'apps/wiki/src/shared/styles', runtimeKind: 'browser-safe' },
    { id: 'platform.sharing.assets', sourceRoot: 'apps/wiki/src/platform/sharing/assets', runtimeKind: 'browser-safe' },
  ],
  srcTopLevelRoots: ['apps/wiki/src/app', 'apps/wiki/src/features', 'apps/wiki/src/platform', 'apps/wiki/src/shared'],
  strictSourceRoots: ['apps/wiki/src/platform'],
  acyclicModuleRoots: ['apps/wiki/src/features'],
  retiredSourceRoots: [
    'apps/wiki/src/applause',
    'apps/wiki/src/assets',
    'apps/wiki/src/auth',
    'apps/wiki/src/components',
    'apps/wiki/src/config',
    'apps/wiki/src/domain',
    'apps/wiki/src/hooks',
    'apps/wiki/src/lib',
    // App-owned features use cohesive local directories, not the retired module hierarchy.
    'apps/wiki/src/modules',
    'apps/wiki/src/navigation',
    'apps/wiki/src/server',
    'apps/wiki/src/test',
    'apps/wiki/src/widget',
  ],
} satisfies WorkspaceBoundaries;
