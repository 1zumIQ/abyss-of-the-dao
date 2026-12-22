import 'server-only';

import type { z } from 'zod';

import type { AgentConversationStep } from '@daoyuan/agent-runtime/conversation';
import type { AgentDuration } from '@daoyuan/agent-runtime/model-retry';
import { agentModelId } from '@daoyuan/agent-runtime/settings';
import { isLastStepAttempt } from '@daoyuan/monitoring/invocation';
import { traceOperation } from '@daoyuan/monitoring/tracing';
import { SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES } from '@daoyuan/script-review/domain/agent-settings';
import {
  SCRIPT_REVIEW_CONFIGURATION_ID,
  scriptReviewAnalysisStageSchema,
  scriptReviewStageFailureSchema,
  scriptReviewWorkflowInputCodec,
  type ScriptReviewAnalysisStage,
  type ScriptReviewToolStage,
} from '@daoyuan/script-review/domain/attempt';
import {
  scriptReviewOverallReviewSchema,
  scriptReviewPreAgentAnalysisComplete,
  scriptReviewReportDataSchemaV1,
  scriptReviewStageDetailSchema,
  type ScriptReviewClassification,
  type ScriptReviewComment,
  type ScriptReviewReportDataV1,
} from '@daoyuan/script-review/domain/report';
import type {
  ScriptReviewAnalysisRun,
  ScriptReviewAttempt,
  ScriptReviewAttemptPersistence,
  ScriptReviewPersistenceFailureCode,
  ScriptReviewPersistenceResult,
  ScriptReviewReportDescriptor,
  SettleScriptReviewAttemptRecord,
} from '@daoyuan/script-review/server/persistence';
import {
  deleteScriptReviewReport,
  ScriptReviewReportIntegrityError,
  ScriptReviewReportTooLargeError,
  writeScriptReviewReport,
  type ScriptReviewReportStore,
} from '@daoyuan/script-review/server/report-storage';
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  buildScriptReviewClassification,
  scriptReviewDerivedViewsValid,
  scriptReviewStageCommentsValid,
  selectScriptReviewFailure,
  type ScriptReviewStageRecord,
} from './settlement';
import {
  SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  type ScriptReviewAgentConfiguration,
  type ScriptReviewAgentReview,
  type ScriptReviewDerivedView,
  type ScriptReviewNotAttempted,
  type ScriptReviewOptionalStageResult,
  type ScriptReviewOriginalScanOutput,
  type ScriptReviewStageFailed,
  type ScriptReviewStageFailure,
  type ScriptReviewStageInput,
  type ScriptReviewStageResult,
  type ScriptReviewStages,
} from './stages';

/**
 * A durable Workflow input this version cannot read; retrying cannot change
 * that. Its tag and reason name the run's failure record; the decoder's
 * issues are its cause.
 */
class ScriptReviewWorkflowInputError extends Error {
  readonly _tag = 'ScriptReviewWorkflowInputError';
  readonly reason = 'input_invalid';

  constructor(options?: ErrorOptions) {
    super('Script Review analysis Workflow input is invalid', options);
    this.name = 'ScriptReviewWorkflowInputError';
  }
}

export type ScriptReviewStepPolicy = Readonly<{
  retries: Readonly<{ limit: number; delay: AgentDuration; backoff: 'exponential' }>;
  timeout: AgentDuration;
}>;

/** The durable step surface the core sequences; the App adapts its Workflow step to it. */
export type ScriptReviewWorkflowStep = Readonly<{
  do<Result>(
    name: string,
    policy: ScriptReviewStepPolicy,
    /** The runtime tells each attempt its number. */
    callback: (context?: Readonly<{ attempt: number }>) => Promise<Result>,
  ): Promise<Result>;
  prompt<Schema extends z.ZodObject>(
    name: string,
    options: Readonly<{ prompt: string; output: Schema; timeout: AgentDuration }>,
  ): Promise<z.infer<Schema>>;
}>;

export type ScriptReviewAnalysisOutcome = Readonly<{
  attemptId: string;
  /**
   * `rejected`: the attempt is another run's, already settled or gone with its
   * deleted package, so this run settled nothing.
   */
  status: 'completed' | 'failed' | 'rejected';
}>;

/** Every step is bounded, so unavailable analysis settles failed instead of waiting indefinitely. */
const POLICIES = {
  // Short database transactions that should outlast a brief outage.
  persistence: { retries: { limit: 5, delay: '10 seconds', backoff: 'exponential' }, timeout: '1 minute' },
  stage: { retries: { limit: 2, delay: '30 seconds', backoff: 'exponential' }, timeout: '15 minutes' },
  report: { retries: { limit: 3, delay: '10 seconds', backoff: 'exponential' }, timeout: '2 minutes' },
} as const satisfies Record<string, ScriptReviewStepPolicy>;

/** The Agent's prompt waits as long as its settings ask, within one to thirty minutes. */
function agentPromptTimeout(minutes: number): AgentDuration {
  const bounded = Math.min(Math.max(Math.trunc(minutes) || 1, 1), SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES);
  return bounded === 1 ? '1 minute' : `${bounded} minutes`;
}

/** The span a step runs in, and how a failure of the step is reported. */
type StepFailureOwner = Readonly<{ span: string; phase: string; code?: string; level?: 'warning' }>;

const STAGE_LABELS = {
  precheck: 'precheck',
  original_scan: 'original source scan',
  deobfuscation: 'deobfuscation',
  derived_scan: 'derived source scan',
  classification: 'risk classification',
  agent_review: 'Agent review',
} as const satisfies Record<ScriptReviewAnalysisStage, string>;

function failure(code: string, retryable: boolean, safeMessage: string): ScriptReviewStageFailure {
  return { code, retryable, safeMessage };
}

const FAILURES = {
  configurationUnsupported: failure(
    'SCRIPT_REVIEW_CONFIGURATION_UNSUPPORTED',
    false,
    'The analysis runtime does not support this review configuration',
  ),
  sourceUnavailable: SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  noScripts: failure('SCRIPT_REVIEW_NO_SCRIPTS', false, 'The submission contains no script entries'),
  reportInvalid: failure('SCRIPT_REVIEW_REPORT_INVALID', false, 'The analysis report could not be assembled'),
  reportTooLarge: failure('SCRIPT_REVIEW_REPORT_TOO_LARGE', false, 'The analysis report exceeds its size limit'),
  reportUnverified: failure(
    'SCRIPT_REVIEW_REPORT_UNVERIFIED',
    false,
    'The stored analysis report could not be verified',
  ),
  reportWriteFailed: failure('SCRIPT_REVIEW_REPORT_WRITE_FAILED', true, 'The analysis report could not be saved'),
} as const;

function stageError(stage: ScriptReviewAnalysisStage): ScriptReviewStageFailure {
  return failure(
    `SCRIPT_REVIEW_${stage.toUpperCase()}_FAILED`,
    true,
    `The ${STAGE_LABELS[stage]} could not be completed`,
  );
}

function stageOutputInvalid(stage: ScriptReviewAnalysisStage): ScriptReviewStageFailure {
  return failure(
    `SCRIPT_REVIEW_${stage.toUpperCase()}_OUTPUT_INVALID`,
    false,
    `The ${STAGE_LABELS[stage]} returned invalid results`,
  );
}

type StageResult<Output> = ScriptReviewOptionalStageResult<Output> | ScriptReviewNotAttempted;
type StageAttempt<Output> = StageResult<Output> | ScriptReviewStageFailed;

/** A tool stage an administrator chose to skip: not attempted, and never complete analysis. */
const BYPASSED: ScriptReviewNotAttempted = Object.freeze({
  outcome: 'not_attempted',
  detail: 'Bypassed by an administrator',
  failure: failure('SCRIPT_REVIEW_STAGE_BYPASSED', true, 'Bypassed by an administrator'),
});
type Persisted<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; code: ScriptReviewPersistenceFailureCode }>;
type SavedReport =
  | Readonly<{ report: ScriptReviewReportDescriptor; failure: null }>
  | Readonly<{ report: null; failure: ScriptReviewStageFailure }>;

type Analysis = Readonly<{
  stages: Readonly<Record<ScriptReviewAnalysisStage, ScriptReviewStageRecord>>;
  classification: ScriptReviewClassification | null;
  agent: ScriptReviewReportDataV1['agent'];
  /** The Agent model and references of an attempted Agent review, which the report records. */
  agentConfiguration: Readonly<{
    models: readonly ScriptReviewReportDataV1['configuration']['models'][number][];
    references: readonly ScriptReviewReportDataV1['configuration']['references'][number][];
  }>;
  overallReview: string | null;
  comments: readonly ScriptReviewComment[];
}>;

const NO_AGENT_CONFIGURATION = Object.freeze({ models: [], references: [] });

/** A snapshot breaks its contract unless an unavailable Agent names its failure. */
function agentConfigurationValid(configuration: ScriptReviewAgentConfiguration): boolean {
  return configuration.kind === 'configured'
    ? Array.isArray(configuration.references)
    : scriptReviewStageFailureSchema.safeParse(configuration.failure).success;
}

/** Workflow step output is serialized, so a persistence cause stays in this invocation. */
function withoutCause<Value>(result: ScriptReviewPersistenceResult<Value>): Persisted<Value> {
  return result.ok ? result : { ok: false, code: result.code };
}

/**
 * The attempt a `start analysis` step recorded, which a replayed run reads
 * back. Outputs recorded before retries named their initiator and bypassed
 * tool stages have neither key, and such an attempt bypasses nothing.
 */
type RecordedAttempt = Omit<ScriptReviewAttempt, 'initiatedByProfileId' | 'bypassedToolStages'>
  & Partial<Pick<ScriptReviewAttempt, 'initiatedByProfileId' | 'bypassedToolStages'>>;

function replayedAttempt(recorded: RecordedAttempt): ScriptReviewAttempt {
  return {
    ...recorded,
    initiatedByProfileId: recorded.initiatedByProfileId ?? null,
    bypassedToolStages: recorded.bypassedToolStages ?? [],
  };
}

/** A stage result as recorded, or `null` when the stage broke its output contract. */
function acceptStageResult<Output, Accepted>(
  result: StageResult<Output>,
  accept: (output: Output) => Accepted | null,
): StageAttempt<Accepted> | null {
  if (result.outcome === 'failed') {
    return scriptReviewStageFailureSchema.safeParse(result.failure).success ? result : null;
  }
  if (result.outcome === 'not_attempted') {
    return scriptReviewStageDetailSchema.safeParse(result.detail).success
      && scriptReviewStageFailureSchema.safeParse(result.failure).success
      ? result
      : null;
  }
  if (result.detail !== undefined && !scriptReviewStageDetailSchema.safeParse(result.detail).success) {
    return null;
  }
  if (result.outcome === 'not_applicable') return result;
  const output = accept(result.output);
  return output === null ? null : { ...result, output };
}

function recordOf(result: StageAttempt<unknown>): ScriptReviewStageRecord {
  if (result.outcome === 'failed' || result.outcome === 'not_attempted') return result;
  return result.detail === undefined
    ? { outcome: result.outcome }
    : { outcome: result.outcome, detail: result.detail };
}

function reportStages(stages: Analysis['stages']): ScriptReviewReportDataV1['stages'] {
  return Object.fromEntries(scriptReviewAnalysisStageSchema.options.map((stage) => (
    [stage, reportStage(stages[stage])]
  ))) as ScriptReviewReportDataV1['stages'];
}

/** The same coverage facts go to the models and the formal report, without internal retry details. */
function reportStage(record: ScriptReviewStageRecord): ScriptReviewReportDataV1['stages']['precheck'] {
  return record.outcome === 'failed'
    ? { outcome: 'failed', detail: record.failure.safeMessage }
    : record.outcome === 'not_attempted' ? { outcome: 'not_attempted', detail: record.detail } : record;
}

/** After a failed precheck no later stage runs; the report shows each as not attempted. */
function precheckFailed(precheck: ScriptReviewStageRecord): Analysis {
  const notAttempted = { outcome: 'not_attempted', detail: 'Not attempted because the precheck failed' } as const;
  return {
    stages: {
      precheck,
      original_scan: notAttempted,
      deobfuscation: notAttempted,
      // The derived scan applies only to webcrack output.
      derived_scan: { outcome: 'not_applicable' },
      classification: notAttempted,
      agent_review: notAttempted,
    },
    classification: null,
    agent: { kind: 'not_run', reason: 'The precheck failed' },
    agentConfiguration: NO_AGENT_CONFIGURATION,
    overallReview: null,
    comments: [],
  };
}

/**
 * The analysis Workflow core: it starts the attempt for this run, runs every
 * applicable stage in dependency order (original scan in parallel with
 * webcrack, its derived scan after it, then classification, the bypass rule
 * and the Agent), saves the formal report and settles the attempt from all
 * stage outcomes. Only a failed precheck stops later stages; any other failure
 * leaves the stages that do not depend on it running. Only the core decides
 * which stages run.
 */
export function createScriptReviewAnalysis<Transaction>(options: Readonly<{
  /** Tool, model and reference versions of the configured stages, recorded in every report. */
  configuration: Pick<ScriptReviewReportDataV1['configuration'], 'tools' | 'models' | 'references'>;
  persistence: ScriptReviewAttemptPersistence<Transaction>;
  runTransaction: <Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ) => Promise<Result>;
  reportStore: ScriptReviewReportStore;
  stages: ScriptReviewStages;
  /**
   * Releases the attempt's Agent state once its report and settlement are
   * persisted, or once the attempt is gone. A failed release is reported,
   * never a change to the outcome.
   */
  releaseAgent?: () => Promise<void>;
}>): (
  run: Readonly<{ payload: unknown; workflowRunId: string }>,
  step: ScriptReviewWorkflowStep,
) => Promise<ScriptReviewAnalysisOutcome> {
  const { persistence, runTransaction, stages } = options;

  return (run, step) => runPromise(Effect.gen(function* () {
    const input = scriptReviewWorkflowInputCodec.safeDecode(run.payload);
    if (!input.success) {
      return yield* Effect.fail(new ScriptReviewWorkflowInputError({ cause: input.error }));
    }
    const analysisRun: ScriptReviewAnalysisRun = Object.freeze({
      attemptId: input.data.data.attemptId,
      workflowRunId: run.workflowRunId,
    });

    type FailureFacts = Readonly<{ code?: string; level?: 'warning'; attempt?: number; terminal?: boolean }>;

    function failureContext(error: unknown, phase: string, { code, level, ...delivery }: FailureFacts = {}) {
      return {
        level: delivery.terminal === false ? 'warning' : level ?? 'error',
        ...delivery,
        boundary: 'workflow',
        subsystem: 'script_review',
        operation: 'run_script_review_analysis',
        actionId: analysisRun.attemptId,
        executionId: analysisRun.workflowRunId,
        errorProjection: { ...projectWorkshopError(error), phase, ...(code === undefined ? {} : { code }) },
      } as const;
    }

    // Spans open inside step callbacks, so a replayed step that returns its
    // recorded output opens none; names are fixed and identities attributes.
    let spanAttributes: Readonly<Record<string, string>> = {
      'daoyuan.action_id': analysisRun.attemptId,
      'daoyuan.execution_id': analysisRun.workflowRunId,
    };
    /** Known once the attempt started. */
    const subject: { workItemId?: string } = {};

    function reportFailure(error: unknown, phase: string, facts?: FailureFacts): void {
      reportWorkshopFailure(error, {
        ...failureContext(error, phase, facts),
        ...subject,
      });
    }

    /**
     * A step body that runs inside its span and records each failed attempt
     * where it is thrown. The step then rejects with that recorded failure, so
     * whoever settles it adds a record only when a replay lost the first one.
     */
    function attempted<Result>(
      { span, phase, policy, ...facts }: StepFailureOwner & Readonly<{ policy: ScriptReviewStepPolicy }>,
      callback: () => Promise<Result>,
    ): (context?: Readonly<{ attempt: number }>) => Promise<Result> {
      return (context) => runPromise(portStep(
        () => traceOperation(`script_review.${span}`, callback, spanAttributes),
      ).pipe(Effect.tapError((error) => Effect.sync(() => {
        if (context === undefined) return;
        reportFailure(error, phase, { ...facts, attempt: context.attempt, terminal: isLastStepAttempt(error, context, policy) !== false });
      }))));
    }

    /**
     * One durable step whose body is an Effect, run inside its span. A caller
     * that stops waiting interrupts the body.
     */
    function durable<Result>(
      name: string,
      policy: ScriptReviewStepPolicy,
      owner: StepFailureOwner,
      body: Effect.Effect<Result, unknown>,
    ): Effect.Effect<Result, unknown> {
      return portStep((signal) => step.do(name, policy, attempted({ ...owner, policy }, () => runPromise(body, { signal }))));
    }

    function persist<Value>(
      name: string,
      span: 'start' | 'settle',
      operation: (transaction: Transaction) => Promise<ScriptReviewPersistenceResult<Value>>,
    ): Effect.Effect<Persisted<Value>, unknown> {
      return durable(name, POLICIES.persistence, { span, phase: span }, Effect.map(portStep(() => runTransaction(operation)), withoutCause));
    }

    const started = yield* persist('start analysis', 'start', (transaction) => (
      persistence.startAttempt(transaction, analysisRun)
    ));
    if (!started.ok) {
      // A replayed or competing run must not analyse or settle an attempt it does not own.
      reportFailure(new Error('Script Review analysis attempt was not started'), 'start', {
        code: started.code, level: 'warning',
      });
      return Object.freeze({ attemptId: analysisRun.attemptId, status: 'rejected' as const });
    }
    const attempt = replayedAttempt(started.value);
    subject.workItemId = attempt.submissionId;
    spanAttributes = { ...spanAttributes, 'daoyuan.work_item_id': attempt.submissionId };

    /**
     * Runs one stage to its final outcome, mapping accepted output; `accept`
     * returns `null` for invalid output. It never fails, so the remaining
     * stages still run and the attempt always reaches settlement.
     */
    function attemptStage<Output, Accepted = Output>(
      stage: ScriptReviewAnalysisStage,
      runStage: Effect.Effect<StageResult<Output>, unknown>,
      accept: (output: Output) => Accepted | null,
    ): Effect.Effect<StageAttempt<Accepted>> {
      return runStage.pipe(
        Effect.map((result): StageAttempt<Accepted> => {
          let accepted: StageAttempt<Accepted> | null = null;
          try {
            accepted = acceptStageResult(result, accept);
          // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- a check that throws on malformed output rejects that output too, and the rejection is reported below under its stage
          } catch {
            // See the directive above.
          }
          if (accepted === null) {
            reportFailure(new Error('Script Review stage output is invalid'), stage);
            return { outcome: 'failed', failure: stageOutputInvalid(stage) };
          }
          return accepted;
        }),
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync((): StageAttempt<Accepted> => {
          reportFailure(error, stage);
          return { outcome: 'failed', failure: stageError(stage) };
        })),
      );
    }

    const precheckAttempt = Effect.gen(function* (): Effect.fn.Return<ScriptReviewStageResult<readonly string[]>, unknown> {
      if (attempt.reviewConfigurationId !== SCRIPT_REVIEW_CONFIGURATION_ID) {
        return { outcome: 'failed', failure: FAILURES.configurationUnsupported };
      }
      const scripts = yield* portStep(() => runTransaction((transaction) => persistence.readSubmissionScriptEntryIds(
        transaction,
        { submissionId: attempt.submissionId, expectedSnapshotHash: attempt.snapshotHash },
      )));
      if (!scripts.ok) {
        reportFailure(scripts.cause ?? new Error('Script Review script entries were not readable'), 'precheck', {
          code: scripts.code,
        });
        return { outcome: 'failed', failure: FAILURES.sourceUnavailable };
      }
      return scripts.value.length === 0
        ? { outcome: 'failed', failure: FAILURES.noScripts }
        : { outcome: 'succeeded', output: scripts.value };
    });

    /**
     * Snapshots the Agent's settings in one durable step, so retries and
     * replays review with the configuration this attempt started with. It
     * never fails: a failed snapshot leaves the Agent unavailable.
     */
    function configureAgent(stageInput: ScriptReviewStageInput): Effect.Effect<ScriptReviewAgentConfiguration> {
      return durable(
        'snapshot agent settings',
        POLICIES.persistence,
        { span: 'agent_settings', phase: 'agent_review' },
        portStep(() => stages.configureAgent(stageInput)),
      ).pipe(
        Effect.map((configuration): ScriptReviewAgentConfiguration => {
          if (agentConfigurationValid(configuration)) return configuration;
          reportFailure(new Error('Script Review agent configuration is invalid'), 'agent_review');
          return { kind: 'unavailable', failure: stageOutputInvalid('agent_review') };
        }),
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync((): ScriptReviewAgentConfiguration => {
          reportFailure(error, 'agent_review');
          return { kind: 'unavailable', failure: stageError('agent_review') };
        })),
      );
    }

    const deobfuscateAndScan = Effect.fn('script-review.analysis.deobfuscate-and-scan')(function* (
      stageInput: ScriptReviewStageInput,
      bypassed: ReadonlySet<ScriptReviewToolStage>,
      original: Effect.Effect<StageAttempt<ScriptReviewOriginalScanOutput>>,
    ) {
      const { scriptEntryIds } = stageInput;
      const deobfuscation = bypassed.has('deobfuscation') ? BYPASSED : yield* attemptStage(
        'deobfuscation',
        durable('deobfuscate source', POLICIES.stage, { span: 'deobfuscation', phase: 'deobfuscation' }, portStep(() => stages.deobfuscate(stageInput))),
        (output) => scriptReviewDerivedViewsValid(output.derivedViews, scriptEntryIds) ? output : null,
      );
      if (deobfuscation.outcome !== 'succeeded') {
        // The derived scan applies only to webcrack output.
        const derivedScan: StageAttempt<never> = { outcome: 'not_applicable' };
        return { deobfuscation, derivedScan, derivedViews: [] };
      }
      const { derivedViews } = deobfuscation.output;
      if (bypassed.has('derived_scan')) return { deobfuscation, derivedScan: BYPASSED, derivedViews };
      // A succeeded original scan is the derived scan's baseline; a failed or
      // bypassed one leaves the derived scan to scan the original itself.
      const baseline = yield* original;
      const originalFindingKeys = baseline.outcome === 'succeeded' ? baseline.output.findingKeys : undefined;
      const derivedScan = yield* attemptStage(
        'derived_scan',
        durable('scan derived source', POLICIES.stage, { span: 'derived_scan', phase: 'derived_scan' }, portStep(() => stages.derivedScan({
          ...stageInput,
          derivedViews,
          ...(originalFindingKeys === undefined ? {} : { originalFindingKeys }),
        }))),
        (output) => scriptReviewStageCommentsValid('derived_scan', output.comments, { scriptEntryIds, derivedViews })
          ? output
          : null,
      );
      return { deobfuscation, derivedScan, derivedViews };
    });

    const analyse = Effect.gen(function* (): Effect.fn.Return<Analysis> {
      const precheck = yield* attemptStage(
        'precheck',
        durable('precheck', POLICIES.persistence, { span: 'precheck', phase: 'precheck' }, precheckAttempt),
        (scriptEntryIds) => scriptEntryIds,
      );
      if (precheck.outcome !== 'succeeded') return precheckFailed(recordOf(precheck));
      const scriptEntryIds = precheck.output;
      const stageInput: ScriptReviewStageInput = Object.freeze({
        attemptId: attempt.attemptId,
        submissionId: attempt.submissionId,
        snapshotHash: attempt.snapshotHash,
        scriptEntryIds,
      });

      // The tool stages do not read the Agent's settings, so the snapshot runs
      // beside them and only the Agent stage waits for it. It is the same
      // uniquely named step, invoked first as before, so a replay reads back
      // its recorded output; it never fails, so it cannot go unhandled.
      const agentConfigured = yield* Effect.forkChild(configureAgent(stageInput), { startImmediately: true });
      const bypassed: ReadonlySet<ScriptReviewToolStage> = new Set(attempt.bypassedToolStages);
      // Both branches settle independently; neither one's failure cancels the
      // other. Neither fails, so the derived branch may wait on the original.
      const originalScan = yield* Effect.forkChild(bypassed.has('original_scan')
        ? Effect.succeed<StageAttempt<ScriptReviewOriginalScanOutput>>(BYPASSED)
        : attemptStage(
          'original_scan',
          durable('scan original source', POLICIES.stage, { span: 'original_scan', phase: 'original_scan' }, portStep(() => stages.originalScan(stageInput))),
          (output) => scriptReviewStageCommentsValid('original_scan', output.comments, {
            scriptEntryIds,
            derivedViews: [],
          }) ? output : null,
        ), { startImmediately: true });
      const derived = yield* deobfuscateAndScan(stageInput, bypassed, Fiber.join(originalScan));
      const original = yield* Fiber.join(originalScan);
      const derivedViews: readonly ScriptReviewDerivedView[] = derived.derivedViews;
      const evidence = {
        comments: [
          ...(original.outcome === 'succeeded' ? original.output.comments : []),
          ...(derived.derivedScan.outcome === 'succeeded' ? derived.derivedScan.output.comments : []),
        ],
        derivedViews,
      };
      const toolStages = {
        original_scan: reportStage(recordOf(original)),
        deobfuscation: reportStage(recordOf(derived.deobfuscation)),
        derived_scan: reportStage(recordOf(derived.derivedScan)),
      };

      const classifyStep: Pick<AgentConversationStep, 'do'> = {
        do: (name, callback) => step.do(`classify risk ${name}`, POLICIES.stage, attempted({
          span: 'classification', phase: 'classification', policy: POLICIES.stage,
        }, callback)),
      };
      const classified = yield* attemptStage(
        'classification',
        portStep(() => stages.classify({ ...stageInput, evidence, stages: toolStages }, classifyStep)),
        (output) => buildScriptReviewClassification(output, scriptEntryIds),
      );
      const classification = classified.outcome === 'succeeded' ? classified.output : null;
      const preAgent = {
        precheck: recordOf(precheck),
        original_scan: recordOf(original),
        deobfuscation: recordOf(derived.deobfuscation),
        derived_scan: recordOf(derived.derivedScan),
        classification: recordOf(classified),
      };

      // Every run finishes its settings step before routing, even one that bypasses the Agent.
      const agentConfiguration = yield* Fiber.join(agentConfigured);
      // The comparison is strict, so a threshold of `1` never bypasses the Agent;
      // nor does classification left to the Agent, which records no scores.
      const threshold = attempt.agentBypassThreshold;
      if (
        classification !== null
        && scriptReviewPreAgentAnalysisComplete(preAgent)
        && classification.bypassScore > threshold
      ) {
        return {
          stages: { ...preAgent, agent_review: { outcome: 'not_applicable' } },
          classification,
          agent: {
            kind: 'bypassed',
            bypassScore: classification.bypassScore,
            threshold,
            reason: `The bypass score ${classification.bypassScore} exceeds the threshold ${threshold}`,
          },
          agentConfiguration: NO_AGENT_CONFIGURATION,
          overallReview: null,
          comments: evidence.comments,
        };
      }

      const agentStep: AgentConversationStep = {
        do: (name, callback) => step.do(`review with agent: ${name}`, POLICIES.stage, attempted({
          span: 'agent_review', phase: 'agent_review', policy: POLICIES.stage,
        }, callback)),
        prompt: (name, { timeoutMinutes, ...prompt }) => step.prompt(`review with agent: ${name}`, {
          ...prompt,
          timeout: agentPromptTimeout(timeoutMinutes),
        }),
      };
      // An unavailable Agent, such as one without settings, fails its stage without running.
      const review: StageAttempt<ScriptReviewAgentReview> = agentConfiguration.kind === 'unavailable'
        ? { outcome: 'failed', failure: agentConfiguration.failure }
        : yield* attemptStage(
          'agent_review',
          portStep(() => stages.reviewWithAgent(
            {
              ...stageInput, evidence, classification, settings: agentConfiguration.settings,
              stages: { precheck: reportStage(preAgent.precheck), ...toolStages, classification: reportStage(preAgent.classification) },
            },
            agentStep,
          )),
          (output) => scriptReviewOverallReviewSchema.safeParse(output.overallReview).success
            && scriptReviewStageCommentsValid('agent_review', output.comments, { scriptEntryIds, derivedViews })
            ? output
            : null,
        );
      const agentReview = review.outcome === 'succeeded' ? review.output : null;
      const resolvedIds = agentReview?.resolvedModels ?? [];
      return {
        stages: { ...preAgent, agent_review: recordOf(review) },
        classification,
        agent: agentReview !== null
          ? { kind: 'ran' }
          : { kind: 'not_run', reason: review.outcome === 'failed' ? review.failure.safeMessage : 'Agent review did not run' },
        agentConfiguration: agentConfiguration.kind === 'configured'
          ? {
            models: [{
              role: 'agent',
              id: agentModelId(agentConfiguration.settings),
              ...(resolvedIds.length > 0 ? { resolvedIds: resolvedIds.slice(0, 8) } : {}),
            }],
            references: agentConfiguration.references,
          }
          : NO_AGENT_CONFIGURATION,
        overallReview: agentReview?.overallReview ?? null,
        comments: [...evidence.comments, ...(agentReview?.comments ?? [])],
      };
    });

    const saveReport = Effect.fn('script-review.analysis.save-report')(function* (analysis: Analysis): Effect.fn.Return<SavedReport> {
      const parsed = scriptReviewReportDataSchemaV1.safeParse({
        attemptId: attempt.attemptId,
        submissionId: attempt.submissionId,
        snapshotHash: attempt.snapshotHash,
        stages: reportStages(analysis.stages),
        configuration: {
          reviewConfigurationId: attempt.reviewConfigurationId,
          agentBypassThreshold: attempt.agentBypassThreshold,
          tools: options.configuration.tools,
          models: [...options.configuration.models, ...analysis.agentConfiguration.models],
          references: [...options.configuration.references, ...analysis.agentConfiguration.references],
        },
        classification: analysis.classification,
        agent: analysis.agent,
        overallReview: analysis.overallReview,
        comments: analysis.comments,
      });
      if (!parsed.success) {
        reportFailure(parsed.error, 'report', { code: FAILURES.reportInvalid.code });
        return { report: null, failure: FAILURES.reportInvalid };
      }
      const written = writeScriptReviewReport(options.reportStore, {
        packageRecordId: attempt.packageRecordId,
        report: parsed.data,
      }).pipe(
        Effect.map((descriptor): SavedReport => ({ report: descriptor, failure: null })),
        // Retrying cannot shrink an oversized report or change bytes stored at its path.
        Effect.catchIf(
          (error) => error instanceof ScriptReviewReportTooLargeError || error instanceof ScriptReviewReportIntegrityError,
          (error) => Effect.sync((): SavedReport => {
            const final = error instanceof ScriptReviewReportTooLargeError ? FAILURES.reportTooLarge : FAILURES.reportUnverified;
            reportFailure(error, 'report', { code: final.code });
            return { report: null, failure: final };
          }),
        ),
      );
      return yield* durable('save report', POLICIES.report, {
        span: 'save_report', phase: 'report', code: FAILURES.reportWriteFailed.code,
      }, written).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync((): SavedReport => {
          reportFailure(error, 'report', { code: FAILURES.reportWriteFailed.code });
          return { report: null, failure: FAILURES.reportWriteFailed };
        })),
      );
    });

    const analysis = yield* analyse;
    const saved = yield* saveReport(analysis);
    const settledFailure = selectScriptReviewFailure(analysis.stages, saved.failure);
    const settlement: SettleScriptReviewAttemptRecord = settledFailure === null
      // A missing report is itself a failure, so a complete analysis always has one.
      ? { ...analysisRun, status: 'completed', report: saved.report! }
      : { ...analysisRun, status: 'failed', failure: settledFailure, report: saved.report };
    const releaseAttemptAgent = Effect.suspend(() => {
      const { releaseAgent } = options;
      if (releaseAgent === undefined) return Effect.void;
      return durable('release agent', POLICIES.persistence, {
        span: 'release_agent', phase: 'release', level: 'warning',
      }, portStep(() => releaseAgent())).pipe(
        Effect.catchDefect(Effect.fail),
        // The outcome is persisted; leftover Agent state only costs storage.
        Effect.catch((error) => Effect.sync(() => reportFailure(error, 'release', { level: 'warning' }))),
      );
    });

    /**
     * Deletes the report this run wrote for an attempt that left with its
     * unpublished package, which no package cleanup recorded. A failure is
     * reported and leaves the object behind.
     */
    function discardOrphanedReport(report: ScriptReviewReportDescriptor | null): Effect.Effect<void> {
      if (report === null) return Effect.void;
      return durable('discard orphaned report', POLICIES.report, {
        span: 'discard_report', phase: 'discard', level: 'warning',
      }, deleteScriptReviewReport(options.reportStore, {
        packageRecordId: attempt.packageRecordId,
        attemptId: attempt.attemptId,
        submissionId: attempt.submissionId,
        report,
      })).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => reportFailure(error, 'discard', { level: 'warning' }))),
      );
    }

    const settled = yield* persist('settle analysis', 'settle', (transaction) => (
      persistence.settleAttempt(transaction, settlement)
    ));
    if (!settled.ok) {
      reportFailure(new Error('Script Review analysis attempt was not settled'), 'settle', {
        code: settled.code,
        level: 'warning',
      });
      // Attempt IDs are never reused, so a missing attempt left with its
      // package. Another run's attempt keeps its Agent and the shared report path.
      if (settled.code === 'not_found') {
        yield* discardOrphanedReport(saved.report);
        yield* releaseAttemptAgent;
      }
      return Object.freeze({ attemptId: attempt.attemptId, status: 'rejected' as const });
    }
    yield* releaseAttemptAgent;
    return Object.freeze({ attemptId: attempt.attemptId, status: settlement.status });
  }));
}
