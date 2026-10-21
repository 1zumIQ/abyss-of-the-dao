import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildImportGraph,
  projectRelativePath,
  type ImportEdge,
  type ImportGraph,
} from '@daoyuan/verification/module-boundaries/graph';
import {
  moduleBoundaryProductionSourceRoots,
} from '../module-boundaries/cli';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

const publicEntryFiles = [
  'apps/workshop/src/app/workshop/[locale]/(site)/layout.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/not-found.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(consumer)/layout.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(consumer)/page.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(consumer)/not-found.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(consumer)/packages/[packageId]/page.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(consumer)/packages/[packageId]/releases/[version]/page.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(consumer)/publishers/[publisherId]/page.tsx',
] as const;

const configurationEntryFiles = [
  'apps/workshop/src/app/workshop/[locale]/(site)/layout.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(consumer)/layout.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(consumer)/configurations/page.tsx',
] as const;

const forbiddenRuntimeBarrels = new Set([
  '@/modules/local-preview/ui/components',
  '@/modules/local-preview/ui/panel',
  '@/modules/local-preview/ui/session',
  '@/modules/shell/ui',
]);

const forbiddenRuntimePackages = new Set([
  '#resolver-wasm',
  '@xyflow/react',
  'elkjs',
]);

const forbiddenRuntimeFiles = [
  'apps/workshop/generated/resolver/',
  'apps/workshop/src/modules/local-preview/client/private-artifact-fetch.ts',
  'apps/workshop/src/modules/local-preview/client/tavern-apply-client.ts',
  'apps/workshop/src/modules/local-preview/client/tavern-bridge.ts',
  'apps/workshop/src/modules/local-preview/client/session.ts',
  'apps/workshop/src/modules/local-preview/ui/components/',
  'apps/workshop/src/modules/local-preview/ui/panel/TavernSnapshotPicker.tsx',
  'apps/workshop/src/modules/local-preview/ui/session/create-session.ts',
  'apps/workshop/src/modules/local-preview/worker/',
] as const;

type CapabilityBoundaryCase = Readonly<{
  group: string;
  boundary: string;
  entryFiles: readonly string[];
  forbiddenFiles: readonly string[];
  forbiddenImports?: readonly string[];
  forbiddenImportPrefixes?: readonly string[];
}>;

const publicationExecutionFiles = [
  'apps/workshop/src/modules/publication/server/administration-runtime.ts',
  'apps/workshop/src/modules/publication/server/artifact-builder.ts',
  'apps/workshop/src/modules/publication/server/cleanup-',
  'apps/workshop/src/modules/publication/server/drizzle-',
  'apps/workshop/src/modules/publication/server/image-verifier.ts',
  'apps/workshop/src/modules/publication/server/object-storage.ts',
  'apps/workshop/src/modules/publication/server/persistence.ts',
  'apps/workshop/src/modules/publication/server/planner.ts',
  'apps/workshop/src/modules/publication/server/registry-publication-',
  'apps/workshop/src/modules/publication/server/release-projector.ts',
  'apps/workshop/src/modules/publication/server/manual-retry.ts',
  'apps/workshop/src/modules/publication/server/runtime',
  'apps/workshop/src/modules/publication/server/service.ts',
  'apps/workshop/src/modules/publication/server/workflow-start.ts',
] as const;

const validationExecutionFiles = [
  'apps/workshop/src/modules/validation/server/active-ruleset.ts',
  'apps/workshop/src/modules/validation/server/execution-runtime.ts',
  'apps/workshop/src/modules/validation/server/rules/',
  'apps/workshop/src/modules/validation/server/runner.ts',
] as const;

const oldAuthoringAggregateFiles = [
  'apps/workshop/src/modules/authoring/server/request-service.ts',
  'apps/workshop/src/modules/authoring/server/runtime.ts',
  'apps/workshop/src/modules/authoring/server/service.ts',
] as const;

const authoringPackageAndAssetFiles = [
  'apps/workshop/src/modules/authoring/server/asset-mutations.ts',
  'apps/workshop/src/modules/authoring/server/drizzle-persistence.ts',
  'apps/workshop/src/modules/authoring/server/package-mutations.ts',
] as const;

const oldReviewOperationalFiles = [
  'apps/workshop/src/modules/review/server/operational-runtime.ts',
  'apps/workshop/src/modules/review/server/publication-request-runtime.ts',
  'apps/workshop/src/modules/review/server/publication-request-service.ts',
  'apps/workshop/src/modules/review/server/publication-status-runtime.ts',
  'apps/workshop/src/modules/review/server/request-service.ts',
  'apps/workshop/src/modules/review/server/runtime.ts',
] as const;

const oldFullAssetFiles = [
  'apps/workshop/src/modules/assets/server/request-service.ts',
  'apps/workshop/src/modules/assets/server/runtime.ts',
  'apps/workshop/src/modules/assets/server/service.ts',
] as const;

const privateWorkshopLayouts = [
  'apps/workshop/src/app/workshop/[locale]/(site)/layout.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(private)/layout.tsx',
] as const;
const dashboardLayouts = [
  ...privateWorkshopLayouts,
  'apps/workshop/src/app/workshop/[locale]/(site)/(private)/dashboard/layout.tsx',
] as const;
const createLayouts = [
  ...privateWorkshopLayouts,
  'apps/workshop/src/app/workshop/[locale]/(site)/(private)/create/layout.tsx',
] as const;
const draftEditorLayouts = [
  ...privateWorkshopLayouts,
  'apps/workshop/src/app/workshop/[locale]/(site)/(private)/drafts/layout.tsx',
  'apps/workshop/src/app/workshop/[locale]/(site)/(private)/drafts/[draftId]/layout.tsx',
] as const;

const assetMaintenanceFiles = [
  'apps/workshop/src/modules/assets/server/maintenance-operations.ts',
  ...oldFullAssetFiles,
] as const;

const capabilityBoundaryCases: readonly CapabilityBoundaryCase[] = [
  {
    group: 'G1',
    boundary: 'private reads use read-only identity without Registry mutation assembly',
    entryFiles: [
      ...dashboardLayouts,
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/dashboard/page.tsx',
      'apps/workshop/src/app/workshop/api/authoring/dashboard/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/app/workshop/_lib/request-identity-runtime.ts',
      'apps/workshop/src/modules/registry/server/publication/drizzle-governance-producer.ts',
      'apps/workshop/src/modules/registry/server/publication/drizzle-persistence',
      'apps/workshop/src/modules/registry/server/publication/governance-producer.ts',
      'apps/workshop/src/modules/registry/server/publication/governance-runtime.ts',
      'apps/workshop/src/modules/registry/server/publication/object-publisher.ts',
      'apps/workshop/src/modules/registry/server/publication/runtime.ts',
      'apps/workshop/src/modules/registry/server/publication/service.ts',
    ],
  },
  {
    group: 'G1',
    boundary: 'Draft Diff and Resolution Preview reads use read-only identity',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/diff/route.ts',
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/resolution-preview/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/app/workshop/_lib/request-identity-runtime.ts',
      'apps/workshop/src/modules/identity/server/drizzle-profile-persistence.ts',
      'apps/workshop/src/modules/registry/server/governance/',
      'apps/workshop/src/modules/registry/server/metadata-queue-publisher.ts',
      'apps/workshop/src/modules/registry/server/publication/',
      ...validationExecutionFiles,
      ...authoringPackageAndAssetFiles,
      'apps/workshop/src/modules/authoring/server/drizzle-draft-write.ts',
      'apps/workshop/src/modules/authoring/server/section-mutations.ts',
      'apps/workshop/src/modules/content/server/resource-references/',
    ],
  },
  {
    group: 'G2',
    boundary: 'Validation status reads stay outside execution, writers, and Workflow',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/validation-runs/[runId]/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/generated/resolver/',
      'apps/workshop/src/modules/local-preview/worker/',
      ...publicationExecutionFiles,
      ...validationExecutionFiles,
      'apps/workshop/src/modules/validation/server/drizzle-persistence.ts',
      'apps/workshop/src/modules/validation/server/request-service.ts',
      'apps/workshop/src/modules/validation/server/runtime.ts',
      'apps/workshop/src/modules/validation/workflow/',
    ],
    forbiddenImports: ['#resolver-wasm'],
  },
  {
    group: 'G2',
    boundary: 'Validation requests admit and promote without executable rules',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/validation-runs/route.ts',
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/submissions/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/validation/server/active-ruleset.ts',
      'apps/workshop/src/modules/validation/server/execution-runtime.ts',
      'apps/workshop/src/modules/validation/server/rules/',
      'apps/workshop/src/modules/validation/workflow/',
    ],
  },
  {
    group: 'G3',
    boundary: 'Dashboard and create composition stay outside editor and operational authoring',
    entryFiles: [
      ...dashboardLayouts,
      ...createLayouts,
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/dashboard/page.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/create/page.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/create/dlc/page.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/create/character/page.tsx',
      'apps/workshop/src/app/workshop/api/authoring/dashboard/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/dlcs/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/mods/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/characters/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/authoring/server/drizzle-publication-cleanup.ts',
      'apps/workshop/src/modules/authoring/server/drizzle-registry-cleanup.ts',
      'apps/workshop/src/modules/authoring/server/drizzle-registry-relation-catalog.ts',
      'apps/workshop/src/modules/authoring/server/registry-relation-catalog.ts',
      ...oldAuthoringAggregateFiles,
      ...authoringPackageAndAssetFiles,
      'apps/workshop/src/modules/authoring/ui/editor/',
      'apps/workshop/src/modules/content/server/resource-references/',
      'apps/workshop/src/platform/maintenance/',
      'apps/workshop/src/modules/review/server/',
      'apps/workshop/src/modules/review/ui/',
    ],
    forbiddenImports: ['postcss', 'postcss-value-parser'],
  },
  {
    group: 'G3',
    boundary: 'editor composition stays outside Dashboard, create, and Review pages',
    entryFiles: [
      ...draftEditorLayouts,
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/drafts/[draftId]/basic/page.tsx',
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/editor/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/authoring/server/dashboard-query.ts',
      'apps/workshop/src/modules/authoring/ui/create/',
      'apps/workshop/src/modules/authoring/ui/dashboard/',
      'apps/workshop/src/modules/review/server/',
      'apps/workshop/src/modules/review/ui/',
    ],
  },
  {
    group: 'G4',
    boundary: 'section mutations stay outside relations, rewrites, cleanup, and deletion',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/basic/route.ts',
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/readme/route.ts',
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/styles/[styleName]/route.ts',
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/entries/route.ts',
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/entries/[entryId]/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/authoring/server/drizzle-publication-cleanup.ts',
      'apps/workshop/src/modules/authoring/server/drizzle-registry-cleanup.ts',
      'apps/workshop/src/modules/authoring/server/drizzle-registry-relation-catalog.ts',
      'apps/workshop/src/modules/authoring/server/registry-relation-catalog.ts',
      ...oldAuthoringAggregateFiles,
      ...authoringPackageAndAssetFiles,
      'apps/workshop/src/modules/content/server/resource-references/',
      'apps/workshop/src/platform/maintenance/',
    ],
    forbiddenImports: ['postcss', 'postcss-value-parser'],
  },
  {
    group: 'G4',
    boundary: 'relations mutation stays outside package deletion cleanup and asset rewrites',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/relations/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/authoring/server/drizzle-publication-cleanup.ts',
      'apps/workshop/src/modules/authoring/server/drizzle-registry-cleanup.ts',
      ...oldAuthoringAggregateFiles,
      ...authoringPackageAndAssetFiles,
      'apps/workshop/src/modules/content/server/resource-references/',
      'apps/workshop/src/platform/maintenance/',
    ],
    forbiddenImports: ['postcss', 'postcss-value-parser'],
  },
  {
    group: 'G4',
    boundary: 'package version and deletion routes stay outside asset reference rewrites',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/authoring/packages/[packageRecordId]/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/packages/[packageRecordId]/next-version/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/authoring/server/asset-mutations.ts',
      'apps/workshop/src/modules/content/server/resource-references/',
    ],
    forbiddenImports: ['postcss', 'postcss-value-parser'],
  },
  {
    group: 'G5',
    boundary: 'DB-only Review reads stay outside Blob, decisions, Validation execution, and Publication',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/review/submissions/route.ts',
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/route.ts',
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/section/route.ts',
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/diff/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/submissions/[submissionId]/rejection/route.ts',
    ],
    forbiddenFiles: [
      ...publicationExecutionFiles,
      'apps/workshop/src/modules/registry/server/publication/',
      'apps/workshop/src/modules/review/server/approval-publication.ts',
      'apps/workshop/src/modules/review/server/asset-preview.ts',
      'apps/workshop/src/modules/review/server/decision-operation.ts',
      'apps/workshop/src/modules/review/server/drizzle-asset-persistence.ts',
      'apps/workshop/src/modules/review/server/drizzle-decision-persistence.ts',
      'apps/workshop/src/modules/review/server/publication-request-',
      ...validationExecutionFiles,
      'apps/workshop/src/modules/validation/server/drizzle-persistence.ts',
      'apps/workshop/src/modules/validation/workflow/',
      'apps/workshop/src/platform/blob/bounded-read.ts',
      'apps/workshop/src/platform/blob/server/',
      'apps/workshop/src/platform/providers/cloudflare/blob-read.ts',
    ],
    forbiddenImports: ['#resolver-wasm'],
  },
  {
    group: 'G5',
    boundary: 'Review asset preview stays outside maintenance, normalization, decisions, and Publication',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/assets/[assetId]/preview/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/assets/server/image-normalizer.ts',
      ...assetMaintenanceFiles,
      ...publicationExecutionFiles,
      'apps/workshop/src/modules/registry/server/publication/',
      'apps/workshop/src/modules/review/server/approval-publication.ts',
      'apps/workshop/src/modules/review/server/decision-operation.ts',
      'apps/workshop/src/modules/review/server/drizzle-decision-persistence.ts',
      ...validationExecutionFiles,
    ],
    forbiddenImports: ['sharp'],
  },
  {
    group: 'G5',
    boundary: 'Review mutations and Publication adapters avoid the old operational stack',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/decisions/route.ts',
      'apps/workshop/src/app/workshop/api/review/publications/route.ts',
      'apps/workshop/src/app/workshop/api/review/publications/[releasePublicationId]/route.ts',
      'apps/workshop/src/app/workshop/api/review/publications/[releasePublicationId]/attempts/route.ts',
    ],
    forbiddenFiles: [
      ...assetMaintenanceFiles,
      'apps/workshop/src/modules/review/server/asset-preview.ts',
      ...oldReviewOperationalFiles,
      ...validationExecutionFiles,
    ],
    forbiddenImports: ['#resolver-wasm', 'sharp'],
  },
  {
    group: 'G6',
    boundary: 'route-facing Review clients avoid broad barrels, Tavern, and editor UI',
    entryFiles: [
      'apps/workshop/src/modules/review/ui/data/QueueData.tsx',
      'apps/workshop/src/modules/review/ui/data/SubmissionData.tsx',
      'apps/workshop/src/modules/review/ui/data/PublicationData.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/review/error.tsx',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/authoring/ui/editor/',
      'apps/workshop/src/modules/local-preview/ui/',
      'apps/workshop/src/modules/review/ui/client/index.ts',
      'apps/workshop/src/modules/review/ui/data/index.ts',
      'apps/workshop/src/modules/review/ui/index.ts',
      'apps/workshop/src/modules/shell/ui/TavernSessionControls.tsx',
      'apps/workshop/src/modules/shell/ui/WorkshopTavernLauncher.tsx',
    ],
    forbiddenImports: [
      '@/modules/review/ui',
      '@/modules/review/ui/client',
      '@/modules/review/ui/data',
      '@/modules/shell/ui',
    ],
  },
  {
    group: 'G7',
    boundary: 'ordinary Assets requests and previews stay outside normalization and maintenance',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/assets/upload-intents/route.ts',
      'apps/workshop/src/app/workshop/api/assets/upload-intents/[uploadIntentId]/attach/route.ts',
      'apps/workshop/src/app/workshop/api/assets/upload-intents/[uploadIntentId]/cancel/route.ts',
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/assets/[assetId]/preview/[contentVersion]/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/assets/server/image-normalizer.ts',
      ...assetMaintenanceFiles,
      'apps/workshop/src/modules/assets/server/normalization-operations.ts',
      'apps/workshop/src/modules/cleanup/server/reconciliation.ts',
      'apps/workshop/src/platform/maintenance/',
      'apps/workshop/src/platform/providers/cloudflare/image-normalizer.ts',
    ],
    forbiddenImports: ['sharp'],
  },
  {
    group: 'G7',
    boundary: 'normalization stays outside maintenance and the full Assets runtime',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/assets/upload-intents/[uploadIntentId]/normalize/route.ts',
    ],
    forbiddenFiles: [
      ...assetMaintenanceFiles,
    ],
  },
  {
    group: 'G7',
    boundary: 'Cloudflare maintenance stays outside request and normalization operations',
    entryFiles: [
      'apps/workshop/src/app/cloudflare-worker.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/assets/server/attachment-operations.ts',
      'apps/workshop/src/modules/assets/server/normalization-operations.ts',
      'apps/workshop/src/modules/assets/server/preview-operations.ts',
      ...oldFullAssetFiles,
      'apps/workshop/src/modules/assets/server/upload-operations.ts',
    ],
  },
  {
    group: 'G8',
    boundary: 'exact embed stays inside read-only Registry presentation',
    entryFiles: [
      'apps/workshop/src/app/workshop/[locale]/(embed)/embed/packages/[packageId]/releases/[version]/entries/[entryId]/page.tsx',
    ],
    forbiddenFiles: [
      'apps/workshop/generated/resolver/',
      'apps/workshop/src/modules/assets/server/',
      'apps/workshop/src/modules/authoring/',
      'apps/workshop/src/modules/content/server/',
      'apps/workshop/src/modules/local-preview/',
      'apps/workshop/src/modules/publication/',
      'apps/workshop/src/modules/registry/server/publication/',
      'apps/workshop/src/modules/review/',
      'apps/workshop/src/modules/validation/',
      'apps/workshop/src/platform/blob/server/r2-blob-adapter.ts',
      'apps/workshop/src/platform/database/',
      'apps/workshop/src/platform/providers/cloudflare/blob.ts',
    ],
    forbiddenImports: [
      '#resolver-wasm',
      '#workshop/provider/blob',
      'drizzle-orm',
      'sharp',
    ],
  },
  {
    group: 'G9',
    boundary: 'shared rule engine stays independent of business and platform runtimes',
    entryFiles: ['packages/rule-engine/src/engine.ts'],
    forbiddenFiles: [
      'apps/',
      'packages/catalog/',
      'packages/catalog-data/',
      'packages/ui/',
    ],
    forbiddenImports: ['server-only', 'react', 'next', '@zip.js/zip.js'],
    forbiddenImportPrefixes: ['node:', 'next/', 'react/'],
  },
  {
    group: 'G10',
    boundary: 'editor and import rules stay outside server execution and artifact verification',
    entryFiles: [
      'apps/workshop/src/modules/content/domain/entry-rules.ts',
      'apps/workshop/src/modules/authoring/ui/editor/local-validation.ts',
      'apps/workshop/src/modules/authoring/domain/tavern-json-import.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/modules/validation/server/',
      'apps/workshop/src/modules/content/server/',
      'apps/workshop/src/modules/publication/',
      'apps/workshop/src/modules/local-preview/worker/',
      'packages/catalog/src/embed/protocol/workshop-dymod/transport-verifier.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/transport-rules.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/transport-rules-support.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/zip-profile.ts',
    ],
    forbiddenImports: ['server-only', '#resolver-wasm', '@zip.js/zip.js', 'sharp'],
    forbiddenImportPrefixes: ['node:'],
  },
  {
    group: 'G11',
    boundary: 'notification reads and management stay outside unrelated execution capabilities',
    entryFiles: [
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/admin/notifications/page.tsx',
      'apps/wiki/src/app/api/notifications/route.ts',
      'apps/wiki/src/app/api/notifications/[notificationId]/route.ts',
      'apps/wiki/src/app/api/notifications/[notificationId]/vote/route.ts',
      'apps/wiki/src/app/api/notifications/[notificationId]/read/route.ts',
      'apps/wiki/src/app/api/notifications/[notificationId]/dismiss/route.ts',
      'apps/workshop/src/app/workshop/api/admin/notifications/route.ts',
      'apps/workshop/src/app/workshop/api/admin/notifications/[notificationId]/route.ts',
    ],
    forbiddenFiles: [
      ...publicationExecutionFiles,
      ...validationExecutionFiles,
      'apps/workshop/src/modules/registry/server/publication/',
      'apps/workshop/src/modules/assets/server/image-normalizer.ts',
      'apps/workshop/src/modules/authoring/ui/',
      'apps/workshop/src/modules/local-preview/',
      'apps/workshop/src/platform/maintenance/',
      'apps/wiki/src/platform/providers/cloudflare/notifications/',
    ],
    forbiddenImports: ['@cloudflare/actors', '#resolver-wasm', 'sharp'],
  },
  {
    group: 'G11',
    boundary: 'shared notification contracts and UI stay provider-neutral',
    entryFiles: [
      'packages/notifications/src/contracts.ts',
      'packages/notifications/src/ui/index.tsx',
    ],
    forbiddenFiles: ['apps/'],
    forbiddenImports: ['@cloudflare/actors', 'cloudflare:workers', 'server-only'],
    forbiddenImportPrefixes: ['node:', '#wiki/provider/', '#workshop/provider/'],
  },
] as const;

// Repository assertions share one source snapshot. Rule-engine fixtures still
// build their own small graphs in module-boundaries.test.ts.
let graph: ImportGraph;
beforeAll(() => {
  graph = buildImportGraph({
    projectRoot: repositoryRoot,
    tsconfigPath: 'tsconfig.json',
    sourceRoots: moduleBoundaryProductionSourceRoots,
  });
}, 30_000);

describe('Workshop public initial runtime graph', () => {

  it('keeps Preview, Tavern, private artifacts, WASM, and graph rendering lazy', () => {
    const closure = collectStaticRuntimeClosure(graph, publicEntryFiles);
    const runtimeImportViolations = closure.edges
      .filter(({ specifier }) => (
        forbiddenRuntimeBarrels.has(specifier)
        || forbiddenRuntimePackages.has(specifier)
      ))
      .map((edge) => (
        `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`
      ));
    const runtimeFileViolations = collectRuntimeFileTargets(closure)
      .filter((file) => forbiddenRuntimeFiles.some((forbidden) => {
        const relativeFile = projectRelativePath(graph, file);
        return relativeFile.startsWith(forbidden);
      }))
      .map((file) => formatStaticImportChain(graph, closure, file))
      .sort();

    expect(runtimeImportViolations).toEqual([]);
    expect(runtimeFileViolations).toEqual([]);
  });

  it('keeps the main-thread Preview transport isolated from Worker runtime and WASM', () => {
    const closure = collectStaticRuntimeClosure(graph, [
      'apps/workshop/src/modules/local-preview/ui/session/create-session.ts',
    ]);
    const forbiddenImports = new Set([
      '#resolver-wasm',
    ]);
    const forbiddenFiles = [
      'apps/workshop/generated/resolver/',
      'apps/workshop/src/modules/local-preview/worker/runtime.ts',
      'apps/workshop/src/modules/local-preview/worker/wasm-resolver-kernel.ts',
    ] as const;

    expect(closure.edges
      .filter(({ specifier }) => forbiddenImports.has(specifier))
      .map(({ specifier }) => specifier)).toEqual([]);
    expect(collectRuntimeFileTargets(closure)
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => forbiddenFiles.some((forbidden) => (
        file.startsWith(forbidden)
      )))
      .sort()).toEqual([]);
  });

  it('keeps configuration initial code out of Worker and artifact verification runtimes', () => {
    const closure = collectStaticRuntimeClosure(graph, configurationEntryFiles);
    const forbiddenImports = new Set([
      '@daoyuan/catalog/embed/protocol',
      '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier',
      '@zip.js/zip.js',
      'postcss',
      'postcss-value-parser',
      '#resolver-wasm',
    ]);
    const forbiddenFiles = [
      'apps/workshop/generated/resolver/',
      'apps/workshop/src/modules/local-preview/worker/',
      'apps/workshop/src/modules/content/server/resource-references/css.ts',
      'apps/workshop/src/modules/dymod/server/archive-reader.ts',
      'packages/catalog/src/embed/protocol/index.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/index.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/transport-verifier.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/zip-profile.ts',
    ] as const;

    expect(closure.edges
      .filter(({ specifier }) => forbiddenImports.has(specifier))
      .map((edge) => (
        `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`
      ))).toEqual([]);
    expect(collectRuntimeFileTargets(closure)
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => forbiddenFiles.some((forbidden) => (
        file.startsWith(forbidden)
      )))
      .sort()).toEqual([]);
  });

  it('keeps the Registry readiness leaf out of compiler, image, and Workflow runtimes', () => {
    const closure = collectStaticRuntimeClosure(graph, [
      'apps/workshop/src/app/workshop/api/readyz/registry/route.ts',
    ]);
    const forbiddenPackageImports = closure.edges
      .filter(({ specifier }) => {
        const normalized = specifier.toLowerCase();
        return normalized.includes('sharp')
          || normalized.includes('libvips');
      })
      .map((edge) => (
        `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`
      ));
    const forbiddenFiles = [
      'apps/workshop/src/modules/assets/server/',
      'apps/workshop/src/modules/dymod/server/archive-builder.ts',
      'apps/workshop/src/modules/dymod/server/content-compiler.ts',
      'apps/workshop/src/modules/monitoring/server/readiness.ts',
      'apps/workshop/src/modules/publication/workflow/',
      'apps/workshop/src/modules/registry/server/index.ts',
    ] as const;
    const forbiddenRuntimeFiles = collectRuntimeFileTargets(closure)
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => forbiddenFiles.some((forbidden) => (
        file.startsWith(forbidden)
      )))
      .sort();

    expect(forbiddenPackageImports).toEqual([]);
    expect(forbiddenRuntimeFiles).toEqual([]);
  });

  it.each(capabilityBoundaryCases)(
    '$group: $boundary',
    (boundaryCase) => {
      const closure = collectStaticRuntimeClosure(
        graph,
        boundaryCase.entryFiles,
      );
      const violations = collectCapabilityBoundaryViolations(
        graph,
        closure,
        boundaryCase,
      );

      expect(violations).toEqual([]);
    },
  );
});

type StaticRuntimeClosure = Readonly<{
  edges: readonly ImportEdge[];
  files: ReadonlySet<string>;
  predecessors: ReadonlyMap<string, ImportEdge>;
  roots: ReadonlySet<string>;
}>;

function collectStaticRuntimeClosure(
  graph: ImportGraph,
  entryFiles: readonly string[],
): StaticRuntimeClosure {
  const files = new Set<string>();
  const edges: ImportEdge[] = [];
  const predecessors = new Map<string, ImportEdge>();
  const pending = entryFiles.map((file) => path.resolve(repositoryRoot, file));
  const roots = new Set(pending);
  const discovered = new Set(pending);
  let nextIndex = 0;

  while (nextIndex < pending.length) {
    const file = pending[nextIndex++];
    if (file === undefined) continue;
    const node = graph.nodes.get(file);
    if (node === undefined) {
      throw new Error(`Missing public entry in import graph: ${file}`);
    }
    files.add(file);

    for (const edge of node.imports) {
      if (edge.typeOnly || edge.dynamic) continue;
      edges.push(edge);
      if (
        edge.to !== null
        && graph.nodes.has(edge.to)
        && !discovered.has(edge.to)
      ) {
        discovered.add(edge.to);
        predecessors.set(edge.to, edge);
        pending.push(edge.to);
      }
    }
  }

  return Object.freeze({
    edges: Object.freeze(edges),
    files,
    predecessors,
    roots,
  });
}

function collectCapabilityBoundaryViolations(
  graph: ImportGraph,
  closure: StaticRuntimeClosure,
  boundaryCase: CapabilityBoundaryCase,
): readonly string[] {
  const violations = new Set<string>();
  for (const absoluteFile of collectRuntimeFileTargets(closure)) {
    const file = projectRelativePath(graph, absoluteFile);
    if (!boundaryCase.forbiddenFiles.some((forbidden) => (
      file.startsWith(forbidden)
    ))) continue;
    violations.add(formatStaticImportChain(graph, closure, absoluteFile));
  }

  for (const edge of closure.edges) {
    const forbidden = boundaryCase.forbiddenImports?.includes(edge.specifier)
      || boundaryCase.forbiddenImportPrefixes?.some((prefix) => (
        edge.specifier.startsWith(prefix)
      ));
    if (!forbidden) continue;
    const sourceChain = formatStaticImportChain(graph, closure, edge.from);
    violations.add(
      `${sourceChain}\n  ${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`,
    );
  }

  return [...violations].sort();
}

function formatStaticImportChain(
  graph: ImportGraph,
  closure: StaticRuntimeClosure,
  target: string,
): string {
  const steps: string[] = [];
  let cursor = target;
  const visited = new Set<string>();

  while (!closure.roots.has(cursor)) {
    if (visited.has(cursor)) break;
    visited.add(cursor);
    const edge = closure.predecessors.get(cursor);
    if (edge === undefined) break;
    steps.push(
      `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${projectRelativePath(graph, cursor)}`,
    );
    cursor = edge.from;
  }

  if (steps.length === 0) return projectRelativePath(graph, target);
  return steps.reverse().join('\n  ');
}

function collectRuntimeFileTargets(
  closure: Pick<StaticRuntimeClosure, 'edges' | 'files'>,
): readonly string[] {
  return [...new Set([
    ...closure.files,
    ...closure.edges.flatMap(({ to }) => to === null ? [] : [to]),
  ])];
}

const rootLayout = 'apps/wiki/src/app/[locale]/layout.tsx';
const discordStartRoute = 'apps/wiki/src/app/api/auth/discord/start/route.ts';
const applauseServerRoot = 'apps/wiki/src/modules/catalog/applause/server/';
const loreIndexRouteEntries = [
  'apps/wiki/src/app/[locale]/[version]/lore/layout.tsx',
  'apps/wiki/src/app/[locale]/[version]/lore/page.tsx',
] as const;

const markdownRuntimePackages = new Set([
  '@daoyuan/catalog/terms/popover/markdown',
  'react-markdown',
]);

const rootRouteOwnedRuntimeFiles = [
  'apps/wiki/src/modules/catalog/preferences/ui/DomainMigrationImport.tsx',
  'apps/wiki/src/modules/catalog/modal/character/CharacterModalShell.tsx',
  'apps/wiki/src/modules/catalog/modal/lore/LoreModalShell.tsx',
  'apps/wiki/src/modules/catalog/terms/ui/MarkdownSection.tsx',
] as const;

const loreIndexRouteOwnedRuntimeFiles = [
  'apps/wiki/src/app/composition/lore/LoreEntryPage.tsx',
  'apps/wiki/src/modules/catalog/terms/ui/MarkdownSection.tsx',
] as const;

describe('Wiki route runtime boundaries', () => {
  it('keeps route-owned modal, migration, and Markdown views out of the root layout', () => {
    expectStaticClosureToExclude(
      graph,
      [rootLayout],
      rootRouteOwnedRuntimeFiles,
    );
  });

  it('keeps the Lore entry view and Markdown out of the Lore index route', () => {
    expectStaticClosureToExclude(
      graph,
      loreIndexRouteEntries,
      loreIndexRouteOwnedRuntimeFiles,
    );
  });

  it('keeps the Discord login start route outside the Applause runtime', () => {
    const closure = collectStaticRuntimeClosure(graph, [discordStartRoute]);
    const violations = [...closure.files]
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => file.startsWith(applauseServerRoot))
      .sort();

    expect(violations).toEqual([]);
  });
});

function expectStaticClosureToExclude(
  graph: ImportGraph,
  entryFiles: readonly string[],
  forbiddenFiles: readonly string[],
): void {
  const closure = collectStaticRuntimeClosure(graph, entryFiles);
  const runtimeImportViolations = closure.edges
    .filter(({ specifier }) => markdownRuntimePackages.has(specifier))
    .map((edge) => (
      `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`
    ));
  const runtimeFileViolations = [...closure.files]
    .map((file) => projectRelativePath(graph, file))
    .filter((file) => forbiddenFiles.includes(file))
    .sort();

  expect(runtimeImportViolations).toEqual([]);
  expect(runtimeFileViolations).toEqual([]);
}

const workshopAppRoot = 'apps/workshop/src/app/';

describe('Workshop Route Handler imports', () => {
  it('keeps App Router adapters off mixed server root barrels', () => {
    const violations = [...graph.nodes.values()]
      .filter(({ file }) => file.startsWith(path.resolve(repositoryRoot, workshopAppRoot)))
      .flatMap(({ imports }) => imports)
      .filter(({ typeOnly, specifier }) => (
        !typeOnly && /^@\/(?:modules|platform)\/[^/]+\/server$/u.test(specifier)
      ))
      .map(({ from, specifier }) => `${projectRelativePath(graph, from)} -> ${specifier}`)
      .sort();

    expect(violations).toEqual([]);
  });
});

function runtimeFiles(graph: ImportGraph, entry: string): string[] {
  const visited = new Set<string>();
  const pending = [path.join(repositoryRoot, entry)];
  while (pending.length) {
    const file = pending.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    const node = graph.nodes.get(file);
    if (!node) throw new Error(`Missing graph node: ${file}`);
    for (const edge of node.imports) {
      if (!edge.typeOnly && edge.to) pending.push(edge.to);
    }
  }
  return [...visited];
}

describe('game version metadata boundary', () => {
  it('keeps the shared character Regex protocol independent of codecs and data loaders', () => {
    const entry = 'packages/catalog/src/embed/protocol/workshop-character-regex-contract.ts';
    const files = runtimeFiles(graph, entry);
    expect(files.every((file) => file === path.join(repositoryRoot, entry)
      || file.startsWith(path.join(repositoryRoot, 'packages/catalog/src/versioning/')))).toBe(true);
    const externalImports = files.flatMap((file) => graph.nodes.get(file)!.imports)
      .filter((edge) => !edge.typeOnly && !edge.to)
      .map((edge) => edge.specifier);
    expect(externalImports).toEqual([]);
  });
});
