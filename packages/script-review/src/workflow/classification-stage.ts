import 'server-only';

import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Result from 'effect/Result';

import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { tavernHelperScriptModule } from '@daoyuan/rules/entry';

import {
  buildScriptReviewDecisionsRequest,
  classifyScriptReview,
  SCRIPT_REVIEW_CLASSIFIER_REQUEST_BUDGET,
  SCRIPT_REVIEW_CLASSIFIER_CALL_BUDGET_MS,
  SCRIPT_REVIEW_QUESTION_SET_ID,
  scriptReviewClassifierContext,
  type ScriptReviewClassifier,
  type ScriptReviewDecisionsRequest,
} from './classifier';
import { durableStep } from './durable-step';
import { reportScriptReviewStageFailure, ScriptReviewStageIncident } from './stage-incident';
import { readScriptReviewSubject, type ScriptReviewSubjectReader } from './script-sources';
import {
  SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  SCRIPT_REVIEW_STAGE_BUDGET_MS,
  scriptReviewStageFailed as failed,
  type ScriptReviewClassificationOutput,
  type ScriptReviewStageFailed as Failed,
  type ScriptReviewStages,
} from './stages';

/** Requests in flight at once, below the Workers limit of six open connections. */
const CONCURRENCY = 4;

type Classified = Readonly<{
  outcome: 'succeeded';
  script: ScriptReviewClassificationOutput['scripts'][number];
}>;
type ScriptRequest = Readonly<{ entryId: string; request: ScriptReviewDecisionsRequest }>;

const FAILURES = {
  unavailable: failed('CLASSIFIER_UNAVAILABLE', true, 'The risk classifier is not available'),
  timeout: failed('CLASSIFICATION_TIMEOUT', true, 'The risk classifier ran out of time for this submission'),
  modelMismatch: failed('CLASSIFIER_MODEL_MISMATCH', true, 'The risk classifier answered with an unexpected model'),
} as const;

function refused(entryId: string): Failed {
  return failed('CLASSIFICATION_REFUSED', false, `The risk classifier declined to classify script ${entryId}`);
}

/** The authored line where a script's Tavern Helper module text starts. */
function moduleStartLine(content: string, offset: number): number {
  return content.slice(0, offset).split('\n').length;
}

type ClassifyInput = Parameters<ScriptReviewStages['classify']>[0];
/** Every script's request in script order, or the outcome that sends none. */
type Prepared =
  | Readonly<{ outcome: 'prepared'; requests: readonly ScriptRequest[] }>
  | Failed
  | Readonly<{ outcome: 'not_applicable'; detail: string }>;
/**
 * The `plan` step's output: requests are rebuilt from the source, never
 * recorded. The deadline is, so every script step, retry and replay shares it.
 */
type Planned =
  | Exclude<Prepared, Readonly<{ outcome: 'prepared' }>>
  | Readonly<{ outcome: 'planned'; scripts: number; deadline: number }>;
/** A script step's output, which a replay reads back instead of asking again. */
type ScriptResult = Classified | Failed;

function prepareRequests<Transaction>(
  reader: ScriptReviewSubjectReader<Transaction>,
  input: ClassifyInput,
): Effect.Effect<Prepared, unknown> {
  return Effect.gen(function* (): Effect.fn.Return<Prepared, unknown> {
    const read = yield* readScriptReviewSubject(reader, input);
    if (!read.ok) return { outcome: 'failed', failure: read.failure };
    const subject = read.value;
    const requests: ScriptRequest[] = [];
    for (const script of subject.scripts) {
      const { entryId, content } = script;
      const module = tavernHelperScriptModule(content);
      const context = scriptReviewClassifierContext(
        script, { subject, evidence: input.evidence, stages: input.stages }, moduleStartLine(content, module.offset),
      );
      const built = buildScriptReviewDecisionsRequest(module.code, context);
      // Classification covers every script or none, so nothing is sent when one cannot be.
      if (built.kind === 'too_large') {
        return {
          outcome: 'not_applicable',
          detail: `Script ${entryId} needs a request over the risk classifier's `
            + `${SCRIPT_REVIEW_CLASSIFIER_REQUEST_BUDGET}-byte budget, `
            + 'so no script is classified here and the Agent classifies the lines it chooses',
        };
      }
      requests.push({ entryId, request: built.request });
    }
    return { outcome: 'prepared', requests };
  });
}

/**
 * The classification stage asks the fixed risk questions of every script from
 * its verified frozen source, authored fields, package claims, tool findings
 * and check outcomes, one Decisions request per script, each in its own
 * durable step: a retry or replay asks again only for the script whose step
 * did not finish. When a script's request exceeds the byte budget, nothing is
 * truncated or sent: the stage is not applicable, the Agent must review the
 * submission and classifies the lines it chooses itself, so the scores never
 * bypass it.
 */
export function createScriptReviewClassificationStage<Transaction>(options: ScriptReviewSubjectReader<Transaction> & Readonly<{
  classifier: ScriptReviewClassifier;
  now?: () => number;
}>): Pick<ScriptReviewStages, 'classify'> {
  const now = options.now ?? Date.now;

  return Object.freeze({
    classify(input, step) {
      /**
       * Every script's request, or the outcome that sends none. Each step
       * that needs them reads the verified source itself; within one
       * invocation they share a read, which a failure clears for the retry.
       * A step that stops waiting leaves the shared read to the others.
       */
      let preparing: Fiber.Fiber<Prepared, unknown> | undefined;
      const prepare = Effect.suspend(() => {
        // The joiners receive its failure, so the shared read reports none of its own.
        const reading = preparing ??= fork(prepareRequests(options, input), { onFailure: () => undefined });
        return Fiber.join(reading).pipe(Effect.onError((cause) => Effect.sync(() => {
          if (!Cause.hasInterruptsOnly(cause) && preparing === reading) preparing = undefined;
        })));
      });

      /** One script's durable step, so a retry or replay asks the classifier again only for this script. */
      function classifyScript(index: number, deadline: number): Effect.Effect<ScriptResult, unknown> {
        return durableStep(step, String(index), Effect.gen(function* (): Effect.fn.Return<ScriptResult, unknown> {
          const prepared = yield* prepare;
          // The plan saw every request, so a source unreadable since then fails the script.
          const script = prepared.outcome === 'prepared' ? prepared.requests[index] : undefined;
          if (script === undefined) return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };
          // A request the budget cannot cover is not started, so the stage times out visibly instead.
          const remaining = deadline - now();
          if (remaining < SCRIPT_REVIEW_CLASSIFIER_CALL_BUDGET_MS) return FAILURES.timeout;
          const { entryId, request } = script;
          const answer = yield* classifyScriptReview(options.classifier, {
            attemptId: input.attemptId, entryId, request, budgetMs: remaining,
          });
          switch (answer.kind) {
            case 'timed_out':
              reportScriptReviewStageFailure(new ScriptReviewStageIncident('classifier', answer.kind), input);
              return FAILURES.timeout;
            case 'unavailable':
              return FAILURES.unavailable;
            case 'model_mismatch':
              reportScriptReviewStageFailure(new ScriptReviewStageIncident('classifier', answer.kind), input);
              return FAILURES.modelMismatch;
            case 'refused':
              return refused(entryId);
            case 'answered':
              return { outcome: 'succeeded', script: { entryId, risks: [...answer.risks] } };
          }
        }));
      }

      return runPromise(Effect.gen(function* () {
        const planned = yield* durableStep(step, 'plan', Effect.map(prepare, (prepared): Planned => (
          prepared.outcome === 'prepared'
            ? { outcome: 'planned', scripts: prepared.requests.length, deadline: now() + SCRIPT_REVIEW_STAGE_BUDGET_MS }
            : prepared
        )));
        if (planned.outcome !== 'planned') return planned;
        const { deadline } = planned;

        // A bounded pool that starts no script after the first failure or
        // error, and settles once no script is still in flight. The outcome
        // reported is the first failure or error in script order.
        const results: (ScriptResult | { outcome: 'threw'; error: unknown })[] = [];
        let halted = false;
        let next = 0;
        const worker = Effect.gen(function* () {
          while (!halted && next < planned.scripts) {
            const index = next;
            next += 1;
            const result = yield* Effect.result(classifyScript(index, deadline));
            if (Result.isFailure(result)) {
              results[index] = { outcome: 'threw', error: result.failure };
              halted = true;
            } else {
              results[index] = result.success;
              if (result.success.outcome === 'failed') halted = true;
            }
          }
        });
        yield* Effect.all(
          Array.from({ length: Math.min(CONCURRENCY, planned.scripts) }, () => worker),
          { concurrency: 'unbounded', discard: true },
        );
        const scripts: Classified['script'][] = [];
        for (const result of results) {
          if (result.outcome === 'threw') return yield* Effect.fail(result.error);
          if (result.outcome === 'failed') return result;
          scripts.push(result.script);
        }
        return { outcome: 'succeeded', output: { questionSetId: SCRIPT_REVIEW_QUESTION_SET_ID, scripts } } as const;
      }));
    },
  });
}
