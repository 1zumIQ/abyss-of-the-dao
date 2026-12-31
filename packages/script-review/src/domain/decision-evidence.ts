import * as z from 'zod';

import {
  scriptReviewAttemptSettled,
  scriptReviewAttemptStatusSchema,
  type ScriptReviewAttemptStatus,
} from './attempt';

/** What the reviewer saw of the shown attempt's formal report. */
export const scriptReviewReportShownSchema = z.enum(['none', 'unavailable', 'present']);

export type ScriptReviewReportShown = z.infer<typeof scriptReviewReportShownSchema>;

/**
 * Whether an attempt in `status` (`null` without one) can show `report`: only
 * a settled attempt shows a report, and a completed one always saved one.
 */
export function scriptReviewReportMatchesStatus(
  status: ScriptReviewAttemptStatus | null,
  report: ScriptReviewReportShown,
): boolean {
  if (status === null || !scriptReviewAttemptSettled(status)) return report === 'none';
  return status === 'failed' || report !== 'none';
}

const attemptStateShape = {
  kind: z.literal('attempt'),
  attemptId: z.uuidv7(),
  status: scriptReviewAttemptStatusSchema,
};

/**
 * The analysis view the reviewer decided with: none named, no attempt yet,
 * attempts that could not be read or verified, or one attempt in one status.
 */
export const scriptReviewShownStateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not_shown') }),
  z.object({ kind: z.literal('no_attempt') }),
  z.object({ kind: z.literal('unavailable') }),
  z.object({ ...attemptStateShape, report: scriptReviewReportShownSchema }).refine(
    ({ status, report }) => scriptReviewReportMatchesStatus(status, report),
    { message: 'Only a settled attempt shows a report, and a completed one always saved one', path: ['report'] },
  ),
]);

/** The submission's latest analysis attempt when the decision committed. */
export const scriptReviewDecisionAnalysisStateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no_attempt') }),
  z.object({ kind: z.literal('unavailable') }),
  z.object(attemptStateShape),
]);

/** The advisory analysis evidence a human Review decision recorded. */
export const scriptReviewDecisionRecordSchemaV1 = z.object({
  shown: scriptReviewShownStateSchema,
  atDecision: scriptReviewDecisionAnalysisStateSchema,
  recordedAt: z.iso.datetime({ offset: true }),
});

export type ScriptReviewShownState = z.infer<typeof scriptReviewShownStateSchema>;
export type ScriptReviewDecisionAnalysisState = z.infer<typeof scriptReviewDecisionAnalysisStateSchema>;
export type ScriptReviewDecisionRecord = z.infer<typeof scriptReviewDecisionRecordSchemaV1>;
