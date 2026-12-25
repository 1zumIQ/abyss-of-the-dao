import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildImportGraph,
  projectRelativePath,
  type ImportEdge,
  type ImportGraph,
} from '@daoyuan/build-analysis/import-graph';
import { moduleBoundarySourceRoots } from '../module-boundaries/config';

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
  '@daoyuan/previewer/workshop/panel',
  '@daoyuan/previewer/workshop/session',
  '@daoyuan/workshop-client/shell',
]);

const forbiddenRuntimePackages = new Set([
  '@daoyuan/previewer/resolver-wasm',
]);

const forbiddenRuntimeFiles = [
  // Snapshot/LKG reads already use bounded-response; exact release reads stay deferred.
  'packages/registry/src/client/authenticated-resource-reader.ts',
  'packages/previewer/generated/resolver/',
  'packages/previewer/src/workshop/client/private-artifact-fetch.ts',
  'packages/previewer/src/workshop/client/tavern-apply-client.ts',
  'packages/previewer/src/workshop/client/tavern-bridge.ts',
  'packages/previewer/src/workshop/client/session.ts',
  'packages/previewer/src/ui/components/',
  'packages/previewer/src/workshop/panel/TavernSnapshotPicker.tsx',
  'packages/previewer/src/workshop/session/create-session.ts',
  'packages/previewer/src/workshop/worker/',
  'packages/previewer/src/worker/',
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
  'apps/workshop/src/platform/publication/administration-runtime.ts',
  'apps/workshop/src/platform/publication/cleanup-runtime.ts',
  'apps/workshop/src/platform/publication/registry-publication-',
  'apps/workshop/src/platform/publication/runtime',
  'apps/workshop/src/platform/publication/workflow-start.ts',
  'packages/publication/src/server/administration-read.ts',
  'packages/publication/src/server/artifact-builder.ts',
  'packages/publication/src/server/cleanup-',
  'packages/publication/src/server/drizzle-',
  'apps/workshop/src/platform/providers/cloudflare/publication-image-verifier.ts',
  'packages/publication/src/server/object-storage.ts',
  'packages/publication/src/server/persistence.ts',
  'packages/publication/src/server/planner.ts',
  'packages/publication/src/server/errors.ts',
  'packages/publication/src/server/release-projector.ts',
  'packages/publication/src/server/manual-retry.ts',
  'packages/publication/src/server/service.ts',
] as const;

const validationExecutionFiles = [
  'packages/rules/src/submission/index.ts',
  'packages/validation/src/server/execution-runtime.ts',
  'packages/rules/src/submission/rules/',
  'packages/validation/src/server/runner.ts',
] as const;

const oldAuthoringAggregateFiles = [
  'packages/editor/src/authoring/server/request-service.ts',
  'packages/editor/src/authoring/server/runtime.ts',
  'packages/editor/src/authoring/server/service.ts',
] as const;

const authoringPackageAndAssetFiles = [
  'packages/editor/src/authoring/server/asset-mutations.ts',
  'packages/editor/src/authoring/server/drizzle-persistence.ts',
  'packages/editor/src/authoring/server/package-mutations.ts',
] as const;

const oldReviewOperationalFiles = [
  'packages/review/src/server/operational-runtime.ts',
  'packages/review/src/server/publication-request-runtime.ts',
  'packages/review/src/server/publication-request-service.ts',
  'packages/review/src/server/publication-status-runtime.ts',
  'packages/review/src/server/request-service.ts',
  'packages/review/src/server/runtime.ts',
] as const;

const oldFullAssetFiles = [
  'packages/assets/src/server/request-service.ts',
  'packages/assets/src/server/runtime.ts',
  'packages/assets/src/server/service.ts',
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

// Script Review's analysis runtime: the Workflow core, its stages and Sandbox
// runner, the attempt Agent and its Workflow wiring, and the App bindings that run them.
const scriptReviewExecutionFiles = [
  'apps/workshop/src/platform/providers/cloudflare/script-review-',
  'apps/workshop/src/platform/providers/cloudflare/workflows/script-review.ts',
  'apps/workshop/src/platform/script-review/analysis.ts',
  'packages/agent-runtime/src/attempt-agent.ts',
  'packages/agent-runtime/src/model.ts',
  'packages/script-review/src/agent/',
  'packages/script-review/src/sandbox/',
  'packages/script-review/src/workflow/',
] as const;

const assetMaintenanceFiles = [
  'packages/assets/src/server/maintenance-operations.ts',
  ...oldFullAssetFiles,
] as const;

const capabilityBoundaryCases: readonly CapabilityBoundaryCase[] = [
  {
    group: 'G1',
    boundary: 'private reads use read-only identity without Registry mutation assembly',
    entryFiles: [
      ...dashboardLayouts,
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/dashboard/page.tsx',
      'apps/workshop/src/app/workshop/api/authoring/dashboard/packages/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/app/workshop/_lib/request-identity-runtime.ts',
      'packages/registry/src/server/publication/drizzle-governance-producer.ts',
      'packages/registry/src/server/publication/drizzle-persistence',
      'packages/registry/src/server/publication/governance-producer.ts',
      'packages/registry/src/server/publication/governance-runtime.ts',
      'packages/registry/src/server/publication/object-publisher.ts',
      'apps/workshop/src/platform/registry/publication-runtime.ts',
      'packages/registry/src/server/publication/service.ts',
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
      'packages/workshop-governance/src/identity/server/drizzle-profile-persistence.ts',
      'packages/registry/src/server/governance/',
      'apps/workshop/src/platform/registry/metadata-queue-publisher.ts',
      'packages/registry/src/server/publication/',
      ...validationExecutionFiles,
      ...authoringPackageAndAssetFiles,
      'packages/editor/src/authoring/server/drizzle-draft-write.ts',
      'packages/editor/src/authoring/server/section-mutations.ts',
      'packages/domain/src/resource-references/',
    ],
  },
  {
    group: 'G1',
    boundary: 'Agent settings GETs only read identity and model configuration',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/admin/wiki/agent-settings/route.ts',
      'apps/workshop/src/app/workshop/api/admin/script-review/agent-settings/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/app/workshop/_lib/request-identity-runtime.ts',
      'apps/workshop/src/platform/providers/cloudflare/wiki-generation',
      'apps/workshop/src/platform/providers/cloudflare/wiki-publication',
      'packages/wiki-authoring/src/agent/generation',
      'packages/wiki-authoring/src/server/',
      'packages/registry/src/server/publication/',
      'packages/script-review/src/agent/',
      'packages/script-review/src/workflow/',
      'packages/agent-runtime/src/model.ts',
      'packages/agent-runtime/src/published-sdk.ts',
    ],
    forbiddenImports: ['ai'],
  },
  {
    group: 'G2',
    boundary: 'Validation status reads stay outside execution, writers, and Workflow',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/validation-runs/[runId]/route.ts',
    ],
    forbiddenFiles: [
      'packages/previewer/generated/resolver/',
      'packages/previewer/src/workshop/worker/',
      'packages/previewer/src/worker/',
      ...publicationExecutionFiles,
      ...validationExecutionFiles,
      'packages/validation/src/server/drizzle-persistence.ts',
      'packages/validation/src/server/request-service.ts',
      'apps/workshop/src/platform/validation/request-runtime.ts',
      'packages/validation/src/workflow/',
    ],
    forbiddenImports: ['@daoyuan/previewer/resolver-wasm'],
  },
  {
    group: 'G2',
    boundary: 'Validation requests admit and promote without executable rules',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/validation-runs/route.ts',
      'apps/workshop/src/app/workshop/api/drafts/[draftId]/submissions/route.ts',
    ],
    forbiddenFiles: [
      'packages/rules/src/submission/index.ts',
      'packages/validation/src/server/execution-runtime.ts',
      'packages/rules/src/submission/rules/',
      'packages/validation/src/workflow/',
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
      'apps/workshop/src/app/workshop/api/authoring/dashboard/packages/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/dlcs/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/mods/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/characters/route.ts',
    ],
    forbiddenFiles: [
      'packages/publication/src/server/drizzle-package-cleanup-handoff.ts',
      'packages/registry/src/server/publication/drizzle-package-cleanup.ts',
      'packages/editor/src/authoring/server/drizzle-registry-relation-catalog.ts',
      'packages/editor/src/authoring/server/registry-relation-catalog.ts',
      ...oldAuthoringAggregateFiles,
      ...authoringPackageAndAssetFiles,
      'packages/editor/src/authoring/ui/editor/',
      'packages/domain/src/resource-references/',
      'apps/workshop/src/platform/maintenance/',
      'packages/review/src/server/',
      'packages/review/src/ui/',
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
      'packages/editor/src/authoring/server/dashboard-query.ts',
      'packages/editor/src/authoring/ui/create/',
      'packages/editor/src/authoring/ui/dashboard/',
      'packages/review/src/server/',
      'packages/review/src/ui/',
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
      'packages/publication/src/server/drizzle-package-cleanup-handoff.ts',
      'packages/registry/src/server/publication/drizzle-package-cleanup.ts',
      'packages/editor/src/authoring/server/drizzle-registry-relation-catalog.ts',
      'packages/editor/src/authoring/server/registry-relation-catalog.ts',
      ...oldAuthoringAggregateFiles,
      ...authoringPackageAndAssetFiles,
      'packages/domain/src/resource-references/',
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
      'packages/publication/src/server/drizzle-package-cleanup-handoff.ts',
      'packages/registry/src/server/publication/drizzle-package-cleanup.ts',
      ...oldAuthoringAggregateFiles,
      ...authoringPackageAndAssetFiles,
      'packages/domain/src/resource-references/',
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
      'packages/editor/src/authoring/server/asset-mutations.ts',
      'packages/domain/src/resource-references/',
    ],
    forbiddenImports: ['postcss', 'postcss-value-parser'],
  },
  {
    group: 'G4',
    boundary: 'package deletion reaches Script Review only through its database-only report handoff',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/authoring/packages/[packageRecordId]/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/packages/[packageRecordId]/next-version/route.ts',
    ],
    forbiddenFiles: [
      ...scriptReviewExecutionFiles,
      'apps/workshop/src/platform/script-review/report-cleanup.ts',
      'packages/script-review/src/server/report-cleanup.ts',
      'packages/script-review/src/server/report-storage.ts',
      'packages/script-review/src/ui/',
    ],
  },
  {
    group: 'G5',
    boundary: 'DB-only Review reads stay outside Blob, decisions, Validation execution, and Publication',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/review/submissions/route.ts',
      'apps/workshop/src/app/workshop/api/review/decisions/route.ts',
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/route.ts',
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/section/route.ts',
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/diff/route.ts',
      'apps/workshop/src/app/workshop/api/authoring/submissions/[submissionId]/rejection/route.ts',
    ],
    forbiddenFiles: [
      ...publicationExecutionFiles,
      'packages/registry/src/server/publication/',
      'packages/review/src/server/approval-publication.ts',
      'packages/review/src/server/asset-preview.ts',
      'packages/review/src/server/decision-operation.ts',
      'packages/review/src/server/drizzle-asset-persistence.ts',
      'packages/review/src/server/drizzle-decision-persistence.ts',
      'packages/review/src/server/publication-request-',
      ...validationExecutionFiles,
      'packages/validation/src/server/drizzle-persistence.ts',
      'packages/validation/src/workflow/',
      'packages/blob/src/workshop/bounded-read.ts',
      'packages/blob/src/workshop/server/',
      'apps/workshop/src/platform/providers/cloudflare/blob-read.ts',
    ],
    forbiddenImports: ['@daoyuan/previewer/resolver-wasm'],
  },
  {
    group: 'G5',
    boundary: 'Review asset preview stays outside maintenance, normalization, decisions, and Publication',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/assets/[assetId]/preview/route.ts',
    ],
    forbiddenFiles: [
      'apps/workshop/src/platform/providers/cloudflare/image-normalizer.ts',
      ...assetMaintenanceFiles,
      ...publicationExecutionFiles,
      'packages/registry/src/server/publication/',
      'packages/review/src/server/approval-publication.ts',
      'packages/review/src/server/decision-operation.ts',
      'packages/review/src/server/drizzle-decision-persistence.ts',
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
      'packages/review/src/server/asset-preview.ts',
      ...oldReviewOperationalFiles,
      ...validationExecutionFiles,
      // A decision records the analysis view it saw without reading private reports.
      ...scriptReviewExecutionFiles,
      'packages/script-review/src/server/analysis-read.ts',
      'packages/script-review/src/server/report-storage.ts',
      'packages/script-review/src/server/retry.ts',
    ],
    forbiddenImports: ['@daoyuan/previewer/resolver-wasm', 'sharp'],
  },
  {
    group: 'G6',
    boundary: 'route-facing Review clients avoid broad barrels, Tavern, and editor UI',
    entryFiles: [
      'packages/review/src/ui/data/QueueData.tsx',
      'packages/review/src/ui/data/SubmissionData.tsx',
      'packages/review/src/ui/data/PublicationData.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/review/error.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/review/submissions/[submissionId]/page.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/review/submissions/[submissionId]/_components/ReviewSubmissionWithAnalysis.tsx',
    ],
    forbiddenFiles: [
      'packages/editor/src/authoring/ui/editor/',
      'packages/previewer/src/workshop/',
      'packages/script-review/src/agent/',
      'packages/script-review/src/sandbox/',
      'packages/script-review/src/server/',
      'packages/script-review/src/workflow/',
      'packages/review/src/ui/client/index.ts',
      'packages/review/src/ui/data/index.ts',
      'packages/review/src/ui/index.ts',
      'packages/workshop-client/src/shell/TavernSessionControls.tsx',
      'packages/workshop-client/src/shell/WorkshopTavernLauncher.tsx',
    ],
    forbiddenImports: [
      '@daoyuan/review/ui',
      '@daoyuan/review/ui/client',
      '@daoyuan/review/ui/data',
      '@daoyuan/workshop-client/shell',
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
      ...assetMaintenanceFiles,
      'packages/assets/src/server/normalization-operations.ts',
      'apps/workshop/src/platform/cleanup/reconciliation.ts',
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
      'packages/assets/src/server/attachment-operations.ts',
      'packages/assets/src/server/normalization-operations.ts',
      'packages/assets/src/server/preview-operations.ts',
      ...oldFullAssetFiles,
      'packages/assets/src/server/upload-operations.ts',
    ],
  },
  {
    group: 'G8',
    boundary: 'exact embed stays inside read-only Registry presentation',
    entryFiles: [
      'apps/workshop/src/app/workshop/[locale]/(embed)/embed/packages/[packageId]/releases/[version]/entries/[entryId]/page.tsx',
    ],
    forbiddenFiles: [
      'packages/previewer/',
      'packages/editor/',
      'packages/publication/',
      'packages/assets/src/server/',
      'apps/workshop/src/platform/publication/',
      'packages/registry/src/server/publication/',
      'packages/review/src/',
      'packages/validation/src/',
      'apps/workshop/src/platform/providers/cloudflare/r2-blob-adapter.ts',
      'apps/workshop/src/platform/database/',
      'packages/database/',
      'apps/workshop/src/platform/providers/cloudflare/blob.ts',
      // Former Workshop validation and content-server code now owned by Domain and Rules.
      'packages/domain/src/resource-references/',
      'packages/domain/src/submission/',
      'packages/rules/src/findings/locators.ts',
      'packages/rules/src/submission/',
    ],
    forbiddenImports: [
      '@daoyuan/previewer/resolver-wasm',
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
      'packages/content/',
      'packages/data/',
      'packages/ui/',
    ],
    forbiddenImports: ['server-only', 'react', 'next', '@zip.js/zip.js'],
    forbiddenImportPrefixes: ['node:', 'next/', 'react/'],
  },
  {
    group: 'G10',
    boundary: 'editor and import rules stay outside server execution and artifact verification',
    entryFiles: [
      'packages/rules/src/entry/index.ts',
      'packages/editor/src/ui/local-validation.ts',
      'packages/editor/src/domain/tavern-json-import.ts',
    ],
    forbiddenFiles: [
      'packages/validation/src/server/',
      'packages/editor/src/drafts/',
      'apps/workshop/src/platform/publication/',
      'packages/publication/',
      'packages/previewer/src/workshop/worker/',
      'packages/previewer/src/worker/',
      'packages/domain/src/resource-references/',
      'packages/rules/src/submission/',
      'packages/rules/src/transport/',
    ],
    forbiddenImports: ['server-only', '@daoyuan/previewer/resolver-wasm', '@zip.js/zip.js', 'sharp'],
    forbiddenImportPrefixes: ['node:'],
  },
  {
    group: 'G11',
    boundary: 'notification reads and management stay outside unrelated execution capabilities',
    entryFiles: [
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/admin/notifications/page.tsx',
      'apps/workshop/src/app/workshop/api/admin/notifications/route.ts',
      'apps/workshop/src/app/workshop/api/admin/notifications/[notificationId]/route.ts',
    ],
    forbiddenFiles: [
      ...publicationExecutionFiles,
      ...validationExecutionFiles,
      'packages/registry/src/server/publication/',
      'apps/workshop/src/platform/providers/cloudflare/image-normalizer.ts',
      'packages/editor/src/authoring/ui/',
      'packages/previewer/src/workshop/',
      'apps/workshop/src/platform/maintenance/',
      'packages/notifications/src/worker/',
    ],
    forbiddenImports: ['@daoyuan/previewer/resolver-wasm', 'sharp'],
  },
  {
    group: 'G11',
    boundary: 'the notification Worker stays free of SSR and UI code',
    entryFiles: ['apps/notification-worker/src/cloudflare-worker.ts'],
    forbiddenFiles: ['apps/wiki/', 'apps/workshop/', 'packages/ui/', 'packages/wiki-observability/', 'packages/notifications/src/ui/'],
    forbiddenImports: ['next', 'react', 'vinext', '@sentry/cloudflare'],
  },
  {
    group: 'G11',
    boundary: 'the OG Worker reads one public subject and stays free of catalogs, Registry snapshots, sessions and pages',
    entryFiles: ['apps/og-worker/src/cloudflare-worker.ts'],
    forbiddenFiles: [
      'apps/wiki/',
      'apps/workshop/',
      'packages/auth/',
      'packages/ui/',
      'packages/wiki-observability/',
      'packages/data/src/dataset-reader/',
      'packages/data/src/server/',
      'packages/domain/src/registry/snapshot.ts',
      'packages/domain/src/registry/snapshot-codec.ts',
      'packages/domain/src/registry/snapshot-index.ts',
      'packages/domain/src/registry/snapshot-verification.ts',
      'packages/registry/src/client/',
      'packages/registry/src/server/',
      'packages/registry/src/ui/',
      'packages/sharing/src/ui/',
    ],
    forbiddenImports: ['next', 'react-dom', 'vinext', '@sentry/cloudflare'],
  },
  {
    group: 'G11',
    boundary: 'shared notification contracts and UI stay provider-neutral',
    entryFiles: [
      'packages/notifications/src/contracts.ts',
      'packages/notifications/src/ui/index.tsx',
    ],
    forbiddenFiles: ['apps/'],
    forbiddenImports: ['cloudflare:workers', 'server-only'],
    forbiddenImportPrefixes: ['node:', '#wiki/provider/', '#workshop/provider/'],
  },
  {
    group: 'G12',
    boundary: 'committed cleanup handoffs stay outside reconciliation and resource maintenance',
    entryFiles: ['apps/workshop/src/platform/cleanup/publisher.ts'],
    forbiddenFiles: [
      'packages/database/src/workshop/cleanup-outbox/reconciliation.ts',
      'packages/workshop-administration/src/server/cleanup/',
      'packages/assets/src/server/',
      'packages/publication/src/server/',
      'packages/script-review/src/server/',
    ],
    forbiddenImports: ['p-map'],
  },
  {
    group: 'G12',
    boundary: 'scheduled reconciliation and cleanup administration observe report cleanup without deleting reports',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/internal/maintenance/_lib/scheduled-maintenance.ts',
      'apps/workshop/src/app/workshop/api/admin/script-review-report-cleanups/route.ts',
      'apps/workshop/src/app/workshop/api/admin/script-review-report-cleanups/[packageRecordId]/reprocess/route.ts',
    ],
    forbiddenFiles: [
      ...scriptReviewExecutionFiles,
      'apps/workshop/src/platform/script-review/report-cleanup.ts',
      'packages/script-review/src/server/report-cleanup.ts',
      'packages/script-review/src/server/report-storage.ts',
    ],
  },
  {
    group: 'G13',
    boundary: 'Script Review report presentation stays outside analysis execution, storage and credentials',
    entryFiles: [
      'packages/script-review/src/ui/AnalysisSection.tsx',
      'packages/script-review/src/ui/data/hooks.ts',
    ],
    forbiddenFiles: [
      'apps/',
      'packages/blob/',
      'packages/database/',
      'packages/publication/',
      'packages/registry/',
      'packages/rules/',
      'packages/script-review/src/agent/',
      'packages/script-review/src/sandbox/',
      'packages/script-review/src/server/',
      'packages/script-review/src/workflow/',
      'packages/script-review/testing/',
    ],
    forbiddenImports: [
      '@nodesecure/js-x-ray',
      'acorn',
      'agents',
      'ai',
      'cloudflare:workers',
      'drizzle-orm',
      'server-only',
      'webcrack',
    ],
    forbiddenImportPrefixes: ['node:', '@ai-sdk/', '@cloudflare/', 'agents/', '#workshop/provider/'],
  },
  {
    group: 'G14',
    boundary: 'Script Review analysis views and retries stay outside analysis execution, decisions and Publication',
    entryFiles: [
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/script-review/route.ts',
      'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/script-review/attempts/route.ts',
    ],
    forbiddenFiles: [
      ...scriptReviewExecutionFiles,
      'packages/script-review/testing/',
      ...publicationExecutionFiles,
      'packages/review/src/server/approval-publication.ts',
      'packages/review/src/server/decision-operation.ts',
      'packages/review/src/server/drizzle-decision-persistence.ts',
      ...validationExecutionFiles,
    ],
    // A retry starts through the shared Workflow binding, whose provider
    // reaches the attempt's Agent by name with the `agents` client.
    forbiddenImports: ['@nodesecure/js-x-ray', 'acorn', 'ai', 'webcrack'],
    forbiddenImportPrefixes: ['@ai-sdk/', 'agents/'],
  },
  {
    group: 'G15',
    boundary: 'private pages load no consumer Registry session',
    entryFiles: [
      ...dashboardLayouts,
      ...createLayouts,
      ...draftEditorLayouts,
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/admin/layout.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/admin/packages/page.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/dashboard/page.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/review/layout.tsx',
      'apps/workshop/src/app/workshop/[locale]/(site)/(private)/review/page.tsx',
    ],
    forbiddenFiles: ['packages/registry/src/client/snapshot-client.ts'],
  },
  {
    group: 'G16',
    boundary: 'the review submission page loads its entry modal and kind renderers on demand',
    entryFiles: ['packages/review/src/ui/data/SubmissionData.tsx'],
    forbiddenFiles: [
      'packages/modal/',
      'packages/review/src/ui/client/ReviewSubmissionModal.tsx',
      'packages/review/src/ui/kinds/index.ts',
    ],
  },
] as const;

// Repository assertions share one source snapshot. Rule-engine fixtures still
// build their own small graphs in module-boundaries.test.ts.
// The synchronous build competes with every package suite in CI, so it gets a
// longer budget than its local runtime suggests.
let graph: ImportGraph;
beforeAll(() => {
  graph = buildImportGraph({
    projectRoot: repositoryRoot,
    tsconfigPath: 'tsconfig.json',
    sourceRoots: moduleBoundarySourceRoots.production,
  });
}, 120_000);

describe('shared Search and Embed ownership', () => {
  it('keeps all Search imports independent of content, data, and App implementations', () => {
    const violations = [...graph.nodes.values()]
      .filter(({ file }) => projectRelativePath(graph, file).startsWith('packages/search/src/'))
      .flatMap(({ imports }) => imports)
      .filter(({ specifier, to }) => (
        /^@daoyuan\/(?:content|data)(?:\/|$)/u.test(specifier)
        || (to !== null && /^(?:apps\/|packages\/(?:content|data)\/)/u.test(projectRelativePath(graph, to)))
      ))
      .map(({ from, specifier }) => `${projectRelativePath(graph, from)} -> ${specifier}`)
      .sort();
    // Type-only imports also couple the shared search workspace to a consumer.
    expect(violations).toEqual([]);
  });

  it('keeps the Embed leaf independent of React, UI, Modal, framework, and host lifecycle', () => {
    const entries = [...graph.nodes.keys()]
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => file.startsWith('packages/embed/src/'));
    expect(entries.some((file) => file.startsWith('packages/embed/src/protocol/'))).toBe(true);
    expect(entries.some((file) => file.startsWith('packages/embed/src/host/'))).toBe(true);
    // The iframe protocol and the host mechanisms must stay independent even through deferred imports.
    const files = new Set(entries.flatMap((entry) => runtimeFiles(graph, entry)));
    const forbiddenImports = [...files]
      .flatMap((file) => graph.nodes.get(file)?.imports ?? [])
      .filter(({ specifier }) => /^(?:react(?:-dom)?(?:\/|$)|next(?:\/|$)|@daoyuan\/(?:ui|modal|terms-widget)(?:\/|$))/u.test(specifier))
      .map(({ from, specifier }) => `${projectRelativePath(graph, from)} -> ${specifier}`);
    const forbiddenFiles = [...files]
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => /^(?:apps\/|packages\/(?:ui|modal|terms-widget)\/)/u.test(file));
    expect(forbiddenImports).toEqual([]);
    expect(forbiddenFiles).toEqual([]);
  });
});

describe('Workshop public initial runtime graph', () => {

  it('keeps Previewer independent of Registry implementations and App bindings', () => {
    const entries = [...graph.nodes.keys()]
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => file.startsWith('packages/previewer/src/'));
    const closure = collectStaticRuntimeClosure(graph, entries);
    const forbiddenFiles = collectRuntimeFileTargets(closure)
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => file.startsWith('packages/registry/') || file.startsWith('apps/'));
    // Type-only and deferred imports also recreate the workspace dependency,
    // even when the initial runtime closure remains narrow.
    const registryImports = entries.flatMap((file) => (
      graph.nodes.get(path.resolve(repositoryRoot, file))!.imports
        .filter(({ specifier }) => specifier.startsWith('@daoyuan/registry/'))
        .map(({ line, specifier }) => `${file}:${line} -> ${specifier}`)
    ));

    expect(forbiddenFiles).toEqual([]);
    expect(registryImports).toEqual([]);
  });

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

  it('keeps the Settings › Migration content, bridge and Tavern codecs out of the site shell', () => {
    const closure = collectStaticRuntimeClosure(graph, [
      'apps/workshop/src/app/workshop/[locale]/(site)/_components/WorkshopSiteShell.tsx',
    ]);
    const files = collectRuntimeFileTargets(closure).map((file) => projectRelativePath(graph, file));
    const forbiddenFiles = [
      'packages/previewer/src/workshop/client/',
      'packages/previewer/src/workshop/maintenance/TavernMigrationSection.tsx',
      'packages/previewer/src/workshop/maintenance/maintenance-store.ts',
      'packages/previewer/src/workshop/maintenance/messages.ts',
      'packages/previewer/src/workshop/maintenance/doctor-model.ts',
      'packages/domain/src/tavern/',
    ] as const;

    // The light section hook is the only static Migration code in the shell.
    expect(files).toContain('packages/previewer/src/workshop/maintenance/useTavernMigrationSettingsSection.tsx');
    expect(files
      .filter((file) => forbiddenFiles.some((forbidden) => file.startsWith(forbidden)))
      .map((file) => formatStaticImportChain(graph, closure, path.resolve(repositoryRoot, file)))
      .sort()).toEqual([]);
  });

  it('keeps the main-thread Preview transport isolated from Worker runtime and WASM', () => {
    const closure = collectStaticRuntimeClosure(graph, [
      'packages/previewer/src/workshop/session/create-session.ts',
    ]);
    const forbiddenImports = new Set([
      '@daoyuan/previewer/resolver-wasm',
    ]);
    const forbiddenFiles = [
      'packages/previewer/generated/resolver/',
      'packages/previewer/src/worker/runtime.ts',
      'packages/previewer/src/worker/wasm-resolver-kernel.ts',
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
      '@daoyuan/rules/transport/verifier',
      '@zip.js/zip.js',
      'postcss',
      'postcss-value-parser',
      '@daoyuan/previewer/resolver-wasm',
    ]);
    const forbiddenFiles = [
      'packages/previewer/generated/resolver/',
      'packages/previewer/src/workshop/worker/',
      'packages/previewer/src/worker/',
      'packages/domain/src/resource-references/css.ts',
      'packages/rules/src/dymod-archive/',
      'packages/rules/src/transport/',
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
      'packages/assets/src/server/',
      'packages/rules/src/dymod-archive/',
      'packages/domain/src/dymod/compiler/',
      'apps/workshop/src/platform/monitoring/readiness.ts',
      'packages/registry/src/server/readiness/downloads.ts',
      'packages/publication/src/workflow/',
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
const discordOAuthRoutes = [
  'apps/wiki/src/app/api/auth/discord/start/route.ts',
  'apps/wiki/src/app/api/auth/discord/callback/route.ts',
] as const;
const applauseServerRoots = [
  'apps/wiki/src/platform/applause/',
  'packages/applause/src/server/',
] as const;
const loreIndexRouteEntries = [
  'apps/wiki/src/app/[locale]/[version]/lore/layout.tsx',
  'apps/wiki/src/app/[locale]/[version]/lore/page.tsx',
] as const;

const markdownRuntimePackages = new Set([
  '@daoyuan/term-popover/markdown',
  'react-markdown',
]);

const rootRouteOwnedRuntimeFiles = [
  'apps/wiki/src/features/preferences/DomainMigrationImport.tsx',
  'apps/wiki/src/features/modal/character/CharacterModalShell.tsx',
  'apps/wiki/src/features/modal/lore/LoreModalShell.tsx',
  'apps/wiki/src/shared/terms/MarkdownSection.tsx',
] as const;

const loreIndexRouteOwnedRuntimeFiles = [
  'apps/wiki/src/features/lore/LoreEntryPage.tsx',
  'apps/wiki/src/shared/terms/MarkdownSection.tsx',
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

  it('keeps Discord OAuth outside the Applause runtime', () => {
    const closure = collectStaticRuntimeClosure(graph, discordOAuthRoutes);
    const violations = [...closure.files]
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => applauseServerRoots.some((root) => file.startsWith(root)))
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
  it('routes private business APIs through the configured request admission', () => {
    const apiRoot = workshopAppRoot + 'workshop/api/';
    // Registry owns Cookie/DPoP admission. Session inspection, monitoring,
    // machine maintenance and retired configurations do not use actor admission.
    const separatelyOwned = new Set(['registry', 'auth', 'healthz', 'readyz', 'internal', 'configurations']);
    const routes = [...graph.nodes.keys()]
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => file.startsWith(apiRoot) && file.endsWith('/route.ts')
        && !separatelyOwned.has(file.slice(apiRoot.length).split('/')[0]!));
    expect(routes.length).toBeGreaterThan(0);
    const admission = path.resolve(repositoryRoot, workshopAppRoot, 'workshop/api/_lib/site-rate-limit.ts');
    const pageIdentity = workshopAppRoot + 'workshop/_lib/private-page-request.ts';
    const pageIdentityPath = path.resolve(repositoryRoot, pageIdentity);
    expect(routes.filter((route) => {
      const { files } = collectStaticRuntimeClosure(graph, [route]);
      return !files.has(admission) || files.has(pageIdentityPath);
    })).toEqual([]);
    expect(collectStaticRuntimeClosure(graph, [pageIdentity]).files.has(admission)).toBe(false);
  });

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
    const entry = 'packages/domain/src/tavern/character-regex-contract.ts';
    const files = runtimeFiles(graph, entry);
    expect(files.every((file) => file === path.join(repositoryRoot, entry)
      || file.startsWith(path.join(repositoryRoot, 'packages/content/src/versioning/')))).toBe(true);
    const externalImports = files.flatMap((file) => graph.nodes.get(file)!.imports)
      .filter((edge) => !edge.typeOnly && !edge.to)
      .map((edge) => edge.specifier);
    expect(externalImports).toEqual([]);
  });
});
