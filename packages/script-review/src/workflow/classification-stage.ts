import 'server-only';

import { AGENT_MODEL_REQUEST_RETRY } from '@daoyuan/agent-runtime/model-retry';
import { tavernHelperScriptModule } from '@daoyuan/rules/entry';

import {
  buildScriptReviewDecisionsRequest,
  classifyScriptReviewRequest,
  SCRIPT_REVIEW_CLASSIFIER_REQUEST_BUDGET,
  SCRIPT_REVIEW_CLASSIFIER_REQUEST_MS,
  SCRIPT_REVIEW_QUESTION_SET_ID,
  scriptReviewClassifierContext,
  type ScriptReviewClassifier,
  type ScriptReviewDecisionsRequest,
} from './classifier';
import { readScriptReviewSubject, type ScriptReviewSubjectReader } from './script-sources';
import {
  SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  SCRIPT_REVIEW_STAGE_BUDGET_MS,
  scriptReviewStageFailed as failed,
  type ScriptReviewClassificationOutput,
  type ScriptReviewStageFailed as Failed,
  type ScriptReviewStages,
} from './stages';

/** A request and its gateway retries, which starts only while the stage budget still covers it. */
const REQUEST_BUDGET_MS = AGENT_MODEL_REQUEST_RETRY.maxAttempts * SCRIPT_REVIEW_CLASSIFIER_REQUEST_MS
  + (2 ** (AGENT_MODEL_REQUEST_RETRY.maxAttempts - 1) - 1) * AGENT_MODEL_REQUEST_RETRY.retryDelayMs;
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

async function prepareRequests<Transaction>(
  reader: ScriptReviewSubjectReader<Transaction>,
  input: ClassifyInput,
): Promise<Prepared> {
  const subject = await readScriptReviewSubject(reader, input);
  if (subject === null) return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };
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
    async classify(input, step) {
      /**
       * Every script's request, or the outcome that sends none. Each step
       * that needs them reads the verified source itself; within one
       * invocation they share a read, which a failure clears for the retry.
       */
      let preparing: Promise<Prepared> | undefined;
      function prepare(): Promise<Prepared> {
        preparing ??= prepareRequests(options, input).catch((error: unknown) => {
          preparing = undefined;
          throw error;
        });
        return preparing;
      }

      const planned = await step.do('plan', async (): Promise<Planned> => {
        const prepared = await prepare();
        return prepared.outcome === 'prepared'
          ? { outcome: 'planned', scripts: prepared.requests.length, deadline: now() + SCRIPT_REVIEW_STAGE_BUDGET_MS }
          : prepared;
      });
      if (planned.outcome !== 'planned') return planned;
      const { deadline } = planned;

      /** One script's durable step, so a retry or replay asks the classifier again only for this script. */
      function classifyScript(index: number): Promise<ScriptResult> {
        return step.do(String(index), async (): Promise<ScriptResult> => {
          const prepared = await prepare();
          // The plan saw every request, so a source unreadable since then fails the script.
          const script = prepared.outcome === 'prepared' ? prepared.requests[index] : undefined;
          if (script === undefined) return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };
          // A request the budget cannot cover is not started, so the stage times out visibly instead.
          const remaining = deadline - now();
          if (remaining < REQUEST_BUDGET_MS) return FAILURES.timeout;
          const { entryId, request } = script;
          // The gateway waits out its final attempt whatever its request
          // timeout, so the stage deadline aborts the call, retries included.
          // The timer is cleared once the call settles, so none outlives it.
          const abort = new AbortController();
          const timer = setTimeout(() => {
            abort.abort(new DOMException('The classification stage deadline passed', 'TimeoutError'));
          }, remaining);
          let answer: Awaited<ReturnType<typeof classifyScriptReviewRequest>>;
          try {
            answer = await classifyScriptReviewRequest(options.classifier, {
              attemptId: input.attemptId,
              entryId,
              request,
              signal: abort.signal,
            });
          } catch (error) {
            if (abort.signal.aborted) return FAILURES.timeout;
            throw error;
          } finally {
            clearTimeout(timer);
          }
          switch (answer.kind) {
            case 'unavailable':
              return FAILURES.unavailable;
            case 'model_mismatch':
              return FAILURES.modelMismatch;
            case 'refused':
              return refused(entryId);
            case 'answered':
              return { outcome: 'succeeded', script: { entryId, risks: [...answer.risks] } };
          }
        });
      }

      // A bounded pool that starts no script after the first failure or
      // error, and settles once no script is still in flight. The outcome
      // reported is the first failure or error in script order.
      // Sparse once the pool halts: scripts after the failure never started.
      const results: (Readonly<{ result: ScriptResult }> | Readonly<{ error: unknown }> | undefined)[] = [];
      let halted = false;
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, planned.scripts) }, async () => {
        while (!halted && next < planned.scripts) {
          const index = next;
          next += 1;
          try {
            const result = await classifyScript(index);
            results[index] = { result };
            if (result.outcome === 'failed') halted = true;
          } catch (error) {
            results[index] = { error };
            halted = true;
          }
        }
      }));
      const scripts: Classified['script'][] = [];
      for (const settled of results) {
        if (settled === undefined) continue;
        if ('error' in settled) throw settled.error;
        if (settled.result.outcome === 'failed') return settled.result;
        scripts.push(settled.result.script);
      }
      return { outcome: 'succeeded', output: { questionSetId: SCRIPT_REVIEW_QUESTION_SET_ID, scripts } };
    },
  });
}
