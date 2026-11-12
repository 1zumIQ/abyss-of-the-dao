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

/**
 * The classification stage asks the fixed risk questions of every script from
 * its verified frozen source, authored fields, package claims, tool findings
 * and check outcomes, one Decisions request per script. When a script's
 * request exceeds the byte budget, nothing is truncated or sent: the stage is
 * not applicable, the Agent must review the submission and classifies the
 * lines it chooses itself, so the scores never bypass it.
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
      for (const script of scripts) {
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

      const deadline = now() + SCRIPT_REVIEW_STAGE_BUDGET_MS;
      async function classifyScript({ entryId, request }: ScriptRequest): Promise<Classified | Failed> {
        // A request the budget cannot cover would end as a gateway error and a step retry, not a timeout.
        if (deadline - now() < REQUEST_BUDGET_MS) return FAILURES.timeout;
        const answer = await classifyScriptReviewRequest(options.classifier, {
          attemptId: input.attemptId,
          entryId,
          request,
        });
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
      return {
        outcome: 'succeeded',
        output: {
          questionSetId: SCRIPT_REVIEW_QUESTION_SET_ID,
          scripts: results.flatMap((result) => result?.outcome === 'succeeded' ? [result.script] : []),
        },
      };
    },
  });
}
