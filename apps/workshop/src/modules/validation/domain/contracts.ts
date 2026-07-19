import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  normalizedPrivateImageMetadataSchemaV1,
} from '@/modules/assets/domain';
import {
  assetIdSchema,
  authoringDraftEnvelopeSchemaV1,
  dlcPackageSchemaV1,
  labelSchema,
  modPackageSchemaV1,
  normalizedTextSchema,
  packageVersionSchema,
  sha256Schema,
  validationFindingSchemaV1,
  validationLocatorSchemaV1,
} from '@/modules/content/domain';
import { trustedCatalogSnapshotDataSchemaV1 } from '@/modules/resolution/domain';

export const ValidationSnapshotSchemaVersion = 1 as const;
export const ValidationRulesetManifestSchemaVersion = 1 as const;
export const ValidationRulesetDescriptorSchemaVersion = 1 as const;
export const ValidationExecutionReportSchemaVersion = 1 as const;
export const MAX_VALIDATION_REPORT_FINDINGS = 4_096;
export const validationRunIdSchema = z.uuidv7();

export const validationRuleIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u);

export const validationRuleVersionSchema = z.string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9._-]*$/u);

export const validationRulesetVersionSchema = validationRuleVersionSchema;
export const validationSeveritySchema = z.enum(['error', 'warning', 'info']);
export const validationRuleTargetSchema = z.enum([
  'snapshot',
  'package',
  'version',
  'entries',
  'relations',
  'resources',
  'archive',
]);

const blobEnvironmentSchema = z.enum(['preview', 'production']);
const normalizedImageMetadataShape = normalizedPrivateImageMetadataSchemaV1.shape;

const privateAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('draft_private'),
  environment: blobEnvironmentSchema,
  privateObjectId: z.uuidv7(),
  ...normalizedImageMetadataShape,
});

const inheritedAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('inherited_release'),
  environment: blobEnvironmentSchema,
  releaseId: z.uuidv7(),
  assetId: assetIdSchema,
  ...normalizedImageMetadataShape,
});

export const validationAssetSourceSchemaV1 = z.discriminatedUnion('kind', [
  privateAssetSourceSchemaV1,
  inheritedAssetSourceSchemaV1,
]).superRefine((source, context) => {
  if (source.blobId !== `sha256:${source.sha256}`) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'Frozen asset blobId must be derived from its SHA-256',
    });
  }
});

const packageIdSchemaV1 = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);

export const validationSnapshotDataSchemaV1 = z.strictObject({
  packageRecordId: z.uuidv7(),
  packageId: packageIdSchemaV1,
  packageType: z.enum(['dlc', 'mod']),
  workItemId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.number().int().nonnegative().safe(),
  sourceDraftHash: sha256Schema,
  baseRelease: z.strictObject({
    releaseId: z.uuidv7(),
    version: packageVersionSchema,
  }).nullable(),
  draft: authoringDraftEnvelopeSchemaV1,
  assetSources: z.record(assetIdSchema, validationAssetSourceSchemaV1),
  catalogHash: sha256Schema,
  trustedCatalog: z.strictObject({
    schemaVersion: z.literal(1),
    data: trustedCatalogSnapshotDataSchemaV1,
  }),
}).superRefine((snapshot, context) => {
  if (!snapshot.packageId.startsWith(`${snapshot.packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Package type must match the frozen package ID namespace',
    });
  }

  const draftAssetIds = Object.keys(snapshot.draft.data.assets);
  const sourceAssetIds = Object.keys(snapshot.assetSources);
  const draftAssetIdSet = new Set(draftAssetIds);
  if (
    draftAssetIds.length !== sourceAssetIds.length
    || sourceAssetIds.some((assetId) => !draftAssetIdSet.has(assetId))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['assetSources'],
      message: 'Frozen asset sources must exactly cover the Draft asset mapping',
    });
  }

  for (const [assetId, asset] of Object.entries(snapshot.draft.data.assets)) {
    const source = snapshot.assetSources[assetId];
    if (!source) continue;
    if (source.blobId !== asset.blobId || source.kind !== asset.source.kind) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId],
        message: 'Frozen asset source must match the Draft source binding',
      });
    }
    if (
      source.kind === 'draft_private'
      && asset.source.kind === 'draft_private'
      && source.privateObjectId !== asset.source.privateObjectId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId, 'privateObjectId'],
        message: 'Frozen private object must match the Draft source binding',
      });
    }
    if (
      source.kind === 'inherited_release'
      && asset.source.kind === 'inherited_release'
      && (
        source.releaseId !== asset.source.releaseId
        || source.assetId !== asset.source.assetId
        || source.assetId !== assetId
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId],
        message: 'Frozen inherited release evidence must match the Draft source binding',
      });
    }
    if (
      source.kind === 'inherited_release'
      && (
        snapshot.baseRelease === null
        || source.releaseId !== snapshot.baseRelease.releaseId
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId, 'releaseId'],
        message: 'Inherited asset evidence must come from the Draft base release',
      });
    }
  }
});

export const validationSnapshotEnvelopeSchemaV1 = createEnvelopeSchema(
  ValidationSnapshotSchemaVersion,
  validationSnapshotDataSchemaV1,
).strict();

export const validationSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: ValidationSnapshotSchemaVersion,
  dataSchema: validationSnapshotDataSchemaV1,
  persistedSchema: validationSnapshotEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const validationRuleDescriptorSchemaV1 = z.strictObject({
  ordinal: z.number().int().nonnegative().safe(),
  ruleId: validationRuleIdSchema,
  ruleVersion: validationRuleVersionSchema,
  definitionHash: sha256Schema,
  severity: validationSeveritySchema,
  target: validationRuleTargetSchema,
});

const validationRulesetRulesSchemaV1 = z.array(validationRuleDescriptorSchemaV1)
  .min(1)
  .superRefine((rules, context) => {
    const ruleIds = new Set<string>();
    rules.forEach((rule, index) => {
      if (rule.ordinal !== index) {
        context.addIssue({
          code: 'custom',
          path: [index, 'ordinal'],
          message: 'Ruleset ordinals must be contiguous and match rule order',
        });
      }
      if (ruleIds.has(rule.ruleId)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'ruleId'],
          message: 'A ruleset cannot register the same ruleId more than once',
        });
      }
      ruleIds.add(rule.ruleId);
    });
  });

export const validationRulesetManifestDataSchemaV1 = z.strictObject({
  rulesetVersion: validationRulesetVersionSchema,
  rules: validationRulesetRulesSchemaV1,
});

export const validationRulesetManifestEnvelopeSchemaV1 = createEnvelopeSchema(
  ValidationRulesetManifestSchemaVersion,
  validationRulesetManifestDataSchemaV1,
).strict();

export const validationRulesetManifestCodec = createVersionedEnvelopeCodec({
  schemaVersion: ValidationRulesetManifestSchemaVersion,
  dataSchema: validationRulesetManifestDataSchemaV1,
  persistedSchema: validationRulesetManifestEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const validationRulesetDescriptorSchemaV1 = z.strictObject({
  rulesetVersion: validationRulesetVersionSchema,
  manifestHash: sha256Schema,
  rules: validationRulesetRulesSchemaV1,
});

export const validationRulesetDescriptorEnvelopeSchemaV1 = createEnvelopeSchema(
  ValidationRulesetDescriptorSchemaVersion,
  validationRulesetDescriptorSchemaV1,
).strict();

export const validationRulesetDescriptorCodec = createVersionedEnvelopeCodec({
  schemaVersion: ValidationRulesetDescriptorSchemaVersion,
  dataSchema: validationRulesetDescriptorSchemaV1,
  persistedSchema: validationRulesetDescriptorEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const validationRuleFindingSchemaV1 = z.strictObject({
  code: z.string().regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u),
  message: normalizedTextSchema.min(1).max(1_000),
  locator: validationLocatorSchemaV1,
  relatedLocators: z.array(validationLocatorSchemaV1).max(32).default([]),
});

export const WorkshopValidationProtocolSchemaVersion = 1 as const;

const draftValidationAddressSchemaV1 = z.strictObject({
  draftId: z.uuidv7(),
  expectedRevision: z.number().int().nonnegative().safe(),
});

export const validateDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  draftValidationAddressSchemaV1,
).strict();

export const submitDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  draftValidationAddressSchemaV1,
).strict();

const validationRunAddressSchemaV1 = z.strictObject({
  validationRunId: validationRunIdSchema,
});

export const getValidationRunCommandSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  validationRunAddressSchemaV1,
).strict();

export const validationRunStatusSchemaV1 = z.enum([
  'queued',
  'running',
  'completed',
  'failed',
]);

export const validationRunStaleReasonSchemaV1 = z.enum([
  'revision_changed',
  'ruleset_changed',
  'catalog_changed',
  'workflow_not_editable',
]);

const validationRunStaleReasonsSchemaV1 = z.array(validationRunStaleReasonSchemaV1)
  .max(4)
  .superRefine((reasons, context) => {
    if (new Set(reasons).size !== reasons.length) {
      context.addIssue({
        code: 'custom',
        message: 'Run stale reasons must be unique',
      });
    }
  });

export const validationInfrastructureFailureSchemaV1 = z.strictObject({
  code: z.enum([
    'runner_input_invalid',
    'ruleset_integrity_failed',
    'rule_execution_failed',
    'rule_execution_timed_out',
  ]),
  message: labelSchema.max(512),
  retryable: z.boolean(),
  failedRuleId: validationRuleIdSchema.optional(),
});

export const validationFindingSummarySchemaV1 = z.strictObject({
  errorCount: z.number().int().nonnegative().safe(),
  warningCount: z.number().int().nonnegative().safe(),
  infoCount: z.number().int().nonnegative().safe(),
  gate: z.enum(['passed', 'blocked']),
});

const validationExecutionReportBaseShape = {
  validationRunId: validationRunIdSchema,
  snapshotId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.number().int().nonnegative().safe(),
  sourceDraftHash: sha256Schema,
  snapshotHash: sha256Schema,
  catalogHash: sha256Schema,
  rulesetVersion: validationRulesetVersionSchema,
  rulesetManifestHash: sha256Schema,
} as const;

export const completedValidationExecutionReportSchemaV1 = z.strictObject({
  ...validationExecutionReportBaseShape,
  status: z.literal('completed'),
  findings: z.array(validationFindingSchemaV1).max(MAX_VALIDATION_REPORT_FINDINGS),
  summary: validationFindingSummarySchemaV1,
}).superRefine(({ findings, summary }, context) => {
  const counts = { error: 0, warning: 0, info: 0 };
  findings.forEach(({ severity }) => { counts[severity] += 1; });
  if (
    summary.errorCount !== counts.error
    || summary.warningCount !== counts.warning
    || summary.infoCount !== counts.info
  ) {
    context.addIssue({
      code: 'custom',
      path: ['summary'],
      message: 'Finding summary must exactly match the immutable report findings',
    });
  }
  const expectedGate = counts.error === 0 ? 'passed' : 'blocked';
  if (summary.gate !== expectedGate) {
    context.addIssue({
      code: 'custom',
      path: ['summary', 'gate'],
      message: 'Submission gate must be derived from error findings',
    });
  }
});

export const failedValidationExecutionReportSchemaV1 = z.strictObject({
  ...validationExecutionReportBaseShape,
  status: z.literal('failed'),
  failure: validationInfrastructureFailureSchemaV1,
});

export const validationExecutionReportDataSchemaV1 = z.union([
  completedValidationExecutionReportSchemaV1,
  failedValidationExecutionReportSchemaV1,
]);

export const validationExecutionReportEnvelopeSchemaV1 = createEnvelopeSchema(
  ValidationExecutionReportSchemaVersion,
  validationExecutionReportDataSchemaV1,
).strict();

export const validationExecutionReportCodec = createVersionedEnvelopeCodec({
  schemaVersion: ValidationExecutionReportSchemaVersion,
  dataSchema: validationExecutionReportDataSchemaV1,
  persistedSchema: validationExecutionReportEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const validationRunReadIdentityShape = {
  validationRunId: validationRunIdSchema,
  snapshotId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.number().int().nonnegative().safe(),
  snapshotHash: sha256Schema,
  catalogHash: sha256Schema,
  rulesetVersion: validationRulesetVersionSchema,
  rulesetManifestHash: sha256Schema,
  staleReasons: validationRunStaleReasonsSchemaV1,
  isStale: z.boolean(),
} as const;

export const validationRunReadModelSchemaV1 = z.discriminatedUnion('status', [
  z.strictObject({
    ...validationRunReadIdentityShape,
    status: z.literal('queued'),
    queuedAt: z.iso.datetime({ offset: true }),
    canSubmit: z.literal(false),
  }),
  z.strictObject({
    ...validationRunReadIdentityShape,
    status: z.literal('running'),
    queuedAt: z.iso.datetime({ offset: true }),
    startedAt: z.iso.datetime({ offset: true }),
    canSubmit: z.literal(false),
  }),
  z.strictObject({
    ...validationRunReadIdentityShape,
    status: z.literal('completed'),
    queuedAt: z.iso.datetime({ offset: true }),
    startedAt: z.iso.datetime({ offset: true }),
    completedAt: z.iso.datetime({ offset: true }),
    report: completedValidationExecutionReportSchemaV1,
    canSubmit: z.boolean(),
  }),
  z.strictObject({
    ...validationRunReadIdentityShape,
    status: z.literal('failed'),
    queuedAt: z.iso.datetime({ offset: true }),
    startedAt: z.iso.datetime({ offset: true }),
    failedAt: z.iso.datetime({ offset: true }),
    report: failedValidationExecutionReportSchemaV1,
    canSubmit: z.literal(false),
  }),
]).superRefine((run, context) => {
  if (run.isStale !== (run.staleReasons.length > 0)) {
    context.addIssue({
      code: 'custom',
      path: ['isStale'],
      message: 'Run staleness must be derived from stable stale reasons',
    });
  }
  if (run.status === 'queued' || run.status === 'running') return;
  const reportIdentityMatches = run.report.validationRunId === run.validationRunId
    && run.report.snapshotId === run.snapshotId
    && run.report.draftId === run.draftId
    && run.report.revision === run.revision
    && run.report.snapshotHash === run.snapshotHash
    && run.report.catalogHash === run.catalogHash
    && run.report.rulesetVersion === run.rulesetVersion
    && run.report.rulesetManifestHash === run.rulesetManifestHash;
  if (!reportIdentityMatches) {
    context.addIssue({
      code: 'custom',
      path: ['report'],
      message: 'Run report must match the persisted run identity tuple',
    });
  }
  if (run.status === 'completed') {
    const expected = run.report.summary.gate === 'passed' && !run.isStale;
    if (run.canSubmit !== expected) {
      context.addIssue({
        code: 'custom',
        path: ['canSubmit'],
        message: 'Submission eligibility must come from a current completed report',
      });
    }
  }
});

export const validationRunResponseSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  validationRunReadModelSchemaV1,
).strict();

export const submittedVersionSchemaV1 = z.strictObject({
  submissionId: z.uuidv7(),
  packageRecordId: z.uuidv7(),
  packageId: packageIdSchemaV1,
  workItemId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.number().int().nonnegative().safe(),
  validationRunId: validationRunIdSchema,
  snapshotHash: sha256Schema,
  catalogHash: sha256Schema,
  rulesetVersion: validationRulesetVersionSchema,
  rulesetManifestHash: sha256Schema,
  reportHash: sha256Schema,
  contentHash: sha256Schema,
  version: packageVersionSchema,
  workItemStatus: z.literal('awaiting_review'),
  submittedAt: z.iso.datetime({ offset: true }),
  changed: z.boolean(),
});

export const passingValidationExecutionReportSchemaV1 =
  completedValidationExecutionReportSchemaV1.refine(
    (report) => report.summary.gate === 'passed',
    {
      path: ['summary', 'gate'],
      message: 'A submitted version must be backed by a passing report',
    },
  );

export const blockedValidationExecutionReportSchemaV1 =
  completedValidationExecutionReportSchemaV1.refine(
    (report) => report.summary.gate === 'blocked',
    {
      path: ['summary', 'gate'],
      message: 'A blocked submission outcome must contain a blocked report',
    },
  );

export const pendingValidationRunReadModelSchemaV1 =
  validationRunReadModelSchemaV1.refine(
    (run) => (
      (run.status === 'queued' || run.status === 'running')
      && !run.isStale
    ),
    {
      path: ['status'],
      message: 'A pending submission outcome must contain a current queued or running run',
    },
  );

export const submitDraftOutcomeSchemaV1 = z.discriminatedUnion('outcome', [
  z.strictObject({
    outcome: z.literal('submitted'),
    submission: submittedVersionSchemaV1,
    report: passingValidationExecutionReportSchemaV1,
  }).superRefine(({ submission, report }, context) => {
    const identityMatches = submission.validationRunId === report.validationRunId
      && submission.draftId === report.draftId
      && submission.revision === report.revision
      && submission.snapshotHash === report.snapshotHash
      && submission.catalogHash === report.catalogHash
      && submission.rulesetVersion === report.rulesetVersion
      && submission.rulesetManifestHash === report.rulesetManifestHash;
    if (!identityMatches) {
      context.addIssue({
        code: 'custom',
        path: ['report'],
        message: 'Submission and report must share the immutable validation identity',
      });
    }
  }),
  z.strictObject({
    outcome: z.literal('validation_blocked'),
    report: blockedValidationExecutionReportSchemaV1,
  }),
  z.strictObject({
    outcome: z.literal('validation_failed'),
    report: failedValidationExecutionReportSchemaV1,
  }),
  z.strictObject({
    outcome: z.literal('validation_pending'),
    run: pendingValidationRunReadModelSchemaV1,
  }),
]);

export const submitDraftResponseSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  submitDraftOutcomeSchemaV1,
).strict();

export const workshopValidationErrorCodeSchema = z.enum([
  'DRAFT_NOT_FOUND',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
  'VALIDATION_RUN_NOT_FOUND',
  'SOURCE_BINDING_INVALID',
  'INHERITED_SOURCE_UNAVAILABLE',
  'CATALOG_SNAPSHOT_FAILED',
  'VALIDATION_INFRASTRUCTURE_FAILED',
  'VALIDATION_BLOCKED',
  'VALIDATION_RUN_STALE',
  'SUBMISSION_CONFLICT',
]);

export class WorkshopValidationError extends Error {
  constructor(
    readonly code: z.infer<typeof workshopValidationErrorCodeSchema>,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopValidationError';
  }
}

export type ValidationAssetSourceV1 = z.infer<typeof validationAssetSourceSchemaV1>;
export type ValidationSnapshotDataV1 = z.infer<typeof validationSnapshotDataSchemaV1>;
export type ValidationRuleDescriptorV1 = z.infer<typeof validationRuleDescriptorSchemaV1>;
export type ValidateDraftCommandV1 = z.infer<typeof validateDraftCommandSchemaV1>;
export type SubmitDraftCommandV1 = z.infer<typeof submitDraftCommandSchemaV1>;
export type GetValidationRunCommandV1 = z.infer<
  typeof getValidationRunCommandSchemaV1
>;
export type ValidationRulesetManifestDataV1 = z.infer<
  typeof validationRulesetManifestDataSchemaV1
>;
export type ValidationRulesetDescriptorV1 = z.infer<
  typeof validationRulesetDescriptorSchemaV1
>;
export type ValidationRuleFindingV1 = z.infer<typeof validationRuleFindingSchemaV1>;
export type ValidationInfrastructureFailureV1 = z.infer<
  typeof validationInfrastructureFailureSchemaV1
>;
export type ValidationExecutionReportDataV1 = z.infer<
  typeof validationExecutionReportDataSchemaV1
>;
export type ValidationRunReadModelV1 = z.infer<typeof validationRunReadModelSchemaV1>;
export type SubmittedVersionV1 = z.infer<typeof submittedVersionSchemaV1>;
export type SubmitDraftOutcomeV1 = z.infer<typeof submitDraftOutcomeSchemaV1>;
export type WorkshopValidationErrorCode = z.infer<
  typeof workshopValidationErrorCodeSchema
>;
