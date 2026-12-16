import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  entries: [
    {
      id: 'workshop.notifications.provider',
      entryFile: 'apps/workshop/src/platform/providers/cloudflare/notifications.ts',
      runtimeKind: 'server',
      singleFile: true,
    },
    {
      id: 'workshop.monitoring',
      entryFile: 'apps/workshop/src/platform/monitoring/enablement.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/workshop/src/platform/monitoring/registry-readiness.ts',
        'apps/workshop/src/platform/monitoring/readiness.ts',
      ],
    },
    {
      id: 'workshop.dymod-keys.server',
      entryFile: 'apps/workshop/src/platform/dymod-keys/signing-config.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/workshop/src/platform/dymod-keys/key-invariants.ts',
        'apps/workshop/src/platform/dymod-keys/public-key-registry.ts',
      ],
    },
    { id: 'workshop.image.client', entryFile: 'apps/workshop/src/platform/image/client/provider.tsx', runtimeKind: 'client' },
    { id: 'workshop.observability.environment', entryFile: 'apps/workshop/src/platform/observability/environment.ts', runtimeKind: 'browser-safe', singleFile: true },
    { id: 'workshop.observability.client', entryFile: 'apps/workshop/src/platform/observability/client/loader.ts', runtimeKind: 'client' },
    {
      id: 'workshop.cloudflare-queue-api',
      entryFile: 'apps/workshop/src/platform/cloudflare-queue-api.ts',
      runtimeKind: 'browser-safe',
      singleFile: true,
    },
    {
      id: 'workshop.registry-metadata-queue.topology',
      entryFile: 'apps/workshop/src/platform/registry-metadata-queue-topology.ts',
      runtimeKind: 'browser-safe',
      singleFile: true,
    },
    // package.json `imports` names the provider entries; its pattern key
    // exposes every Cloudflare provider module.
    {
      id: 'workshop.providers.server',
      sourceRoot: 'apps/workshop/src/platform/providers',
      runtimeKind: 'server',
      entriesFromImports: true,
    },
    {
      id: 'workshop.providers.client',
      sourceRoot: 'apps/workshop/src/platform/providers/client',
      runtimeKind: 'client',
      entriesFromImports: true,
    },
    {
      id: 'workshop.cleanup',
      entryFile: 'apps/workshop/src/platform/cleanup/publisher.ts',
      runtimeKind: 'server',
      additionalEntryFiles: ['apps/workshop/src/platform/cleanup/reconciliation.ts'],
    },
    { id: 'workshop.access', entryFile: 'apps/workshop/src/platform/access/policy.ts', runtimeKind: 'server', additionalEntryFiles: ['apps/workshop/src/platform/access/proxy.ts'] },
    // The originals that entry replacements patch, for authoring, validation, Review and Script Review.
    { id: 'workshop.replacements', entryFile: 'apps/workshop/src/platform/replacements/runtime.ts', runtimeKind: 'server' },
    {
      id: 'workshop.validation',
      entryFile: 'apps/workshop/src/platform/validation/workflow-start.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/workshop/src/platform/validation/catalog.ts',
        'apps/workshop/src/platform/validation/request-runtime.ts',
        'apps/workshop/src/platform/validation/run-read.ts',
        'apps/workshop/src/platform/validation/workflow-step-service.ts',
      ],
    },
    {
      id: 'workshop.review',
      entryFile: 'apps/workshop/src/platform/review/read-runtime.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/workshop/src/platform/review/decision-runtime.ts',
        'apps/workshop/src/platform/review/publication-reads.ts',
      ],
    },
    {
      id: 'workshop.registry',
      entryFile: 'apps/workshop/src/platform/registry/materialized-runtime.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/workshop/src/platform/registry/consumer-cache.ts',
        'apps/workshop/src/platform/registry/consumer-preview-access.ts',
        'apps/workshop/src/platform/registry/entry-preview-http.ts',
        'apps/workshop/src/platform/registry/metadata-queue-publisher.ts',
        'apps/workshop/src/platform/registry/opening-directory-http.ts',
        'apps/workshop/src/platform/registry/public-cache-policy.ts',
        'apps/workshop/src/platform/registry/publication-runtime.ts',
      ],
    },
    {
      id: 'workshop.publication',
      entryFile: 'apps/workshop/src/platform/publication/workflow-step-service.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/workshop/src/platform/publication/administration-runtime.ts',
        'apps/workshop/src/platform/publication/cleanup-runtime.ts',
        'apps/workshop/src/platform/publication/registry-publication-runtime.ts',
        'apps/workshop/src/platform/publication/runtime-config.ts',
        'apps/workshop/src/platform/publication/runtime-configuration.ts',
        'apps/workshop/src/platform/publication/workflow-start.ts',
      ],
    },
    {
      id: 'workshop.script-review',
      entryFile: 'apps/workshop/src/platform/script-review/admission.ts',
      runtimeKind: 'server',
      additionalEntryFiles: [
        'apps/workshop/src/platform/script-review/analysis.ts',
        'apps/workshop/src/platform/script-review/analysis-read.ts',
        'apps/workshop/src/platform/script-review/package-deletion.ts',
        'apps/workshop/src/platform/script-review/report-cleanup.ts',
        'apps/workshop/src/platform/script-review/retry.ts',
      ],
    },
    { id: 'workshop.wiki', entryFile: 'apps/workshop/src/platform/wiki/publication-source.ts', runtimeKind: 'server' },
    { id: 'workshop.database', entryFile: 'apps/workshop/src/platform/database/index.ts', runtimeKind: 'server' },
    { id: 'workshop.http.if-none-match', entryFile: 'apps/workshop/src/platform/http/if-none-match.ts', runtimeKind: 'browser-safe', singleFile: true },
    { id: 'workshop.maintenance', entryFile: 'apps/workshop/src/platform/maintenance/index.ts', runtimeKind: 'browser-safe' },
  ],
  privateAreas: [
    { id: 'workshop.observability.browser-reporting', sourceRoot: 'apps/workshop/src/platform/observability/browser-reporting.ts', runtimeKind: 'browser-safe' },
  ],
  testSupportEntries: [
    { id: 'workshop.test.vinext-cdn-admission', entryFile: 'apps/workshop/tooling/testing/vinext-cdn-admission.ts' },
  ],
  srcTopLevelRoots: ['apps/workshop/src/app', 'apps/workshop/src/platform'],
  strictSourceRoots: ['apps/workshop/src/platform'],
  // Business capabilities live in packages; the App keeps delivery and bindings.
  retiredSourceRoots: ['apps/workshop/src/modules'],
} satisfies WorkspaceBoundaries;
