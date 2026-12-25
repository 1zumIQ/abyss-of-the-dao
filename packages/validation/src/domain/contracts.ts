import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { sha256Schema, packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { validationFindingSchemaV1 } from '@daoyuan/rules/findings';
import { ruleIdSchema, ruleVersionSchema } from '@daoyuan/rule-engine/engine';

export const ValidationExecutionReportSchemaVersion = 1 as const;
export const MAX_VALIDATION_REPORT_FINDINGS = 4_096;
export const validationRunIdSchema = z.uuidv7();

export const validationRulesetVersionSchema = ruleVersionSchema;

/** The snapshot row's own lineage columns, of which the envelope carries a copy. */
export type ValidationSnapshotRelationalLineage = Readonly<{
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  revision: number;
  sourceDraftHash: string;
}>;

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

export const validationRunStaleReasonSchemaV1 = z.enum([
  'revision_changed',
  'ruleset_changed',
  'catalog_changed',
  'workflow_not_editable',
]);

export type ValidationRunStaleReason = z.infer<typeof validationRunStaleReasonSchemaV1>;

/** The reasons that hold for any checked content, whether or not it can still be edited. */
export const validationCheckStaleReasonSchemaV1 = validationRunStaleReasonSchemaV1.extract([
  'ruleset_changed',
  'catalog_changed',
]);

type ValidationCheckStaleReason = z.infer<typeof validationCheckStaleReasonSchemaV1>;

/** Why a report's checks no longer hold for unchanged content; one that names no catalog never matches the current one. */
export function validationCheckStaleReasons(
  checked: Readonly<{ rulesetVersion: string; catalogHash: string | null }>,
  current: Readonly<{ rulesetVersion: string; catalogHash: string }>,
): ValidationCheckStaleReason[] {
  const reasons: ValidationCheckStaleReason[] = [];
  if (checked.rulesetVersion !== current.rulesetVersion) reasons.push('ruleset_changed');
  if (checked.catalogHash !== current.catalogHash) reasons.push('catalog_changed');
  return reasons;
}

/** Why a run no longer describes its Draft; `editable` is whether that Draft can still be submitted at all. */
export function validationRunStaleReasons(
  run: Readonly<{ revision: number; rulesetVersion: string; catalogHash: string }>,
  current: Readonly<{ revision: number; rulesetVersion: string; catalogHash: string; editable: boolean }>,
): ValidationRunStaleReason[] {
  const reasons: ValidationRunStaleReason[] = [];
  if (run.revision !== current.revision) reasons.push('revision_changed');
  reasons.push(...validationCheckStaleReasons(run, current));
  if (!current.editable) reasons.push('workflow_not_editable');
  return reasons;
}

export const validationRunStaleReasonsSchemaV1 = z.array(validationRunStaleReasonSchemaV1)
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
  failedRuleId: ruleIdSchema.optional(),
});

/** What a report says when a run passed its deadline, whichever process settles it. */
export const VALIDATION_DEADLINE_EXCEEDED_MESSAGE = 'The validation execution deadline was exceeded';

export const validationFindingSummarySchemaV1 = z.strictObject({
  errorCount: z.number().int().nonnegative().safe(),
  warningCount: z.number().int().nonnegative().safe(),
  infoCount: z.number().int().nonnegative().safe(),
  gate: z.enum(['passed', 'blocked']),
});

const validationIdentityShape = {
  validationRunId: validationRunIdSchema,
  draftId: draftValidationAddressSchemaV1.shape.draftId,
  revision: draftValidationAddressSchemaV1.shape.expectedRevision,
  snapshotHash: sha256Schema,
  catalogHash: sha256Schema,
  rulesetVersion: validationRulesetVersionSchema,
} as const;

const validationExecutionReportBaseShape = {
  ...validationIdentityShape,
  snapshotId: z.uuidv7(),
  sourceDraftHash: sha256Schema,
} as const;

type ValidationIdentity = Pick<ValidationExecutionReportDataV1, keyof typeof validationIdentityShape>;

export function matchesValidationIdentity(report: ValidationIdentity, record: ValidationIdentity): boolean {
  return report.validationRunId === record.validationRunId
    && report.draftId === record.draftId
    && report.revision === record.revision
    && report.snapshotHash === record.snapshotHash
    && report.catalogHash === record.catalogHash
    && report.rulesetVersion === record.rulesetVersion;
}

/** Only error findings block a submission. */
export function validationGateOf(errorCount: number): 'passed' | 'blocked' {
  return errorCount === 0 ? 'passed' : 'blocked';
}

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
  if (summary.gate !== validationGateOf(counts.error)) {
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

export const validationExecutionReportDataSchemaV1 = z.discriminatedUnion('status', [
  completedValidationExecutionReportSchemaV1,
  failedValidationExecutionReportSchemaV1,
]);

export const validationExecutionReportCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ValidationExecutionReportSchemaVersion,
  dataSchema: validationExecutionReportDataSchemaV1,
});
export const validationExecutionReportEnvelopeSchemaV1 = validationExecutionReportCodec.currentSchema;

export const submittedVersionSchemaV1 = z.strictObject({
  submissionId: z.uuidv7(),
  packageRecordId: z.uuidv7(),
  packageId: packageIdSchemaV1,
  workItemId: z.uuidv7(),
  ...validationIdentityShape,
  reportHash: sha256Schema,
  contentHash: sha256Schema,
  version: packageVersionSchema,
  workItemStatus: z.literal('awaiting_review'),
  submittedAt: z.iso.datetime({ offset: true }),
  changed: z.boolean(),
});

export const workshopValidationErrorCodeSchema = z.enum([
  'DRAFT_NOT_FOUND',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
  'VALIDATION_RUN_NOT_FOUND',
  'SOURCE_BINDING_INVALID',
  'CATALOG_SNAPSHOT_FAILED',
  'VALIDATION_INFRASTRUCTURE_FAILED',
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
export type CompletedValidationExecutionReportV1 = z.infer<typeof completedValidationExecutionReportSchemaV1>;
export type FailedValidationExecutionReportV1 = z.infer<typeof failedValidationExecutionReportSchemaV1>;

/** What a report says it was made from, which its run and snapshot rows must say too. */
export type ValidationExecutionReportLineageV1 = Pick<ValidationExecutionReportDataV1, keyof typeof validationExecutionReportBaseShape>;

export function validationReportLineage(
  run: Pick<ValidationExecutionReportLineageV1, 'validationRunId' | 'snapshotId' | 'rulesetVersion'>,
  snapshotHash: string,
  snapshot: Pick<ValidationExecutionReportLineageV1, 'draftId' | 'revision' | 'sourceDraftHash' | 'catalogHash'>,
): ValidationExecutionReportLineageV1 {
  return {
    validationRunId: run.validationRunId,
    snapshotId: run.snapshotId,
    draftId: snapshot.draftId,
    revision: snapshot.revision,
    sourceDraftHash: snapshot.sourceDraftHash,
    snapshotHash,
    catalogHash: snapshot.catalogHash,
    rulesetVersion: run.rulesetVersion,
  };
}

export function validationExecutionReportMatchesLineage(
  report: ValidationExecutionReportLineageV1,
  lineage: ValidationExecutionReportLineageV1,
): boolean {
  return matchesValidationIdentity(report, lineage)
    && report.snapshotId === lineage.snapshotId
    && report.sourceDraftHash === lineage.sourceDraftHash;
}

/** Whether a run row repeats its report's counts; a failed report has none. */
export function validationReportMatchesRunCounts(
  report: Pick<CompletedValidationExecutionReportV1, 'status' | 'summary'> | Pick<FailedValidationExecutionReportV1, 'status'>,
  run: Readonly<{ errorCount: number | null; warningCount: number | null; infoCount: number | null }>,
): boolean {
  const counts = report.status === 'completed' ? report.summary : null;
  return run.errorCount === (counts?.errorCount ?? null)
    && run.warningCount === (counts?.warningCount ?? null)
    && run.infoCount === (counts?.infoCount ?? null);
}

type ValidationRunReadIdentity = Pick<ValidationExecutionReportLineageV1, keyof typeof validationIdentityShape | 'snapshotId'>
  & Readonly<{ staleReasons: ValidationRunStaleReason[]; isStale: boolean; queuedAt: string }>;

/** A run as its author's requests read it, projected from a verified row. */
export type ValidationRunReadModelV1 = ValidationRunReadIdentity & (
  | Readonly<{ status: 'queued'; canSubmit: false }>
  | Readonly<{ status: 'running'; startedAt: string; canSubmit: false }>
  | Readonly<{
      status: 'completed';
      startedAt: string;
      completedAt: string;
      report: CompletedValidationExecutionReportV1;
      canSubmit: boolean;
    }>
  | Readonly<{
      status: 'failed';
      /** Null when the Workflow never started. */
      startedAt: string | null;
      failedAt: string;
      report: FailedValidationExecutionReportV1;
      canSubmit: false;
    }>
);
export type SubmittedVersionV1 = z.infer<typeof submittedVersionSchemaV1>;
export type SubmitDraftOutcomeV1 =
  | Readonly<{ outcome: 'submitted'; submission: SubmittedVersionV1; report: CompletedValidationExecutionReportV1 }>
  | Readonly<{ outcome: 'validation_blocked'; report: CompletedValidationExecutionReportV1 }>
  | Readonly<{ outcome: 'validation_failed'; report: FailedValidationExecutionReportV1 }>
  | Readonly<{ outcome: 'validation_pending'; run: Extract<ValidationRunReadModelV1, { status: 'queued' | 'running' }> }>;
export type WorkshopValidationErrorCode = z.infer<
  typeof workshopValidationErrorCodeSchema
>;

