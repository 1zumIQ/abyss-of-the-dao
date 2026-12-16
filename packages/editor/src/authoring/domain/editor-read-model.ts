import { normalizedPrivateImageMetadataSchemaV1 } from '@daoyuan/domain/assets';
import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';
import {
  assetIdSchema,
  displayTextSchema,
  entryIdSchema,
  packageTitleInputSchema,
} from '@daoyuan/domain/mod-content/primitives';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import {
  packageLocalNameSchema,
  packageTypeSchemaV1,
  packageVersionSchema,
} from '@daoyuan/domain/mod-content/manifest';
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
} from '@daoyuan/validation/domain';
import { z } from 'zod';

import { workshopAuthoringReleaseDescriptorSchemaV1, workshopAuthoringDashboardStageSchemaV1 } from './dashboard';
import {
  workshopDraftAssetPreviewTargetSchemaV1,
  workshopPackageRecordIdSchema,
} from './contracts';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryReferenceUnion,
  workshopEntryUnion,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import { workshopAuthoringEntryUnion } from '@daoyuan/domain/entry-content/resource';
import { workshopEntryPatchTargetSchema } from '@daoyuan/domain/entry-patch';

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
  mimeType: normalizedPrivateImageMetadataSchemaV1.shape.mimeType,
  width: normalizedPrivateImageMetadataSchemaV1.shape.width,
  height: normalizedPrivateImageMetadataSchemaV1.shape.height,
  byteLength: normalizedPrivateImageMetadataSchemaV1.shape.byteLength,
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

const workshopAuthoringEntrySummaryShape = {
  entryId: entryIdSchema,
  // Regex and script names or entity display names, projected without truncation.
  label: workshopContentNameSchema,
  order: z.number().int().nonnegative().safe(),
} as const;

/**
 * Entry summaries of one entry-content version: an addition's label and local
 * ID come from entry facts. A replacement names its target instead; it has no
 * name, switch, local ID or ordering slot of its own, and lists after the
 * ordered entries by entry ID.
 */
function workshopAuthoringEntrySummarySchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  return workshopEntryReferenceUnion(version, (kind) => ({
    ...workshopAuthoringEntrySummaryShape,
    // The platform-managed local ID of the kind (`workshopEntryLocalId`).
    localId: editorEntryKind(kind).summary.localId,
  }), () => ({
    entryId: entryIdSchema,
    order: z.number().int().nonnegative().safe(),
    target: workshopEntryPatchTargetSchema,
  }));
}

export const workshopAuthoringEntrySummarySchema =
  workshopAuthoringEntrySummarySchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

/**
 * The list response names the entry-content version it summarizes. The server
 * projects every Draft at the current version, so a current-only response
 * admits only that version.
 */
export const workshopAuthoringEntryListSchemaV3 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  contentVersion: z.literal(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  entries: z.array(workshopAuthoringEntrySummarySchema),
});

/** Reads resource references; Regex/script bodies come from the source endpoint. */
export const workshopAuthoringEntryReadModelSchemaV4 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  entryId: entryIdSchema,
  contentVersion: z.literal(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  entry: workshopAuthoringEntryUnion(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'draft'),
});

/**
 * Current first-party entry list response. V3 lists the entries of
 * entry-content 4, which state their operation; replacements follow the
 * ordered entries. Open pages that decode V2 refresh.
 */
export const WORKSHOP_AUTHORING_ENTRY_LIST_SCHEMA_VERSION = 3 as const;
/**
 * Current first-party entry response. V4 reads entries of entry-content 4,
 * including replacements (`{ type, operation: 'replace', target, patch }`).
 */
export const WORKSHOP_AUTHORING_ENTRY_READ_SCHEMA_VERSION = 4 as const;

export const workshopAuthoringEntryListCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_AUTHORING_ENTRY_LIST_SCHEMA_VERSION,
  dataSchema: workshopAuthoringEntryListSchemaV3,
});

export const workshopAuthoringEntryReadModelCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_AUTHORING_ENTRY_READ_SCHEMA_VERSION,
  dataSchema: workshopAuthoringEntryReadModelSchemaV4,
});

/**
 * Readonly source of one Regex/script addition: its materialized native body,
 * the resource content with the reference metadata applied. Independent
 * current-only lineage: V2 reads entry-content 4, whose entries state their
 * operation; open pages that decode V1 refresh.
 */
export const workshopAuthoringEntrySourceSchemaV2 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  entryId: entryIdSchema,
  contentVersion: z.literal(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  entry: workshopEntryUnion(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'draft'),
});
export const WORKSHOP_AUTHORING_ENTRY_SOURCE_SCHEMA_VERSION = 2 as const;
export const workshopAuthoringEntrySourceCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_AUTHORING_ENTRY_SOURCE_SCHEMA_VERSION,
  dataSchema: workshopAuthoringEntrySourceSchemaV2,
});
export type WorkshopAuthoringEntrySource = z.infer<typeof workshopAuthoringEntrySourceSchemaV2>;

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
    packageType: packageTypeSchemaV1,
    slug: packageLocalNameSchema,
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
  /**
   * The latest validation run's evidence could not be read or verified. Its
   * content stays readable, but `validation` is null and nothing can be
   * submitted on its strength.
   */
  validationUnavailable: z.boolean(),
  submission: workshopAuthoringSubmissionDescriptorSchemaV1.nullable(),
  rejection: workshopAuthoringRejectionSchemaV1.nullable(),
  publication: workshopAuthoringPublicationSchemaV1.nullable(),
  permissions: workshopAuthoringEditorPermissionsSchemaV1,
}).refine((editor) => !editor.validationUnavailable || editor.validation === null, {
  path: ['validation'],
  message: 'Unavailable validation evidence carries no validation state',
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
  typeof workshopAuthoringEntryListSchemaV3
>;
export type WorkshopAuthoringEntryReadModel = z.infer<
  typeof workshopAuthoringEntryReadModelSchemaV4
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
