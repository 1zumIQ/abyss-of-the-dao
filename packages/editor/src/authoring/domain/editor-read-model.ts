import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';
import {
  assetIdSchema,
  displayTextSchema,
  entryIdSchema,
  packageTitleInputSchema,
} from '@daoyuan/domain/mod-content/primitives';
import { draftEntrySchemaV1, draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { workshopAuthoringBasicValueSchemaV1 } from '@daoyuan/editor/domain/basic-value';
import { workshopDraftIdSchema } from '@daoyuan/editor/domain/contracts';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import {
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
} from '@daoyuan/editor/domain/section-size';
import {
  reviewFeedbackSchemaV1,
} from '@daoyuan/review/domain/feedback';
import {
  validationFindingSchemaV1,
} from '@daoyuan/rules/findings';
import { publicationFailureDataSchemaV1 } from '@daoyuan/publication/domain/shared';
import { releasePublicationIdSchema } from '@daoyuan/publication/domain/release-publication';
import {
  validationInfrastructureFailureSchemaV1,
  validationRunStaleReasonSchemaV1,
} from '@daoyuan/validation/domain/contracts';
import { z } from 'zod';

import { workshopAuthoringReleaseDescriptorSchemaV1, workshopAuthoringDashboardStageSchemaV1 } from './dashboard';
import {
  workshopDraftAssetPreviewTargetSchemaV1,
  workshopPackageRecordIdSchema,
  workshopPackageSlugSchema,
  workshopPackageTypeSchema,
} from './contracts';
import {
  byWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryContentSchemaAt,
  workshopEntryReferenceUnion,
  workshopEntryUnion,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import { workshopAuthoringEntryUnion } from '@daoyuan/domain/entry-content/resource';

export const WORKSHOP_EDITOR_BASIC_MAX_BYTES = 512 * 1024;
export const WORKSHOP_EDITOR_RELATIONS_MAX_BYTES = 512 * 1024;
export const WORKSHOP_EDITOR_ENTRY_MAX_BYTES = WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES;
export const WORKSHOP_EDITOR_README_MAX_BYTES = WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES;
export const WORKSHOP_EDITOR_STYLE_MAX_BYTES = WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES;
export const WORKSHOP_EDITOR_VALIDATION_FINDINGS_PAGE_SIZE = 100;

const timestampSchema = z.iso.datetime({ offset: true });
const validationRunIdSchema = z.uuidv7();
const submissionIdSchema = z.uuidv7();

export const workshopAuthoringAssetDescriptorSchemaV1 = z.strictObject({
  assetId: assetIdSchema,
  label: displayTextSchema,
  path: z.string(),
  source: z.enum(['draft_private', 'inherited_release', 'published_release']),
  mimeType: z.literal('image/webp'),
  width: z.number().int().positive().safe(),
  height: z.number().int().positive().safe(),
  byteLength: z.number().int().positive().safe(),
  previewTarget: workshopDraftAssetPreviewTargetSchemaV1,
});

const validationIdentityShapeV1 = {
  purpose: z.enum(['draft_gate', 'submission_evidence']),
  validationRunId: validationRunIdSchema,
  revision: z.number().int().nonnegative().safe(),
  rulesetVersion: z.string().min(1),
  matchesDraftRevision: z.boolean(),
  staleReasons: z.array(validationRunStaleReasonSchemaV1).max(4),
  isStale: z.boolean(),
  queuedAt: timestampSchema,
} as const;

const workshopAuthoringValidationReadModelSchemaV1 = z.discriminatedUnion('status', [
  z.strictObject({
    ...validationIdentityShapeV1,
    status: z.literal('queued'),
    canSubmit: z.literal(false),
  }),
  z.strictObject({
    ...validationIdentityShapeV1,
    status: z.literal('running'),
    startedAt: timestampSchema,
    canSubmit: z.literal(false),
  }),
  z.strictObject({
    ...validationIdentityShapeV1,
    status: z.literal('completed'),
    startedAt: timestampSchema,
    completedAt: timestampSchema,
    summary: z.strictObject({
      errorCount: z.number().int().nonnegative().safe(),
      warningCount: z.number().int().nonnegative().safe(),
      infoCount: z.number().int().nonnegative().safe(),
      gate: z.enum(['passed', 'blocked']),
    }),
    canSubmit: z.boolean(),
  }),
  z.strictObject({
    ...validationIdentityShapeV1,
    status: z.literal('failed'),
    startedAt: timestampSchema.nullable(),
    failedAt: timestampSchema,
    failure: validationInfrastructureFailureSchemaV1,
    canSubmit: z.literal(false),
  }),
]).superRefine((run, context) => {
  if (run.purpose === 'submission_evidence') {
    if (
      run.status !== 'completed'
      || (run.status === 'completed' && run.summary.gate !== 'passed')
      || !run.matchesDraftRevision
      || run.staleReasons.length > 0
      || run.isStale
      || run.canSubmit
    ) {
      context.addIssue({
        code: 'custom',
        path: ['purpose'],
        message: 'Submission validation evidence must remain immutable historical evidence',
      });
    }
    return;
  }
  if (run.isStale !== (run.staleReasons.length > 0)) {
    context.addIssue({
      code: 'custom',
      path: ['isStale'],
      message: 'Validation staleness must match its reasons',
    });
  }
  if (
    run.matchesDraftRevision
    === run.staleReasons.includes('revision_changed')
  ) {
    context.addIssue({
      code: 'custom',
      path: ['matchesDraftRevision'],
      message: 'Validation revision freshness must match its stale reason',
    });
  }
  if (
    run.status === 'completed'
    && run.canSubmit !== (run.summary.gate === 'passed' && !run.isStale)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['canSubmit'],
      message: 'Validation submission permission must match gate and freshness',
    });
  }
  if (
    run.status === 'failed'
    && ((run.failure.code === 'workflow_start_failed') === (run.startedAt !== null))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['startedAt'],
      message: run.failure.code === 'workflow_start_failed'
        ? 'A Workflow start failure cannot have an execution start time'
        : 'An execution failure requires its execution start time',
    });
  }
});

/** Browser/RSC transport root: nested findings retain their owning contracts. */
export const workshopAuthoringValidationFindingsPageSchemaV1 = z.object({
  validationRunId: validationRunIdSchema,
  findings: z.array(validationFindingSchemaV1)
    .max(WORKSHOP_EDITOR_VALIDATION_FINDINGS_PAGE_SIZE),
  total: z.number().int().nonnegative().safe(),
  nextOffset: z.number().int().nonnegative().safe().nullable(),
});

const workshopAuthoringSubmissionDescriptorSchemaV1 = z.strictObject({
  submissionId: submissionIdSchema,
  version: packageVersionSchema,
  submittedAt: timestampSchema,
});

const workshopAuthoringRejectionSchemaV1 = z.strictObject({
  reason: z.string().min(1),
  feedback: z.array(reviewFeedbackSchemaV1),
});

const workshopAuthoringPublicationSchemaV1 = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  version: packageVersionSchema,
  status: z.enum(['pending', 'running', 'failed', 'succeeded']),
  failure: publicationFailureDataSchemaV1.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

const workshopAuthoringEditorStageSchemaV1 =
  workshopAuthoringDashboardStageSchemaV1.exclude(['validating', 'removed']);

const workshopAuthoringEditorPermissionsSchemaV1 = z.strictObject({
  canEdit: z.boolean(),
  canValidate: z.boolean(),
  canSubmit: z.boolean(),
  canDeletePackage: z.boolean(),
  canCreateRejectedRevision: z.boolean(),
  canCreateNextVersion: z.boolean(),
  canViewPrivateAssets: z.boolean(),
});

export const workshopAuthoringEditorBasicSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  ...workshopAuthoringBasicValueSchemaV1.shape,
  updatedAt: timestampSchema,
});

export const workshopAuthoringEditorRelationsSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  dependencies: z.record(z.string(), z.string()),
  conflicts: z.record(z.string(), z.string()),
});

const workshopAuthoringEntrySummaryShapeV1 = {
  entryId: entryIdSchema,
  // Regex and script names or entity display names, projected without truncation.
  label: workshopContentNameSchema,
  order: z.number().int().nonnegative().safe(),
} as const;

const workshopAuthoringEntitySummarySchemaV1 = z.strictObject({
  ...workshopAuthoringEntrySummaryShapeV1,
  type: z.enum(['worldbook', 'character']),
  localId: workshopEntryContentSchemaAt(1, 'draft', 'worldbook').shape.worldbook.shape.id,
});
const workshopAuthoringRegexSummarySchemaV1 = z.strictObject({
  ...workshopAuthoringEntrySummaryShapeV1,
  type: z.literal('regex'),
  localId: workshopEntryContentSchemaAt(1, 'draft', 'regex').shape.id,
});

const workshopAuthoringEntrySummarySchemaV1 = z.discriminatedUnion('type', [
  workshopAuthoringEntitySummarySchemaV1,
  workshopAuthoringRegexSummarySchemaV1,
]);

/** Entry summaries of one entry-content version: label and local ID come from entry facts. */
function workshopAuthoringEntrySummarySchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  return workshopEntryReferenceUnion(version, (kind) => ({
    ...workshopAuthoringEntrySummaryShapeV1,
    // The platform-managed local ID of the kind (`workshopEntryLocalId`).
    localId: editorEntryKind(kind).summary.localId,
  }));
}

export const workshopAuthoringEntrySummarySchema =
  workshopAuthoringEntrySummarySchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

const workshopAuthoringEntryListSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  entries: z.array(workshopAuthoringEntrySummarySchemaV1),
});

/** V2 names its entry-content version and summarizes entries of that version. */
export const workshopAuthoringEntryListSchemaV2 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => workshopAuthoringEntryListSchemaV1.extend({
    contentVersion: z.literal(version),
    entries: z.array(workshopAuthoringEntrySummarySchemaAt(version)),
  }),
);

const workshopAuthoringEntryReadModelSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  entryId: entryIdSchema,
  entry: draftEntrySchemaV1,
});

/** V2 names its entry-content version and reads the Draft entry with it. */
export const workshopAuthoringEntryReadModelSchemaV2 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => workshopAuthoringEntryReadModelSchemaV1.extend({
    contentVersion: z.literal(version),
    entry: workshopEntryUnion(version, 'draft'),
  }),
);

/**
 * V3 reads Regex/script entries as resource references: their metadata and
 * resource identity, never their content, which `workshopAuthoringEntrySource`
 * reads on request.
 */
export const workshopAuthoringEntryReadModelSchemaV3 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => workshopAuthoringEntryReadModelSchemaV1.extend({
    contentVersion: z.literal(version),
    entry: workshopAuthoringEntryUnion(version, 'draft'),
  }),
);

/** The entry list HTTP read emits V2; shipped V1 responses stay readable as entry-content 1. */
export const WORKSHOP_AUTHORING_ENTRY_LIST_SCHEMA_VERSION = 2 as const;
/** The entry HTTP read emits V3; shipped V1/V2 responses, which hold no references, stay readable. */
export const WORKSHOP_AUTHORING_ENTRY_READ_SCHEMA_VERSION = 3 as const;

export const workshopAuthoringEntryListCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_AUTHORING_ENTRY_LIST_SCHEMA_VERSION,
  dataSchema: workshopAuthoringEntryListSchemaV2,
  persistedSchema: z.union([
    createEnvelopeSchema(1, workshopAuthoringEntryListSchemaV1),
    createEnvelopeSchema(2, workshopAuthoringEntryListSchemaV2),
  ]),
  migrate: (response) => (response.schemaVersion === 1 ? { ...response.data, contentVersion: 1 as const } : response.data),
});

/**
 * A reader decodes V1/V2 responses of an older server unchanged: their
 * Regex/script entries carry inline bodies that the reader shows read-only.
 */
const workshopAuthoringEntryReadModelDataSchema = z.union([
  workshopAuthoringEntryReadModelSchemaV3,
  workshopAuthoringEntryReadModelSchemaV2,
]);

export const workshopAuthoringEntryReadModelCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_AUTHORING_ENTRY_READ_SCHEMA_VERSION,
  dataSchema: workshopAuthoringEntryReadModelDataSchema,
  persistedSchema: z.union([
    createEnvelopeSchema(1, workshopAuthoringEntryReadModelSchemaV1),
    createEnvelopeSchema(2, workshopAuthoringEntryReadModelSchemaV2),
    createEnvelopeSchema(3, workshopAuthoringEntryReadModelSchemaV3),
  ]),
  migrate: (response) => (response.schemaVersion === 1
    ? { ...response.data, contentVersion: 1 as const }
    : response.data) as z.infer<typeof workshopAuthoringEntryReadModelDataSchema>,
});

/**
 * Readonly source of one Regex/script entry: its materialized native body,
 * the resource content with the reference metadata applied. Independent
 * lineage, v1.
 */
export const workshopAuthoringEntrySourceSchemaV1 = byWorkshopEntryContentVersion(
  (version: WorkshopEntryContentVersion) => z.object({
    draftId: workshopDraftIdSchema,
    revision: z.number().int().nonnegative().safe(),
    entryId: entryIdSchema,
    contentVersion: z.literal(version),
    entry: workshopEntryUnion(version, 'draft'),
  }),
);
export const WORKSHOP_AUTHORING_ENTRY_SOURCE_SCHEMA_VERSION = 1 as const;
export const workshopAuthoringEntrySourceCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_AUTHORING_ENTRY_SOURCE_SCHEMA_VERSION,
  dataSchema: workshopAuthoringEntrySourceSchemaV1,
  persistedSchema: createEnvelopeSchema(1, workshopAuthoringEntrySourceSchemaV1),
  migrate: (response) => response.data,
});
export type WorkshopAuthoringEntrySource = z.infer<typeof workshopAuthoringEntrySourceSchemaV1>;

export const workshopAuthoringReadmeReadModelSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  readme: z.string().nullable(),
  byteLength: z.number().int().nonnegative().safe(),
});

export const workshopAuthoringStyleListSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  styles: z.array(z.strictObject({
    path: draftStylePathSchemaV1,
    byteLength: z.number().int().nonnegative().safe(),
    order: z.number().int().nonnegative().safe(),
  })),
});

export const workshopAuthoringStyleReadModelSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  path: draftStylePathSchemaV1,
  content: z.string(),
  byteLength: z.number().int().nonnegative().safe(),
});

export const workshopAuthoringAssetsReadModelSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  assets: z.array(workshopAuthoringAssetDescriptorSchemaV1),
});

export const workshopAuthoringEditorReadModelSchemaV1 = z.object({
  package: z.strictObject({
    packageRecordId: workshopPackageRecordIdSchema,
    packageId: z.string().min(1),
    packageType: workshopPackageTypeSchema,
    slug: workshopPackageSlugSchema,
    removedAt: timestampSchema.nullable(),
  }),
  stage: workshopAuthoringEditorStageSchemaV1,
  draft: z.strictObject({
    draftId: workshopDraftIdSchema,
    revision: z.number().int().nonnegative().safe(),
    displayName: packageTitleInputSchema,
    frozen: z.boolean(),
    updatedAt: timestampSchema,
  }),
  contentSummary: z.strictObject({
    dependencyCount: z.number().int().nonnegative().safe(),
    conflictCount: z.number().int().nonnegative().safe(),
    entryCount: z.number().int().nonnegative().safe(),
    assetCount: z.number().int().nonnegative().safe(),
    styleCount: z.number().int().nonnegative().safe(),
    hasReadme: z.boolean(),
  }),
  baseRelease: workshopAuthoringReleaseDescriptorSchemaV1.nullable(),
  latestRelease: workshopAuthoringReleaseDescriptorSchemaV1.nullable(),
  validation: workshopAuthoringValidationReadModelSchemaV1.nullable(),
  submission: workshopAuthoringSubmissionDescriptorSchemaV1.nullable(),
  rejection: workshopAuthoringRejectionSchemaV1.nullable(),
  publication: workshopAuthoringPublicationSchemaV1.nullable(),
  permissions: workshopAuthoringEditorPermissionsSchemaV1,
});

export type WorkshopAuthoringAssetDescriptorV1 = z.infer<
  typeof workshopAuthoringAssetDescriptorSchemaV1
>;
export type WorkshopAuthoringValidationReadModelV1 = z.infer<
  typeof workshopAuthoringValidationReadModelSchemaV1
>;
export type WorkshopAuthoringValidationFindingsPageV1 = z.infer<
  typeof workshopAuthoringValidationFindingsPageSchemaV1
>;
export type WorkshopAuthoringEditorReadModelV1 = z.infer<
  typeof workshopAuthoringEditorReadModelSchemaV1
>;
export type WorkshopAuthoringEditorBasicV1 = z.infer<
  typeof workshopAuthoringEditorBasicSchemaV1
>;
export type WorkshopAuthoringEditorRelationsV1 = z.infer<
  typeof workshopAuthoringEditorRelationsSchemaV1
>;
export type WorkshopAuthoringEntryList = z.infer<
  typeof workshopAuthoringEntryListSchemaV2
>;
export type WorkshopAuthoringEntryReadModel = z.infer<
  typeof workshopAuthoringEntryReadModelDataSchema
>;
export type WorkshopAuthoringReadmeReadModelV1 = z.infer<
  typeof workshopAuthoringReadmeReadModelSchemaV1
>;
export type WorkshopAuthoringStyleListV1 = z.infer<
  typeof workshopAuthoringStyleListSchemaV1
>;
export type WorkshopAuthoringStyleReadModelV1 = z.infer<
  typeof workshopAuthoringStyleReadModelSchemaV1
>;
export type WorkshopAuthoringAssetsReadModelV1 = z.infer<
  typeof workshopAuthoringAssetsReadModelSchemaV1
>;

export const workshopAuthoringOpeningPresetsReadModelSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  openingPresets: openingPresetContentMapSchema,
  openingPresetOrder: z.array(entryIdSchema),
});
export type WorkshopAuthoringOpeningPresetsReadModelV1 = z.infer<typeof workshopAuthoringOpeningPresetsReadModelSchemaV1>;
