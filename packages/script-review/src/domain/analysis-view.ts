import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  scriptReviewAttemptStatusSchema,
  scriptReviewBypassedStagesSchema,
  scriptReviewFailureDataSchemaV1,
} from './attempt';
import { scriptReviewDecisionRecordSchemaV1, scriptReviewReportMatchesStatus } from './decision-evidence';
import { scriptReviewReportDataSchemaV1 } from './report';

const ScriptReviewAnalysisViewSchemaVersion = 1 as const;

/** Opens every view token; a digest of the view follows it. */
export const SCRIPT_REVIEW_VIEW_TOKEN_PREFIX = 'script_review_view_v1_';

/**
 * Names the exact analysis view a reviewer saw, so their decision can record
 * it; only the server that minted it can tell what it names.
 */
export const scriptReviewViewTokenSchema = z.string()
  .regex(new RegExp(`^${SCRIPT_REVIEW_VIEW_TOKEN_PREFIX}[A-Za-z0-9_-]{43}$`, 'u'));

/** One script entry of the submission; a replacement has no name of its own. */
export const scriptReviewScriptLabelSchema = z.object({
  entryId: entryIdSchema,
  name: z.string().max(WORKSHOP_CONTENT_LIMITS.name).nullable(),
});
export type ScriptReviewScriptLabel = z.infer<typeof scriptReviewScriptLabelSchema>;

const viewAttemptSchema = z.object({
  attemptId: z.uuidv7(),
  status: scriptReviewAttemptStatusSchema,
  failure: scriptReviewFailureDataSchemaV1.nullable(),
  /** A retry is always an administrator's; the view never names who. */
  origin: z.discriminatedUnion('reason', [
    z.object({ reason: z.literal('initial') }),
    z.object({ reason: z.literal('retry'), bypassedStages: scriptReviewBypassedStagesSchema }),
  ]),
});

const viewReportSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  /** A report is recorded, but it could not be read or verified. */
  z.object({ kind: z.literal('unavailable') }),
  z.object({ kind: z.literal('present'), report: scriptReviewReportDataSchemaV1 }),
]);

const availableViewSchema = z.object({
  state: z.literal('available'),
  viewToken: scriptReviewViewTokenSchema,
  /** The latest attempt; `null` while a script submission has none yet. */
  attempt: viewAttemptSchema.nullable(),
  report: viewReportSchema,
  scriptNames: z.record(entryIdSchema, scriptReviewScriptLabelSchema.shape.name.unwrap()),
  decisionRecord: scriptReviewDecisionRecordSchemaV1.nullable(),
  /** Offered only to administrators while the latest attempt failed. */
  retry: z.object({
    afterAttemptId: z.uuidv7(),
    /** Preselected for a bypass; empty when the failed attempt saved no report. */
    failedStages: scriptReviewBypassedStagesSchema,
  }).nullable(),
}).superRefine((view, context) => {
  const { attempt, report, retry } = view;
  if (
    !scriptReviewReportMatchesStatus(attempt?.status ?? null, report.kind)
    || (report.kind === 'present' && report.report.attemptId !== attempt?.attemptId)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['report'],
      message: 'Only a settled attempt shows its own report, and a completed one always saved one',
    });
  }
  if (retry !== null && (attempt?.status !== 'failed' || retry.afterAttemptId !== attempt.attemptId)) {
    context.addIssue({ code: 'custom', path: ['retry'], message: 'Only the latest failed attempt is retried' });
  }
});

/**
 * One submission's advisory analysis as Review pages show it. A scriptless
 * submission has none; attempts that could not be read show as unavailable.
 * The view never carries profile IDs or report storage descriptors.
 */
export const scriptReviewAnalysisViewDataSchemaV1 = z.discriminatedUnion('state', [
  z.object({ state: z.literal('not_applicable') }),
  z.object({
    state: z.literal('unavailable'),
    viewToken: scriptReviewViewTokenSchema,
    decisionRecord: scriptReviewDecisionRecordSchemaV1.nullable(),
  }),
  availableViewSchema,
]);

export const scriptReviewAnalysisViewCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewAnalysisViewSchemaVersion,
  dataSchema: scriptReviewAnalysisViewDataSchemaV1,
});

export type ScriptReviewAnalysisView = z.infer<typeof scriptReviewAnalysisViewDataSchemaV1>;
export type ScriptReviewAvailableAnalysisView = Extract<ScriptReviewAnalysisView, { state: 'available' }>;

/** The token a decision names for the view the reviewer saw; `null` when no analysis applies. */
export function scriptReviewViewToken(view: ScriptReviewAnalysisView | null): string | null {
  return view === null || view.state === 'not_applicable' ? null : view.viewToken;
}
