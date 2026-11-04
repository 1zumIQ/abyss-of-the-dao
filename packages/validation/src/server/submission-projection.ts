import 'server-only';

import {
  projectStoredValidationSnapshotToSubmissionContent,
  storedSubmissionContentDataSchema,
  type StoredSubmissionContentData,
  type SubmissionProjectionIssue,
} from '@daoyuan/domain/submission/content';
import {
  validationExecutionReportMatchesLineage,
  validationExecutionReportDataSchemaV1,
  type ValidationExecutionReportDataV1,
} from '@daoyuan/validation/domain';
import {
  type ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import {
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import { compareBinaryText } from '@daoyuan/domain/resolution';

import {
  encodeSubmissionContent,
} from './canonical';
import { analyzeSnapshotResourceReferences } from '@daoyuan/rules/submission/resource-analysis';

type ValidatedSubmissionContentProjection =
  | Readonly<{ success: true; data: StoredSubmissionContentData }>
  | Readonly<{
    success: false;
    schemaIssues: readonly SubmissionProjectionIssue[];
    resourceFindings: readonly ValidationRuleFindingV1[];
  }>;

/**
 * Produces the immutable submission candidate from the exact validated
 * snapshot. Unused assets are intentionally omitted; source evidence for every
 * included asset remains frozen for review and publication. Regex/script
 * entries stay references to the objects validation read, so the candidate is
 * produced and re-verified without fetching any resource.
 */
export function projectValidatedSnapshotToSubmissionContent(
  snapshot: StoredValidationSnapshotData,
): ValidatedSubmissionContentProjection {
  const projection = projectStoredValidationSnapshotToSubmissionContent(snapshot);
  const resources = analyzeSnapshotResourceReferences(snapshot);
  if (!projection.success || !resources.complete || resources.findings.length > 0) {
    return Object.freeze({
      success: false,
      schemaIssues: projection.success ? [] : projection.issues,
      resourceFindings: resources.findings,
    });
  }

  const assets = Object.fromEntries(Object.entries(projection.data.assets)
    .filter(([assetId]) => resources.referencedAssetIds.has(assetId)));
  return Object.freeze({
    success: true,
    data: storedSubmissionContentDataSchema.parse({ ...projection.data, assets }),
  });
}

type EncodedValidatedSubmissionCandidate =
  | Readonly<{
      success: true;
      data: StoredSubmissionContentData;
      envelope: ReturnType<typeof encodeSubmissionContent>['envelope'];
      canonicalJson: string;
      contentHash: string;
      payloadBytes: number;
      assetIds: readonly string[];
    }>
  | Readonly<{
      success: false;
      reason:
        | 'validation_report_invalid'
        | 'validation_not_passed'
        | 'validation_identity_mismatch'
        | 'content_projection_failed';
      schemaIssues: readonly SubmissionProjectionIssue[];
      resourceFindings: readonly ValidationRuleFindingV1[];
    }>;

/**
 * Builds the immutable candidate from a passing report for the same snapshot.
 * Finalization persists it; submission reads compare stored content against
 * this projection.
 */
export function encodeValidatedSnapshotSubmissionCandidate(input: Readonly<{
  validationRunId: string;
  snapshotId: string;
  snapshotHash: string;
  rulesetVersion: string;
  snapshot: StoredValidationSnapshotData;
  report: ValidationExecutionReportDataV1;
}>): EncodedValidatedSubmissionCandidate {
  const parsedReport = validationExecutionReportDataSchemaV1.safeParse(input.report);
  if (!parsedReport.success) {
    return Object.freeze({
      success: false,
      reason: 'validation_report_invalid',
      schemaIssues: [],
      resourceFindings: [],
    });
  }
  const report = parsedReport.data;
  if (
    report.status !== 'completed'
    || report.summary.gate !== 'passed'
  ) {
    return Object.freeze({
      success: false,
      reason: 'validation_not_passed',
      schemaIssues: [],
      resourceFindings: [],
    });
  }

  if (!validationExecutionReportMatchesLineage(report, {
    validationRunId: input.validationRunId,
    snapshotId: input.snapshotId,
    draftId: input.snapshot.draftId,
    revision: input.snapshot.revision,
    sourceDraftHash: input.snapshot.sourceDraftHash,
    snapshotHash: input.snapshotHash,
    catalogHash: input.snapshot.catalogHash,
    rulesetVersion: input.rulesetVersion,
  })) {
    return Object.freeze({
      success: false,
      reason: 'validation_identity_mismatch',
      schemaIssues: [],
      resourceFindings: [],
    });
  }

  const projection = projectValidatedSnapshotToSubmissionContent(input.snapshot);
  if (!projection.success) {
    return Object.freeze({
      success: false,
      reason: 'content_projection_failed',
      schemaIssues: projection.schemaIssues,
      resourceFindings: projection.resourceFindings,
    });
  }

  const encoded = encodeSubmissionContent(projection.data);
  return Object.freeze({
    success: true,
    data: encoded.envelope.data,
    envelope: encoded.envelope,
    canonicalJson: encoded.canonicalJson,
    contentHash: encoded.contentHash,
    payloadBytes: encoded.payloadBytes,
    assetIds: Object.freeze(
      Object.keys(encoded.envelope.data.assets).sort(compareBinaryText),
    ),
  });
}
