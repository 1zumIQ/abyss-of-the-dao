import 'server-only';

import { tavernHelperScriptModule } from '@daoyuan/rules/entry';

import {
  buildScriptReviewDecisionsRequests,
  decodeScriptReviewDecisions,
  SCRIPT_REVIEW_CLASSIFIER_MODEL,
  SCRIPT_REVIEW_QUESTION_SET_ID,
  type ScriptReviewClassifier,
  type ScriptReviewDecisionsRequest,
} from './classifier';
import { readScriptReviewStageSources, type ScriptReviewSourceReader } from './script-sources';
import {
  SCRIPT_REVIEW_MODEL_REQUEST_RETRY,
  SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  SCRIPT_REVIEW_STAGE_BUDGET_MS,
  scriptReviewStageFailed as failed,
  type ScriptReviewClassificationOutput,
  type ScriptReviewNotAttempted,
  type ScriptReviewStageFailed as Failed,
  type ScriptReviewStages,
} from './stages';

/** One minute per request attempt. */
const REQUEST_MS = 60_000;
/** A request and its gateway retries, which starts only while the stage budget still covers it. */
const REQUEST_BUDGET_MS = SCRIPT_REVIEW_MODEL_REQUEST_RETRY.maxAttempts * REQUEST_MS
  + (2 ** (SCRIPT_REVIEW_MODEL_REQUEST_RETRY.maxAttempts - 1) - 1) * SCRIPT_REVIEW_MODEL_REQUEST_RETRY.retryDelayMs;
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

function inputTooLarge(entryId: string): ScriptReviewNotAttempted {
  const { failure } = failed(
    'CLASSIFICATION_INPUT_TOO_LARGE',
    false,
    `Script ${entryId} has too many static-analysis findings for the risk classifier`,
  );
  return { outcome: 'not_attempted', detail: failure.safeMessage, failure };
}

/** The authored line where a script's Tavern Helper module text starts. */
function moduleStartLine(content: string, offset: number): number {
  return content.slice(0, offset).split('\n').length;
}

/** The highest probability each question received across one script's parts. */
function highestRisks(parts: readonly Classified[]): Classified {
  const [first, ...rest] = parts;
  return {
    outcome: 'succeeded',
    script: {
      entryId: first!.script.entryId,
      risks: first!.script.risks.map(({ questionId, probability }) => ({
        questionId,
        probability: Math.max(probability, ...rest.map(({ script }) => (
          script.risks.find((risk) => risk.questionId === questionId)!.probability
        ))),
      })),
    },
  };
}

/**
 * The classification stage asks the fixed risk questions of every script from
 * its verified frozen source and its tool findings: one Decisions request for
 * a script that fits the model, or one per consecutive part of a larger one,
 * whose highest probability per question applies. Nothing is truncated. A
 * script whose findings alone leave no room for code is not sent: the stage
 * is not attempted and the Agent reviews the submission unclassified.
 */
export function createScriptReviewClassificationStage<Transaction>(options: ScriptReviewSourceReader<Transaction> & Readonly<{
  classifier: ScriptReviewClassifier;
  now?: () => number;
}>): Pick<ScriptReviewStages, 'classify'> {
  const now = options.now ?? Date.now;

  return Object.freeze({
    async classify(input) {
      const scripts = await readScriptReviewStageSources(options, input);
      if (scripts === null) return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };
      const requests: ScriptRequest[] = [];
      for (const { entryId, content } of scripts) {
        const module = tavernHelperScriptModule(content);
        const parts = buildScriptReviewDecisionsRequests({
          code: module.code,
          startLine: moduleStartLine(content, module.offset),
          findings: input.evidence.comments.filter((comment) => comment.entryId === entryId),
        });
        // Classification covers every script or none, so nothing is sent when one cannot be.
        if (parts === null) return inputTooLarge(entryId);
        requests.push(...parts.map((request) => ({ entryId, request })));
      }

      const deadline = now() + SCRIPT_REVIEW_STAGE_BUDGET_MS;
      async function classifyScript({ entryId, request }: ScriptRequest): Promise<Classified | Failed> {
        // A request the budget cannot cover would end as a gateway error and a step retry, not a timeout.
        if (deadline - now() < REQUEST_BUDGET_MS) return FAILURES.timeout;
        const result = await options.classifier.decide({
          model: SCRIPT_REVIEW_CLASSIFIER_MODEL,
          request,
          metadata: { attemptId: input.attemptId, entryId, questionSetId: SCRIPT_REVIEW_QUESTION_SET_ID },
          timeoutMs: REQUEST_MS,
          retries: SCRIPT_REVIEW_MODEL_REQUEST_RETRY,
        });
        if (result.kind === 'unavailable') return FAILURES.unavailable;
        const answer = decodeScriptReviewDecisions(result.body);
        switch (answer.kind) {
          case 'model_mismatch':
            return FAILURES.modelMismatch;
          case 'refused':
            return refused(entryId);
          case 'answered':
            return { outcome: 'succeeded', script: { entryId, risks: [...answer.risks] } };
        }
      }

      // A bounded pool that starts no request after the first failure; the
      // failure reported is the first in script order, and a thrown error
      // rethrows only once no request is still in flight.
      // Sparse once the pool halts: requests after the failure never started.
      const results: (Classified | Failed | undefined)[] = [];
      const errors: unknown[] = [];
      let halted = false;
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, requests.length) }, async () => {
        while (!halted && next < requests.length) {
          const index = next;
          next += 1;
          try {
            const result = await classifyScript(requests[index]!);
            results[index] = result;
            if (result.outcome === 'failed') halted = true;
          } catch (error) {
            errors.push(error);
            halted = true;
          }
        }
      }));
      if (errors.length > 0) throw errors[0];
      const failure = results.find((result): result is Failed => result?.outcome === 'failed');
      if (failure !== undefined) return failure;
      // Every request answered; the core still checks that each script is covered exactly once.
      const answered = results.flatMap((result) => result?.outcome === 'succeeded' ? [result] : []);
      return {
        outcome: 'succeeded',
        output: {
          questionSetId: SCRIPT_REVIEW_QUESTION_SET_ID,
          scripts: scripts.map(({ entryId }) => highestRisks(
            answered.filter(({ script }) => script.entryId === entryId),
          ).script),
        },
      };
    },
  });
}
