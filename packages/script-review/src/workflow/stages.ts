import 'server-only';

import type { z } from 'zod';

import type { ScriptReviewAgentSettings } from '@daoyuan/script-review/domain/agent-settings';
import type {
  ScriptReviewFailureDataV1,
  ScriptReviewToolStage,
} from '@daoyuan/script-review/domain/attempt';
import type {
  ScriptReviewClassification,
  ScriptReviewComment,
  ScriptReviewReportDataV1,
} from '@daoyuan/script-review/domain/report';

export type { ScriptReviewToolStage };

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

/** Only webcrack may be skipped as not useful for the submitted scripts. */
export type ScriptReviewOptionalStageResult<Output> =
  | ScriptReviewStageResult<Output>
  | Readonly<{ outcome: 'not_applicable'; detail?: string }>;

/**
 * A stage that could not be attempted, with the failure that keeps the
 * analysis incomplete: an administrator's tool-stage bypass, or input too
 * large for the classifier.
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
export type ScriptReviewDeobfuscationOutput = Readonly<{ derivedViews: readonly ScriptReviewDerivedView[] }>;

/** Tool findings and derived views gathered before classification and the Agent review. */
export type ScriptReviewEvidence = Readonly<{
  comments: readonly ScriptReviewComment[];
  derivedViews: readonly ScriptReviewDerivedView[];
}>;

/** Classifier risk probabilities per script; the core derives the bypass score from them. */
export type ScriptReviewClassificationOutput = Omit<ScriptReviewClassification, 'bypassScore'> & Readonly<{
  /**
   * Scripts classified in parts. Each part is judged without the others, so
   * their scores are routing hints only and never let the attempt bypass the Agent.
   */
  partialEntryIds?: readonly string[];
}>;

/** Completed pre-Agent checks, including failures; empty findings do not establish successful coverage. */
export type ScriptReviewPreAgentStages = Readonly<Omit<ScriptReviewReportDataV1['stages'], 'agent_review'>>;

export type ScriptReviewAgentReview = Readonly<{
  overallReview: string;
  comments: readonly ScriptReviewComment[];
}>;

/**
 * The Agent's settings as the analysis snapshots them when it starts, so the
 * whole attempt uses one configuration; operator changes apply to later
 * attempts. An unavailable Agent fails its stage when the Agent would run.
 */
export type ScriptReviewAgentConfiguration =
  | Readonly<{
      kind: 'configured';
      settings: ScriptReviewAgentSettings;
      /** The trusted reference revisions the report records beside the Agent model. */
      references: readonly ScriptReviewReportDataV1['configuration']['references'][number][];
    }>
  | Readonly<{ kind: 'unavailable'; failure: ScriptReviewStageFailure }>;

/**
 * Durable steps for the Agent stage, which runs in the Workflow rather than in
 * one step so it can wait on `step.prompt()`. The core bounds their retries
 * and caps the prompt timeout the stage asks for.
 */
/** A duration the Workflows runtime accepts. */
export type ScriptReviewDuration = `${number} ${'second' | 'minute'}${'s' | ''}`;

/**
 * Retries of one model request, for a failure before any reply: quick, and
 * inside the running step. The classifier's go through AI Gateway and the
 * Agent's through the AI SDK.
 */
export const SCRIPT_REVIEW_MODEL_REQUEST_RETRY = Object.freeze({
  maxAttempts: 3,
  retryDelayMs: 1_000,
  backoff: 'exponential',
} as const);

/**
 * Continuations of one Agent turn after a reply is lost mid-stream, inside the
 * Agent and keeping the turn's work, before the turn fails to the Workflow's
 * restart. Think backs off for 1, 2 and 4 seconds.
 */
export const SCRIPT_REVIEW_AGENT_TURN_CONTINUATIONS = 3;

const LOST_REPLY_PATTERN = /ECONNRESET|EPIPE|ETIMEDOUT|connection lost|network connection lost|socket connection was closed/iu;

/**
 * Whether a model reply was lost to its connection. Only the messages say so: a
 * relay passes the error on as text, a stream error part may be only text, and
 * the AI SDK hides a broken body behind a generic error whose cause names it.
 * Anything else, such as a bad key, stays a failed turn.
 */
export function scriptReviewAgentReplyLost(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 4 && current != null; depth += 1) {
    if (typeof current === 'string') return LOST_REPLY_PATTERN.test(current);
    if (!(current instanceof Error)) return false;
    if (LOST_REPLY_PATTERN.test(current.message)) return true;
    current = current.cause;
  }
  return false;
}

const MODEL_RETRY_DELAY_SECONDS = 30;

/**
 * Retries of a whole model call once its requests have failed or a reply was
 * lost: durable, and long enough to outlast an upstream outage. A classification
 * step and an Agent turn share this schedule. An administrator's retry of the
 * attempt is the layer above it.
 */
export const SCRIPT_REVIEW_MODEL_RETRY = Object.freeze({
  limit: 3,
  delay: `${MODEL_RETRY_DELAY_SECONDS} seconds`,
  backoff: 'exponential',
} as const);

/** The wait before a retry of a whole model call, counted from zero; matches how Workflows backs off. */
export function scriptReviewModelRetryDelay(retry: number): ScriptReviewDuration {
  return `${MODEL_RETRY_DELAY_SECONDS * 2 ** retry} seconds`;
}

export type ScriptReviewAgentStep = Readonly<{
  do<Result>(name: string, callback: () => Promise<Result>): Promise<Result>;
  prompt<Schema extends z.ZodObject>(
    name: string,
    options: Readonly<{ prompt: string; output: Schema; timeoutMinutes: number }>,
  ): Promise<z.infer<Schema>>;
  sleep(name: string, duration: ScriptReviewDuration): Promise<void>;
}>;

/**
 * The analysis stages, which later runtimes implement. The core alone decides
 * which run, in dependency order; a stage cannot skip or add another. Every
 * stage's comments share the formal report's comment and size limits: a report
 * beyond them settles as a report failure and is never silently truncated.
 */
export type ScriptReviewStages = Readonly<{
  originalScan(input: ScriptReviewStageInput): Promise<ScriptReviewStageResult<ScriptReviewScanOutput>>;
  deobfuscate(
    input: ScriptReviewStageInput,
  ): Promise<ScriptReviewOptionalStageResult<ScriptReviewDeobfuscationOutput>>;
  derivedScan(
    input: ScriptReviewStageInput & ScriptReviewDeobfuscationOutput,
  ): Promise<ScriptReviewStageResult<ScriptReviewScanOutput>>;
  /** Input too large for the classifier is not attempted, so the Agent reviews it unclassified. */
  classify(
    input: ScriptReviewStageInput & Readonly<{
      evidence: ScriptReviewEvidence;
      stages: Pick<ScriptReviewPreAgentStages, ScriptReviewToolStage>;
    }>,
  ): Promise<ScriptReviewStageResult<ScriptReviewClassificationOutput> | ScriptReviewNotAttempted>;
  /** Snapshots the Agent's settings once per attempt, after the precheck. */
  configureAgent(input: ScriptReviewStageInput): Promise<ScriptReviewAgentConfiguration>;
  reviewWithAgent(
    input: ScriptReviewStageInput & Readonly<{
      evidence: ScriptReviewEvidence;
      classification: ScriptReviewClassification | null;
      stages: ScriptReviewPreAgentStages;
      settings: ScriptReviewAgentSettings;
    }>,
    step: ScriptReviewAgentStep,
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
  const unconfigured = async () => UNCONFIGURED;
  return Object.freeze({
    originalScan: unconfigured,
    deobfuscate: unconfigured,
    derivedScan: unconfigured,
    classify: unconfigured,
    configureAgent: async () => ({ kind: 'unavailable', failure: UNCONFIGURED.failure }) as const,
    reviewWithAgent: unconfigured,
  });
}
