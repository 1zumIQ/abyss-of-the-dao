import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { sha256Schema, packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { validationFindingSchemaV1 } from '@daoyuan/rules/findings';
import { ruleVersionSchema } from '@daoyuan/rule-engine/engine';

export const ValidationExecutionReportSchemaVersion = 1 as const;
export const MAX_VALIDATION_REPORT_FINDINGS = 4_096;
export const validationRunIdSchema = z.uuidv7();

const validationRuleIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u);

const validationRuleVersionSchema = ruleVersionSchema;

export const validationRulesetVersionSchema = validationRuleVersionSchema;

/** The snapshot row's own lineage columns, of which the envelope carries a copy. */
export type ValidationSnapshotRelationalLineage = Readonly<{
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  revision: number;
  sourceDraftHash: string;
}>;

/** Whether a snapshot envelope's identity copies equal its own row's lineage. */
export function validationSnapshotMatchesRowLineage(
  identity: ValidationSnapshotRelationalLineage,
  lineage: ValidationSnapshotRelationalLineage,
): boolean {
  return identity.packageRecordId === lineage.packageRecordId
    && identity.workItemId === lineage.workItemId
    && identity.draftId === lineage.draftId
    && identity.revision === lineage.revision
    && identity.sourceDraftHash === lineage.sourceDraftHash;
}

export const WorkshopValidationProtocolSchemaVersion = 1 as const;

const draftValidationAddressSchemaV1 = z.object({
  draftId: z.uuidv7(),
  expectedRevision: z.number().int().nonnegative().safe(),
});

export const validateDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  draftValidationAddressSchemaV1,
);

export const submitDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  draftValidationAddressSchemaV1,
);

const validationRunAddressSchemaV1 = z.object({
  validationRunId: validationRunIdSchema,
});

export const getValidationRunCommandSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  validationRunAddressSchemaV1,
);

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
    'workflow_start_failed',
    'runner_input_invalid',
    'ruleset_integrity_failed',
    'rule_execution_failed',
    'rule_execution_timed_out',
  ]),
  message: workshopNormalizedLabelSchema.max(512),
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
} as const;

export const completedValidationExecutionReportSchemaV1 = z.object({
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

export const failedValidationExecutionReportSchemaV1 = z.object({
  ...validationExecutionReportBaseShape,
  status: z.literal('failed'),
  failure: validationInfrastructureFailureSchemaV1,
});

const reportStatuses = [completedValidationExecutionReportSchemaV1, failedValidationExecutionReportSchemaV1] as const;
const taggedReport = z.discriminatedUnion('status', reportStatuses);
const reportDiagnostics = z.union(reportStatuses);
export const validationExecutionReportDataSchemaV1 = z.unknown().transform((input, context) => {
  const parsed = taggedReport.safeParse(input);
  if (parsed.success) return parsed.data;
  const original = reportDiagnostics.safeParse(input);
  if (original.success) return original.data;
  for (const issue of original.error.issues) context.addIssue({ ...issue, path: issue.path });
  return z.NEVER;
});

export const validationExecutionReportCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ValidationExecutionReportSchemaVersion,
  dataSchema: validationExecutionReportDataSchemaV1,
});
export const validationExecutionReportEnvelopeSchemaV1 = validationExecutionReportCodec.currentSchema;

const validationRunReadIdentityShape = {
  validationRunId: validationRunIdSchema,
  snapshotId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.number().int().nonnegative().safe(),
  snapshotHash: sha256Schema,
  catalogHash: sha256Schema,
  rulesetVersion: validationRulesetVersionSchema,
  staleReasons: validationRunStaleReasonsSchemaV1,
  isStale: z.boolean(),
} as const;

export const validationRunReadModelSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    ...validationRunReadIdentityShape,
    status: z.literal('queued'),
    queuedAt: z.iso.datetime({ offset: true }),
    canSubmit: z.literal(false),
  }),
  z.object({
    ...validationRunReadIdentityShape,
    status: z.literal('running'),
    queuedAt: z.iso.datetime({ offset: true }),
    startedAt: z.iso.datetime({ offset: true }),
    canSubmit: z.literal(false),
  }),
  z.object({
    ...validationRunReadIdentityShape,
    status: z.literal('completed'),
    queuedAt: z.iso.datetime({ offset: true }),
    startedAt: z.iso.datetime({ offset: true }),
    completedAt: z.iso.datetime({ offset: true }),
    report: completedValidationExecutionReportSchemaV1,
    canSubmit: z.boolean(),
  }),
  z.object({
    ...validationRunReadIdentityShape,
    status: z.literal('failed'),
    queuedAt: z.iso.datetime({ offset: true }),
    startedAt: z.iso.datetime({ offset: true }).nullable(),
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
    && run.report.rulesetVersion === run.rulesetVersion;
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
    return;
  }
  const workflowStartFailed = run.report.failure.code === 'workflow_start_failed';
  if (workflowStartFailed === (run.startedAt !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['startedAt'],
      message: workflowStartFailed
        ? 'A Workflow start failure cannot have an execution start time'
        : 'An execution failure requires its execution start time',
    });
  }
});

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

const blockedValidationExecutionReportSchemaV1 =
  completedValidationExecutionReportSchemaV1.refine(
    (report) => report.summary.gate === 'blocked',
    {
      path: ['summary', 'gate'],
      message: 'A blocked submission outcome must contain a blocked report',
    },
  );

const pendingValidationRunReadModelSchemaV1 =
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
  z.object({
    outcome: z.literal('submitted'),
    submission: submittedVersionSchemaV1,
    report: passingValidationExecutionReportSchemaV1,
  }).superRefine(({ submission, report }, context) => {
    const identityMatches = submission.validationRunId === report.validationRunId
      && submission.draftId === report.draftId
      && submission.revision === report.revision
      && submission.snapshotHash === report.snapshotHash
      && submission.catalogHash === report.catalogHash
      && submission.rulesetVersion === report.rulesetVersion;
    if (!identityMatches) {
      context.addIssue({
        code: 'custom',
        path: ['report'],
        message: 'Submission and report must share the immutable validation identity',
      });
    }
  }),
  z.object({
    outcome: z.literal('validation_blocked'),
    report: blockedValidationExecutionReportSchemaV1,
  }),
  z.object({
    outcome: z.literal('validation_failed'),
    report: failedValidationExecutionReportSchemaV1,
  }),
  z.object({
    outcome: z.literal('validation_pending'),
    run: pendingValidationRunReadModelSchemaV1,
  }),
]);

export const workshopValidationErrorCodeSchema = z.enum([
  'DRAFT_NOT_FOUND',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
  'VALIDATION_RUN_NOT_FOUND',
  'SOURCE_BINDING_INVALID',
  'INHERITED_SOURCE_UNAVAILABLE',
  'CATALOG_SNAPSHOT_FAILED',
  'VALIDATION_INFRASTRUCTURE_FAILED',
  'VALIDATION_RATE_LIMITED',
  'VALIDATION_CAPACITY_EXCEEDED',
  'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED',
  'VALIDATION_BLOCKED',
  'VALIDATION_RUN_STALE',
  'SUBMISSION_CONFLICT',
  'MUTABLE_DRAFT_QUOTA_EXCEEDED',
]);

const expectedValidationRejections = new Set<WorkshopValidationErrorCode>([
  'DRAFT_NOT_EDITABLE', 'VALIDATION_RUN_NOT_FOUND',
  'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED',
  'VALIDATION_BLOCKED', 'VALIDATION_RUN_STALE', 'MUTABLE_DRAFT_QUOTA_EXCEEDED',
]);

export class WorkshopValidationError extends Error {
  constructor(
    readonly code: z.infer<typeof workshopValidationErrorCodeSchema>,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopValidationError';
    if (expectedValidationRejections.has(code)) markExpectedRejection(this);
  }
}

export type ValidateDraftCommandV1 = z.infer<typeof validateDraftCommandSchemaV1>;
export type SubmitDraftCommandV1 = z.infer<typeof submitDraftCommandSchemaV1>;
export type ValidationInfrastructureFailureV1 = z.infer<
  typeof validationInfrastructureFailureSchemaV1
>;
export type ValidationExecutionReportDataV1 = z.infer<
  typeof validationExecutionReportDataSchemaV1
>;
type ValidationExecutionReportLineageV1 = Readonly<{
  validationRunId: string;
  snapshotId: string;
  draftId: string;
  revision: number;
  sourceDraftHash: string;
  snapshotHash: string;
  catalogHash: string;
  rulesetVersion: string;
}>;

export function validationExecutionReportMatchesLineage(
  report: ValidationExecutionReportDataV1,
  lineage: ValidationExecutionReportLineageV1,
): boolean {
  return report.validationRunId === lineage.validationRunId
    && report.snapshotId === lineage.snapshotId
    && report.draftId === lineage.draftId
    && report.revision === lineage.revision
    && report.sourceDraftHash === lineage.sourceDraftHash
    && report.snapshotHash === lineage.snapshotHash
    && report.catalogHash === lineage.catalogHash
    && report.rulesetVersion === lineage.rulesetVersion;
}
export type ValidationRunReadModelV1 = z.infer<typeof validationRunReadModelSchemaV1>;
export type SubmittedVersionV1 = z.infer<typeof submittedVersionSchemaV1>;
export type SubmitDraftOutcomeV1 = z.infer<typeof submitDraftOutcomeSchemaV1>;
export type WorkshopValidationErrorCode = z.infer<
  typeof workshopValidationErrorCodeSchema
>;

