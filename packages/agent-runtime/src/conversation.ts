import 'server-only';

import type { z } from 'zod';

import { AGENT_TURN_UNRECOVERED_MESSAGE } from '@daoyuan/agent-runtime/model-retry';

/** How many times one conversation may send an answer back before its failure stands, unless its task sets another bound. */
const AGENT_ANSWER_RETURNS = 2;
/**
 * The most problem lines one return carries. A large answer can fail in many
 * places; the rest are summarized, and the gate's next check reports them again.
 */
const AGENT_RETURNED_PROBLEM_LINES = 100;
/** What a return asks for unless the gate names a narrower correction. */
const COMPLETE_ANSWER_REQUEST = 'Correct these and give your complete answer again.';

/**
 * The durable steps a gated conversation needs, which the task's Workflow
 * adapts its own step to: it bounds their retries and the prompt's timeout.
 */
export type AgentConversationStep = Readonly<{
  do<Result>(name: string, callback: () => Promise<Result>): Promise<Result>;
  prompt<Schema extends z.ZodObject>(
    name: string,
    options: Readonly<{ prompt: string; output: Schema; timeoutMinutes: number }>,
  ): Promise<z.infer<Schema>>;
}>;

/**
 * A gate's decision: the conversation's result, or problems to send back, with
 * the result if they stay unsolved. A gate that keeps the parts of an answer
 * that passed names in `request` what the next answer gives instead of the
 * complete answer, such as only the parts still missing or refused.
 */
export type AgentAnswerVerdict<Result> =
  | Readonly<{ accepted: Result }>
  | Readonly<{ returned: readonly string[]; failure: Result; request?: string }>;

/** The message that returns problems to the Agent, which starts its next round. */
function agentAnswerReturnMessage(problems: readonly string[], request: string): string {
  const shown = problems.slice(0, AGENT_RETURNED_PROBLEM_LINES);
  const more = problems.length - shown.length;
  return [
    'Your answer was not accepted:',
    ...shown.map((problem) => `- ${problem}`),
    ...(more > 0 ? [`- …and ${more} more problems of the same answer`] : []),
    request,
  ].join('\n');
}

/** Schema failures as problem lines, for the gate and the Agent's own check alike. */
export function agentAnswerIssueLines(issues: z.ZodError['issues']): readonly string[] {
  return issues.map(({ path, message }) => `${path.join('.') || 'answer'}: ${message}`);
}

/** The problems of a turn that reached the model but gave no usable answer, or `null` for any other error. */
function unusableAnswerProblems(error: unknown): readonly string[] | null {
  if (!(error instanceof Error)) return null;
  if (error.name === 'ThinkPromptValidationError') {
    const { issues } = (error.cause ?? {}) as Partial<Pick<z.ZodError, 'issues'>>;
    return issues === undefined ? ['The answer does not match the required schema.'] : agentAnswerIssueLines(issues);
  }
  // The SDKs' messages are all these failures carry: Think's for a turn that
  // called no final-answer tool, the AI SDK's for a step whose tool choice the
  // model ignored.
  if (error.name === 'ThinkPromptError' && (
    error.message.startsWith('Model ended the turn without calling')
    || error.message.startsWith('Model response did not contain a')
  )) {
    return ['You ended the turn without giving an answer through the final answer tool.'];
  }
  return null;
}

/** Whether Think gave up a turn whose lost reply stayed lost after every continuation. */
function turnUnrecovered(error: unknown): boolean {
  return error instanceof Error && error.name === 'ThinkPromptError'
    && error.message === AGENT_TURN_UNRECOVERED_MESSAGE;
}

/** Whether a turn ended because `step.prompt()` stopped waiting, which cancels the turn. */
export function agentPromptTimedOut(error: unknown): boolean {
  return error instanceof Error && error.name === 'ThinkPromptTimeoutError';
}

export type AgentConversationFailure = 'unusable_answer' | 'provider' | 'timeout' | 'turn_failed';

/** A safe reason for a terminal prompt. Replaying an older checkpoint uses its original failure scope. */
export function agentConversationFailure(error: unknown, isolateTurnFailures = true): AgentConversationFailure | null {
  if (agentPromptTimedOut(error)) return 'timeout';
  if (unusableAnswerProblems(error) !== null) return 'unusable_answer';
  if (!(error instanceof Error)) return null;
  if (!isolateTurnFailures) return error.name === 'ThinkPromptError' ? 'provider' : null;
  if (error.name === 'ThinkPromptAbortedError' || error.name === 'ThinkPromptSkippedError') return 'turn_failed';
  if (error.name !== 'ThinkPromptError') return null;
  // Think forwards only the message. An unavailable service after the AI SDK's
  // retries affects the lane; exhausted retries alone may be specific to this request.
  return /^Failed after \d+ attempts\. Last error: Service Unavailable$/iu.test(error.message) ? 'provider' : 'turn_failed';
}

/**
 * One gated conversation with an Agent, in layers:
 *
 * - A round sends one message and waits for a structured answer.
 * - The gate decides each answer; one that does not pass, or that the schema or
 *   the turn itself rejected, returns to the Agent as a message in the same
 *   conversation, which keeps its work.
 * - A turn Think could not continue, once its continuations of a lost reply ran
 *   out, restarts once from a cleared conversation, without the partial work
 *   it kept.
 *
 * Any other error, such as a request the AI SDK already retried or a turn that
 * ran out of time, reaches the caller.
 *
 * The gate sees the result the last return would have stood with, read back
 * from its durable step, so a gate that keeps what passed can check only the
 * rest. The output schema stays the same every round: the final-answer tool is
 * part of the cached prompt prefix, so it must not change between rounds.
 */
export async function runAgentConversation<Schema extends z.ZodObject, Result>(
  step: AgentConversationStep,
  options: Readonly<{
    name: string;
    prompt: string;
    output: Schema;
    timeoutMinutes: number;
    /** How many times an answer may be sent back; two by default. */
    answerReturns?: number;
    gate(answer: z.infer<Schema>, previous: Result | undefined): Promise<AgentAnswerVerdict<Result>>;
    /** The first message of a restarted conversation once an answer was sent back; `prompt` by default. */
    restartPrompt?(previous: Result): string;
    clearConversation(): Promise<void>;
  }>,
): Promise<Result> {
  const { name, prompt, output, timeoutMinutes, gate, clearConversation } = options;
  const answerReturns = options.answerReturns ?? AGENT_ANSWER_RETURNS;
  let message = prompt;
  let request = COMPLETE_ANSWER_REQUEST;
  let previous: Result | undefined;
  let returns = 0;
  let restarted = false;
  for (let round = 1; ; round += 1) {
    // The SDK derives a prompt's idempotency key from its name, so each round needs its own.
    const roundName = round === 1 ? name : `${name} round ${round}`;
    let answer: z.infer<Schema>;
    try {
      answer = await step.prompt(roundName, { prompt: message, output, timeoutMinutes });
    } catch (error) {
      const problems = unusableAnswerProblems(error);
      if (problems !== null) {
        if (returns >= answerReturns) throw error;
        returns += 1;
        message = agentAnswerReturnMessage(problems, request);
      } else {
        if (!turnUnrecovered(error) || restarted) throw error;
        restarted = true;
        await step.do('clear conversation', clearConversation);
        message = previous === undefined || options.restartPrompt === undefined ? prompt : options.restartPrompt(previous);
      }
      continue;
    }
    const verdict = await step.do(`check answer ${round}`, () => gate(answer, previous));
    if ('accepted' in verdict) return verdict.accepted;
    if (returns >= answerReturns) return verdict.failure;
    returns += 1;
    previous = verdict.failure;
    request = verdict.request ?? COMPLETE_ANSWER_REQUEST;
    message = agentAnswerReturnMessage(verdict.returned, request);
  }
}
