import 'server-only';

import {
  scriptReviewAnalysisStageSchema,
  type ScriptReviewAnalysisStage,
  type ScriptReviewFailureDataV1,
} from '@daoyuan/script-review/domain/attempt';
import {
  scriptReviewClassificationSchema,
  scriptReviewCommentSchema,
  scriptReviewDerivedViewIdSchema,
  scriptReviewStrongestRisk,
  type ScriptReviewClassification,
  type ScriptReviewComment,
} from '@daoyuan/script-review/domain/report';

import type {
  ScriptReviewClassificationOutput,
  ScriptReviewDerivedView,
  ScriptReviewStageFailure,
} from './stages';

/** A stage outcome as the formal report records it, with the failure that made it incomplete. */
export type ScriptReviewStageRecord =
  | Readonly<{ outcome: 'succeeded' | 'not_applicable'; detail?: string }>
  | Readonly<{ outcome: 'failed'; failure: ScriptReviewStageFailure }>
  /** An administrator's bypass carries the failure that keeps the analysis incomplete. */
  | Readonly<{ outcome: 'not_attempted'; detail: string; failure?: ScriptReviewStageFailure }>;

type CommentStage = Extract<ScriptReviewAnalysisStage, 'original_scan' | 'derived_scan' | 'agent_review'>;

const COMMENT_SOURCES = Object.freeze({
  original_scan: 'js-x-ray',
  derived_scan: 'js-x-ray',
  agent_review: 'agent',
} as const satisfies Record<CommentStage, ScriptReviewComment['source']>);

function viewKey(view: ScriptReviewDerivedView): string {
  return JSON.stringify([view.entryId, view.derivedViewId]);
}

/** Derived views name distinct outputs of the analysed scripts only. */
export function scriptReviewDerivedViewsValid(
  derivedViews: readonly ScriptReviewDerivedView[],
  scriptEntryIds: readonly string[],
): boolean {
  const scripts = new Set(scriptEntryIds);
  return derivedViews.length > 0
    && new Set(derivedViews.map(viewKey)).size === derivedViews.length
    && derivedViews.every((view) => (
      scripts.has(view.entryId) && scriptReviewDerivedViewIdSchema.safeParse(view.derivedViewId).success
    ));
}

/**
 * Comments cite an analysed script in a view the stage examined: scans cite
 * their own view as tool findings, and the Agent cites either view.
 */
export function scriptReviewStageCommentsValid(
  stage: CommentStage,
  comments: readonly ScriptReviewComment[],
  context: Readonly<{
    scriptEntryIds: readonly string[];
    derivedViews: readonly ScriptReviewDerivedView[];
  }>,
): boolean {
  const scripts = new Set(context.scriptEntryIds);
  const views = new Set(context.derivedViews.map(viewKey));
  return comments.every((comment) => {
    if (
      !scriptReviewCommentSchema.safeParse(comment).success
      || comment.source !== COMMENT_SOURCES[stage]
      || !scripts.has(comment.entryId)
    ) return false;
    if (comment.view.kind === 'original') return stage !== 'derived_scan';
    return stage !== 'original_scan'
      && views.has(viewKey({ entryId: comment.entryId, derivedViewId: comment.view.derivedViewId }));
  });
}

/**
 * The report's classification section, or `null` unless the classifier covered every
 * analysed script exactly once with valid probabilities.
 */
export function buildScriptReviewClassification(
  output: ScriptReviewClassificationOutput,
  scriptEntryIds: readonly string[],
): ScriptReviewClassification | null {
  const classified = output.scripts.map(({ entryId }) => entryId).sort();
  if (
    classified.length !== scriptEntryIds.length
    || classified.some((entryId, index) => entryId !== scriptEntryIds[index])
  ) return null;
  const parsed = scriptReviewClassificationSchema.safeParse({
    ...output,
    bypassScore: 1 - scriptReviewStrongestRisk(output.scripts),
  });
  return parsed.success ? parsed.data : null;
}

/**
 * The failure an incomplete attempt settles with. A missing report comes
 * first, since only the report shows the other incomplete checks; otherwise
 * the earliest failed stage in dependency order. It is retryable only when
 * every recorded failure is.
 */
export function selectScriptReviewFailure(
  stages: Readonly<Record<ScriptReviewAnalysisStage, ScriptReviewStageRecord>>,
  reportFailure: ScriptReviewStageFailure | null,
): ScriptReviewFailureDataV1 | null {
  const failures: ScriptReviewFailureDataV1[] = scriptReviewAnalysisStageSchema.options.flatMap((stage) => {
    const record = stages[stage];
    const failure = record.outcome === 'failed' || record.outcome === 'not_attempted' ? record.failure : undefined;
    return failure === undefined ? [] : [{ ...failure, stage }];
  });
  if (reportFailure !== null) failures.unshift({ ...reportFailure, stage: 'report' });
  const [primary] = failures;
  if (primary === undefined) return null;
  return Object.freeze({ ...primary, retryable: failures.every(({ retryable }) => retryable) });
}
