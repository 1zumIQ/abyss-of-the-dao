import 'server-only';

import type { AgentConversationStep } from '@daoyuan/agent-runtime/conversation';
import type { AgentSettings } from '@daoyuan/agent-runtime/settings';
import type {
  ScriptReviewFailureDataV1,
  ScriptReviewToolStage,
} from '@daoyuan/script-review/domain/attempt';
import type {
  ScriptReviewClassification,
  ScriptReviewComment,
  ScriptReviewReportDataV1,
} from '@daoyuan/script-review/domain/report';

/** A stage's own failure; the analysis core records which stage it was. */
export type ScriptReviewStageFailure = Omit<ScriptReviewFailureDataV1, 'stage'>;

/** A failure a stage returns, which is final. */
export type ScriptReviewStageFailed = Readonly<{ outcome: 'failed'; failure: ScriptReviewStageFailure }>;

/** A returned stage failure, whose code gains the `SCRIPT_REVIEW_` prefix every failure carries. */
export function scriptReviewStageFailed(code: string, retryable: boolean, safeMessage: string): ScriptReviewStageFailed {
  return { outcome: 'failed', failure: { code: `SCRIPT_REVIEW_${code}`, retryable, safeMessage } };
}

/** The frozen script source could not be verified, by the precheck or a stage reading it again. */
export const SCRIPT_REVIEW_SOURCE_UNAVAILABLE: ScriptReviewStageFailure = Object.freeze({
  code: 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE',
  retryable: false,
  safeMessage: 'The submitted script source could not be verified',
});

/**
 * A script replacement's target original could not be read, so the patched
 * code it installs is unknown and no stage analyses it. An administrator may
 * retry once the original is readable again.
 */
export const SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE: ScriptReviewStageFailure = Object.freeze({
  code: 'SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE',
  retryable: true,
  safeMessage: 'The original of a replaced script could not be read',
});

/** A script replacement's patch does not apply to its target original or yields no valid script. */
export const SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID: ScriptReviewStageFailure = Object.freeze({
  code: 'SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID',
  retryable: false,
  safeMessage: 'The patch of a replaced script does not apply to its original',
});

/**
 * A stage run's own budget, which ends before the core's 15-minute step
 * timeout so a slow runtime settles as a visible timeout.
 */
export const SCRIPT_REVIEW_STAGE_BUDGET_MS = 12 * 60_000;

/**
 * What a stage returns. A returned failure is final; a thrown error is retried
 * by the core's bounded policy and then recorded as the stage's failure.
 */
export type ScriptReviewStageResult<Output> =
  | Readonly<{ outcome: 'succeeded'; output: Output; detail?: string }>
  | ScriptReviewStageFailed;

/**
 * A stage that may not apply: webcrack when it is not useful for the submitted
 * scripts, and classification when a script exceeds the classifier's budget.
 */
export type ScriptReviewOptionalStageResult<Output> =
  | ScriptReviewStageResult<Output>
  | Readonly<{ outcome: 'not_applicable'; detail?: string }>;

/**
 * A stage that could not be attempted, with the failure that keeps the
 * analysis incomplete: an administrator's tool-stage bypass.
 */
export type ScriptReviewNotAttempted = Readonly<{
  outcome: 'not_attempted';
  detail: string;
  failure: ScriptReviewStageFailure;
}>;

export type ScriptReviewStageInput = Readonly<{
  attemptId: string;
  submissionId: string;
  snapshotHash: string;
  /** Every stage covers exactly these; source is read from the frozen Submission. */
  scriptEntryIds: readonly string[];
}>;

/** One webcrack output view of a script, scanned and cited apart from its original source. */
export type ScriptReviewDerivedView = Readonly<{ entryId: string; derivedViewId: string }>;

export type ScriptReviewScanOutput = Readonly<{ comments: readonly ScriptReviewComment[] }>;
/**
 * Digests of every original finding per script, which the derived scan
 * compares against. They live only in the attempt's `scan original source`
 * step output, never in the report; an output recorded before they existed
 * has none, so the derived scan scans the original source itself.
 */
export type ScriptReviewFindingKeys = Readonly<Record<string, readonly string[]>>;
export type ScriptReviewOriginalScanOutput = ScriptReviewScanOutput & Readonly<{ findingKeys?: ScriptReviewFindingKeys }>;
export type ScriptReviewDeobfuscationOutput = Readonly<{ derivedViews: readonly ScriptReviewDerivedView[] }>;

/** Tool findings and derived views gathered before classification and the Agent review. */
export type ScriptReviewEvidence = Readonly<{
  comments: readonly ScriptReviewComment[];
  derivedViews: readonly ScriptReviewDerivedView[];
}>;

/** Classifier risk probabilities per script; the core derives the bypass score from them. */
export type ScriptReviewClassificationOutput = Omit<ScriptReviewClassification, 'bypassScore'>;

/** Completed pre-Agent checks, including failures; empty findings do not establish successful coverage. */
export type ScriptReviewPreAgentStages = Readonly<Omit<ScriptReviewReportDataV1['stages'], 'agent_review'>>;

export type ScriptReviewAgentReview = Readonly<{
  overallReview: string;
  comments: readonly ScriptReviewComment[];
  /** The upstream models that answered, as the provider reported them; absent from a review recorded before. */
  resolvedModels?: readonly string[];
}>;

/**
 * The Agent's settings as the analysis snapshots them when it starts, so the
 * whole attempt uses one configuration; operator changes apply to later
 * attempts. An unavailable Agent fails its stage when the Agent would run.
 */
export type ScriptReviewAgentConfiguration =
  | Readonly<{
      kind: 'configured';
      settings: AgentSettings;
      /** The trusted reference revisions the report records beside the Agent model. */
      references: readonly ScriptReviewReportDataV1['configuration']['references'][number][];
    }>
  | Readonly<{ kind: 'unavailable'; failure: ScriptReviewStageFailure }>;

/**
 * The analysis stages, which later runtimes implement. The core alone decides
 * which run, in dependency order; a stage cannot skip or add another. Every
 * stage's comments share the formal report's comment and size limits: a report
 * beyond them settles as a report failure and is never silently truncated.
 */
export type ScriptReviewStages = Readonly<{
  originalScan(input: ScriptReviewStageInput): Promise<ScriptReviewStageResult<ScriptReviewOriginalScanOutput>>;
  deobfuscate(
    input: ScriptReviewStageInput,
  ): Promise<ScriptReviewOptionalStageResult<ScriptReviewDeobfuscationOutput>>;
  /**
   * `originalFindingKeys` are a succeeded original scan's; without them, as
   * after a failed or bypassed original scan, the stage scans each original
   * source itself, so a missing baseline never reads as one without findings.
   */
  derivedScan(
    input: ScriptReviewStageInput & ScriptReviewDeobfuscationOutput & Readonly<{
      originalFindingKeys?: ScriptReviewFindingKeys;
    }>,
  ): Promise<ScriptReviewStageResult<ScriptReviewScanOutput>>;
  /** Not applicable when a script exceeds the classifier's budget, so the Agent classifies instead. */
  classify(
    input: ScriptReviewStageInput & Readonly<{
      evidence: ScriptReviewEvidence;
      stages: Pick<ScriptReviewPreAgentStages, ScriptReviewToolStage>;
    }>,
    /**
     * Durable steps the stage names, one per classifier request, so a retry
     * or replay never asks again for a script that was answered. The core
     * bounds their retries and timeout.
     */
    step: Pick<AgentConversationStep, 'do'>,
  ): Promise<ScriptReviewOptionalStageResult<ScriptReviewClassificationOutput>>;
  /** Snapshots the Agent's settings once per attempt, after the precheck. */
  configureAgent(input: ScriptReviewStageInput): Promise<ScriptReviewAgentConfiguration>;
  reviewWithAgent(
    input: ScriptReviewStageInput & Readonly<{
      evidence: ScriptReviewEvidence;
      classification: ScriptReviewClassification | null;
      stages: ScriptReviewPreAgentStages;
      settings: AgentSettings;
    }>,
    /**
     * Durable steps: the stage runs in the Workflow rather than in one step so
     * it can wait on `step.prompt()`. The core bounds their retries and caps
     * the prompt timeout the stage asks for.
     */
    step: AgentConversationStep,
  ): Promise<ScriptReviewStageResult<ScriptReviewAgentReview>>;
}>;

const UNCONFIGURED = Object.freeze({
  outcome: 'failed',
  failure: Object.freeze({
    code: 'SCRIPT_REVIEW_STAGE_UNCONFIGURED',
    retryable: true,
    safeMessage: 'This analysis stage is not available yet',
  }),
} as const);

/**
 * Stages whose runtime is not configured. Each fails visibly, so an attempt
 * without them settles as incomplete analysis, never as a clean scan.
 */
export function createUnconfiguredScriptReviewStages(): ScriptReviewStages {
  const unconfigured = () => Promise.resolve(UNCONFIGURED);
  return Object.freeze({
    originalScan: unconfigured,
    deobfuscate: unconfigured,
    derivedScan: unconfigured,
    classify: unconfigured,
    configureAgent: () => Promise.resolve({ kind: 'unavailable', failure: UNCONFIGURED.failure } as const),
    reviewWithAgent: unconfigured,
  });
}
