import 'server-only';

import * as z from 'zod';

import { scriptReviewCommentSchema } from '@daoyuan/script-review/domain/report';
import type { ScriptReviewSubject } from '@daoyuan/script-review/server/persistence';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  buildScriptReviewExcerptDecisionsRequest,
  classifyScriptReview,
  SCRIPT_REVIEW_CLASSIFIER_REQUEST_BUDGET,
  SCRIPT_REVIEW_QUESTION_SET_ID,
  SCRIPT_REVIEW_RISK_QUESTIONS,
  scriptReviewClassifierContext,
  type ScriptReviewClassifier,
  type ScriptReviewClassifierExcerpt,
  type ScriptReviewDecisionsAnswer,
} from './classifier';
import { lineStarts } from './source-text';
import type { ScriptReviewEvidence, ScriptReviewPreAgentStages } from './stages';

/** The tool that runs the risk classifier on lines the Agent chooses. */
export const SCRIPT_REVIEW_CLASSIFIER_TOOL = 'classify_risk';

/** Classifier calls one attempt's Agent may make; each is billed and may carry the whole request budget. */
export const SCRIPT_REVIEW_AGENT_CLASSIFIER_CALLS = 16;

/** Where a script's classifier input sits under the materials root. */
export function scriptReviewClassifierInputPath(entryId: string): string {
  return `evidence/classifier-input/${entryId}.json`;
}

const classifierInputSchema = z.object({
  context: z.array(z.object({ type: z.literal('input_text'), text: z.string() })),
});

/**
 * Each script's classifier input, which the materials carry when
 * classification was left to the Agent: the evidence the stage would have
 * sent, with original-view findings on authored lines as the Agent cites
 * them, and the questions it answers.
 */
export function scriptReviewAgentClassifierFiles(input: Readonly<{
  subject: ScriptReviewSubject;
  evidence: ScriptReviewEvidence;
  stages: ScriptReviewPreAgentStages;
}>): readonly Readonly<{ path: string; content: string }>[] {
  return input.subject.scripts.map((script) => ({
    path: scriptReviewClassifierInputPath(script.entryId),
    content: `${JSON.stringify({
      note: `What \`${SCRIPT_REVIEW_CLASSIFIER_TOOL}\` sends with the lines you choose, after its fixed framing. `
        + 'Its probabilities are triage hints for those lines alone, not findings or safety confidence.',
      questionSetId: SCRIPT_REVIEW_QUESTION_SET_ID,
      questions: SCRIPT_REVIEW_RISK_QUESTIONS,
      context: scriptReviewClassifierContext(script, input, 1),
    }, null, 2)}\n`,
  }));
}

export const scriptReviewClassifierToolInputSchema = z.object({
  entryId: z.string().min(1).describe('An analysed script entry ID from INDEX.md'),
  view: scriptReviewCommentSchema.shape.view.describe('`original` for source.txt, or a listed derived view'),
  startLine: z.number().int().positive().describe('The first 1-based line to classify'),
  endLine: z.number().int().positive().describe('The last 1-based line to classify, inclusive'),
});

export type ScriptReviewClassifierToolInput = z.infer<typeof scriptReviewClassifierToolInputSchema>;

export type ScriptReviewAgentClassification =
  | Readonly<{
      ok: true;
      questionSetId: string;
      risks: Extract<ScriptReviewDecisionsAnswer, { kind: 'answered' }>['risks'];
    }>
  | Readonly<{ ok: false; problem: string }>;

/**
 * Classifies lines the Agent chose from one view of a script, with the whole
 * script's stored classifier input. A range beyond the request budget or
 * outside the view is refused without counting a call; otherwise one of the
 * attempt's calls is counted before the request, whatever it answers.
 * Gateway and transport errors, and a malformed answer, throw for the tool
 * call to fail.
 */
export const classifyScriptReviewAgentExcerpt = Effect.fn('script-review.classify-script-review-agent-excerpt')(function* (
  input: ScriptReviewClassifierToolInput,
  runtime: Readonly<{
    attemptId: string;
    signal?: AbortSignal;
    classifier: ScriptReviewClassifier;
    /** The text of a view of a script, or `null` when it has no such view. */
    readView(entryId: string, view: ScriptReviewClassifierToolInput['view']): Promise<string | null>;
    /** The script's stored classifier input, or `null` when the materials carry none. */
    readInput(entryId: string): Promise<string | null>;
    /** Counts one classifier call, unless `limit` are already counted for the attempt. */
    takeCall(limit: number): boolean;
  }>,
): Effect.fn.Return<ScriptReviewAgentClassification, unknown> {
  const { entryId, view, startLine, endLine } = input;
  const stored = yield* portStep(() => runtime.readInput(entryId));
  if (stored === null) {
    return { ok: false, problem: `Script ${entryId} has no classifier input; only listed scripts can be classified, and only when classification was left to you` };
  }
  const { context } = classifierInputSchema.parse(JSON.parse(stored));
  const text = yield* portStep(() => runtime.readView(entryId, view));
  if (text === null) return { ok: false, problem: `Script ${entryId} has no such view` };
  const starts = lineStarts(text, /\n/gu);
  if (endLine < startLine) return { ok: false, problem: `Line ${endLine} comes before line ${startLine}` };
  if (endLine > starts.length) return { ok: false, problem: `Line ${endLine} does not exist; the view has ${starts.length} lines` };

  const excerpt: ScriptReviewClassifierExcerpt = {
    view: view.kind === 'original' ? 'original' : view.derivedViewId,
    startLine,
    endLine,
    lines: starts.length,
    code: text.slice(starts[startLine - 1], endLine < starts.length ? starts[endLine]! - 1 : text.length),
  };
  if (excerpt.code.trim() === '') return { ok: false, problem: `Lines ${startLine}-${endLine} are empty` };
  const built = buildScriptReviewExcerptDecisionsRequest(excerpt, context);
  if (built.kind === 'too_large') {
    if (buildScriptReviewExcerptDecisionsRequest({ ...excerpt, code: '' }, context).kind === 'too_large') {
      return { ok: false, problem: `Script ${entryId}'s evidence besides code alone exceeds the ${SCRIPT_REVIEW_CLASSIFIER_REQUEST_BUDGET}-byte request budget, so no lines of it can be classified` };
    }
    return {
      ok: false,
      problem: startLine === endLine
        ? `Line ${startLine} alone exceeds the ${SCRIPT_REVIEW_CLASSIFIER_REQUEST_BUDGET}-byte request budget; choose lines from a listed derived view instead`
        : `Lines ${startLine}-${endLine} need a request over the ${SCRIPT_REVIEW_CLASSIFIER_REQUEST_BUDGET}-byte budget; classify fewer lines`,
    };
  }
  runtime.signal?.throwIfAborted();
  if (!runtime.takeCall(SCRIPT_REVIEW_AGENT_CLASSIFIER_CALLS)) {
    return { ok: false, problem: `All ${SCRIPT_REVIEW_AGENT_CLASSIFIER_CALLS} classifier calls of this attempt are used` };
  }

  const answer = yield* classifyScriptReview(runtime.classifier, {
    attemptId: runtime.attemptId,
    signal: runtime.signal,
    entryId,
    request: built.request,
  });
  switch (answer.kind) {
    case 'timed_out':
      return { ok: false, problem: 'The risk classifier timed out' };
    case 'unavailable':
      return { ok: false, problem: 'The risk classifier is not available' };
    case 'model_mismatch':
      return { ok: false, problem: 'The risk classifier answered with an unexpected model' };
    case 'refused':
      return { ok: false, problem: `The risk classifier declined to classify lines ${startLine}-${endLine}` };
    case 'answered':
      return { ok: true, questionSetId: SCRIPT_REVIEW_QUESTION_SET_ID, risks: answer.risks };
  }
});
