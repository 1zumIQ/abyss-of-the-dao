import 'server-only';

import type { z } from 'zod';

import { AGENT_TURN_UNRECOVERED_MESSAGE } from '@daoyuan/agent-runtime/model-retry';

/** How many times one conversation may send an answer back before its failure stands. */
const AGENT_ANSWER_RETURNS = 2;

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

/** A gate's decision: the conversation's result, or problems to send back, with the result if they stay unsolved. */
export type AgentAnswerVerdict<Result> =
  | Readonly<{ accepted: Result }>
  | Readonly<{ returned: readonly string[]; failure: Result }>;

/** The message that returns problems to the Agent, which starts its next round. */
function agentAnswerReturnMessage(problems: readonly string[]): string {
  return [
    'Your answer was not accepted:',
    ...problems.map((problem) => `- ${problem}`),
    'Correct these and give your complete answer again.',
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
  // The SDK's message is all this failure carries.
  if (error.name === 'ThinkPromptError' && error.message.startsWith('Model ended the turn without calling')) {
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

/**
 * Why a conversation ended in an error its runner did not absorb: the Agent's
 * answers stayed unusable after every return, the provider failed the turn past
 * its retries, or the turn ran out of time. `null` for any other error, such as
 * a failed step of the caller's own.
 */
export function agentConversationFailure(error: unknown): 'unusable_answer' | 'provider' | 'timeout' | null {
  if (agentPromptTimedOut(error)) return 'timeout';
  if (unusableAnswerProblems(error) !== null) return 'unusable_answer';
  return error instanceof Error && error.name === 'ThinkPromptError' ? 'provider' : null;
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
 */
export async function runAgentConversation<Schema extends z.ZodObject, Result>(
  step: AgentConversationStep,
  options: Readonly<{
    name: string;
    prompt: string;
    output: Schema;
    timeoutMinutes: number;
    gate(answer: z.infer<Schema>): Promise<AgentAnswerVerdict<Result>>;
    clearConversation(): Promise<void>;
  }>,
): Promise<Result> {
  const { name, prompt, output, timeoutMinutes, gate, clearConversation } = options;
  let message = prompt;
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
        if (returns >= AGENT_ANSWER_RETURNS) throw error;
        returns += 1;
        message = agentAnswerReturnMessage(problems);
      } else {
        if (!turnUnrecovered(error) || restarted) throw error;
        restarted = true;
        await step.do('clear conversation', clearConversation);
        message = prompt;
      }
      continue;
    }
    const verdict = await step.do(`check answer ${round}`, () => gate(answer));
    if ('accepted' in verdict) return verdict.accepted;
    if (returns >= AGENT_ANSWER_RETURNS) return verdict.failure;
    returns += 1;
    message = agentAnswerReturnMessage(verdict.returned);
  }
}
