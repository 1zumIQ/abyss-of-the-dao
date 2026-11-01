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
import { readScriptReviewSubject, type ScriptReviewSubjectReader } from './script-sources';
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
/**
 * The requests the stage budget covers when each uses its full one-minute
 * timeout once. A submission that needs more could never finish in time, so it
 * is not sent rather than failing as a retryable timeout on every attempt.
 */
export const SCRIPT_REVIEW_CLASSIFIER_MAX_REQUESTS = CONCURRENCY
  * (Math.floor((SCRIPT_REVIEW_STAGE_BUDGET_MS - REQUEST_BUDGET_MS) / REQUEST_MS) + 1);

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

function inputTooLarge(message: string): ScriptReviewNotAttempted {
  const { failure } = failed('CLASSIFICATION_INPUT_TOO_LARGE', false, message);
  return { outcome: 'not_attempted', detail: failure.safeMessage, failure };
}

/** The authored line where a script's Tavern Helper module text starts. */
function moduleStartLine(content: string, offset: number): number {
  return content.slice(0, offset).split('\n').length;
}

/** The highest probability each question received across one script's answered parts. */
function highestRisks([first, ...rest]: readonly [Classified, ...Classified[]]): Classified['script'] {
  return {
    entryId: first.script.entryId,
    risks: first.script.risks.map(({ questionId, probability }) => ({
      questionId,
      probability: Math.max(probability, ...rest.map(({ script }) => (
        script.risks.find((risk) => risk.questionId === questionId)!.probability
      ))),
    })),
  };
}

/**
 * The classification stage asks the fixed risk questions of every script from
 * its verified frozen source, authored fields, package claims, tool findings
 * and check outcomes: one Decisions request for a script that fits the model,
 * or one per consecutive part of a larger one, whose highest probability per
 * question applies. Nothing is truncated. A part is judged without the other
 * parts, so a script classified in parts is reported as such and its scores
 * never bypass the Agent. When a script's other evidence leaves no room for
 * code, or the submission needs more requests than the budget covers, nothing
 * is sent: the stage is not attempted and the Agent reviews the submission
 * unclassified.
 */
export function createScriptReviewClassificationStage<Transaction>(options: ScriptReviewSubjectReader<Transaction> & Readonly<{
  classifier: ScriptReviewClassifier;
  now?: () => number;
}>): Pick<ScriptReviewStages, 'classify'> {
  const now = options.now ?? Date.now;

  return Object.freeze({
    async classify(input) {
      const subject = await readScriptReviewSubject(options, input);
      if (subject === null) return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };
      const { scripts } = subject;
      const requests: ScriptRequest[] = [];
      const partialEntryIds: string[] = [];
      for (const { entryId, content, ...fields } of scripts) {
        const module = tavernHelperScriptModule(content);
        const built = buildScriptReviewDecisionsRequests({
          code: module.code,
          startLine: moduleStartLine(content, module.offset),
          fields,
          package: { summary: subject.summary, readme: subject.readme },
          stages: input.stages,
          findings: input.evidence.comments.filter((comment) => comment.entryId === entryId),
        });
        // Classification covers every script or none, so nothing is sent when one cannot be.
        if (built.kind === 'too_large') {
          return inputTooLarge(`Script ${entryId} has too much evidence besides its code for the risk classifier`);
        }
        if (built.kind === 'whole') {
          requests.push({ entryId, request: built.request });
        } else {
          partialEntryIds.push(entryId);
          requests.push(...built.requests.map((request) => ({ entryId, request })));
        }
      }
      if (requests.length > SCRIPT_REVIEW_CLASSIFIER_MAX_REQUESTS) {
        return inputTooLarge(`The scripts need ${requests.length} risk classifier requests, more than the `
          + `${SCRIPT_REVIEW_CLASSIFIER_MAX_REQUESTS} its time budget covers`);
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
      // Every request answered; a script without an answer is left out, and the
      // core's check that each script is covered exactly once rejects the output.
      const answered = results.flatMap((result) => result?.outcome === 'succeeded' ? [result] : []);
      return {
        outcome: 'succeeded',
        output: {
          questionSetId: SCRIPT_REVIEW_QUESTION_SET_ID,
          scripts: scripts.flatMap(({ entryId }) => {
            const parts = answered.filter(({ script }) => script.entryId === entryId);
            return parts.length === 0 ? [] : [highestRisks(parts as [Classified, ...Classified[]])];
          }),
          ...(partialEntryIds.length === 0 ? {} : { partialEntryIds }),
        },
        ...(partialEntryIds.length === 0 ? {} : {
          detail: `${partialEntryIds.length} script(s) were classified in parts, so the scores cannot bypass the Agent`,
        }),
      };
    },
  });
}
