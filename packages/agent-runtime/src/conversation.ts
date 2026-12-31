import 'server-only';

import * as z from 'zod';

import { AGENT_TURN_UNRECOVERED_MESSAGE, type AgentDuration } from '@daoyuan/agent-runtime/model-retry';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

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
 * How many of its per-turn step budgets one conversation may spend in all:
 * the first turn and one restart each at the full budget, with corrections
 * drawing on what those leave. Every model request a round starts counts,
 * through any provider transport, including one whose reply is lost.
 */
export const AGENT_CONVERSATION_TURN_BUDGETS = 2;

/**
 * A conversation's cumulative budget and what its rounds have spent of it, as
 * its Agent counts them: model requests started, and the input and output
 * tokens providers reported for the requests that finished. `requestTokens`
 * is the largest single request so far, which the next request is assumed to
 * need. A budget record the Agent cannot read is `unreadable` and spent.
 */
export const agentConversationLimitsSchema = z.object({
  modelSteps: z.number().int().positive(),
  tokens: z.number().int().positive(),
});

const budgetCheckpointSchema = z.union([
  agentConversationLimitsSchema.extend({
    spentSteps: z.number().int().nonnegative(),
    spentTokens: z.number().int().nonnegative(),
    requestTokens: z.number().int().nonnegative(),
  }),
  z.object({ unreadable: z.literal(true) }),
]).nullable();
export type AgentConversationBudget = Readonly<NonNullable<z.output<typeof budgetCheckpointSchema>>>;

/** Why a budget leaves no further request. */
export type AgentBudgetExhaustion = 'steps' | 'tokens' | 'unreadable';

/**
 * What stops a budget from holding one more request: no step left, too few
 * tokens for a request as large as the largest so far, or a record that cannot
 * be read. `null` while another request fits.
 */
export function agentBudgetExhaustion(budget: AgentConversationBudget): AgentBudgetExhaustion | null {
  if ('unreadable' in budget) return 'unreadable';
  if (budget.spentSteps >= budget.modelSteps) return 'steps';
  if (budget.spentTokens + budget.requestTokens >= budget.tokens) return 'tokens';
  return null;
}

/** A conversation whose answer still needed a round when its cumulative budget left no further request. */
export class AgentBudgetExhaustedError extends Error {
  override readonly name = 'AgentBudgetExhaustedError';

  constructor(readonly budget: AgentConversationBudget, readonly exhaustion: AgentBudgetExhaustion, options?: ErrorOptions) {
    super(exhaustion === 'unreadable'
      ? 'The conversation budget record is unreadable, so no further round is sent'
      : `The conversation budget leaves no further request (${exhaustion})`, options);
  }
}

/** Whether a conversation ended because its cumulative budget left no further request. */
export function agentBudgetExhausted(error: unknown): error is AgentBudgetExhaustedError {
  return error instanceof AgentBudgetExhaustedError;
}

/**
 * The durable steps a gated conversation needs, which the task's Workflow
 * adapts its own step to: it bounds their retries and the prompt's timeout.
 */
export type AgentConversationStep = Readonly<{
  /** The same identity as the prompt Think submits, including the task's group or stage. */
  turn(name: string): Readonly<{ executionId: string; stepName: string }>;
  do<Result>(name: string, callback: () => Promise<Result>): Promise<Result>;
  prompt<Schema extends z.ZodObject>(
    name: string,
    options: Readonly<{ prompt: string; output: Schema; timeoutMinutes: number }>,
  ): Promise<z.infer<Schema>>;
}>;

/** How often a durable step is retried and how long each attempt may take. */
export type AgentStepPolicy = Readonly<{
  retries: Readonly<{ limit: number; delay: AgentDuration; backoff: 'exponential' }>;
  timeout: AgentDuration;
}>;

/** The durable step surface a task's Workflow core sequences; the App adapts its Workflow step to it. */
export type AgentWorkflowStep = Readonly<{
  do<Result>(
    name: string,
    policy: AgentStepPolicy,
    /** The runtime tells each attempt its number. */
    callback: (context?: Readonly<{ attempt: number }>) => Promise<Result>,
  ): Promise<Result>;
  prompt<Schema extends z.ZodObject>(
    name: string,
    options: Readonly<{ prompt: string; output: Schema; timeout: AgentDuration }>,
  ): Promise<z.infer<Schema>>;
}>;

/** How long a prompt waits: as long as its settings ask, within one minute and the task's own maximum. */
function agentPromptTimeout(minutes: number, maxMinutes: number): AgentDuration {
  const bounded = Math.min(Math.max(Math.trunc(minutes) || 1, 1), maxMinutes);
  return bounded === 1 ? '1 minute' : `${bounded} minutes`;
}

/** Keep the durable step names, deadline and telemetry in sync for both Workflows. */
export function agentConversationStep(
  step: AgentWorkflowStep,
  executionId: string,
  label: string,
  maxMinutes: number,
  doStep: AgentConversationStep['do'],
): AgentConversationStep {
  const stepName = (name: string) => `${label}: ${name}`;
  return {
    turn: (name) => ({ executionId, stepName: stepName(name) }),
    do: (name, callback) => doStep(stepName(name), callback),
    prompt: (name, { timeoutMinutes, ...prompt }) => step.prompt(stepName(name), {
      ...prompt,
      timeout: agentPromptTimeout(timeoutMinutes, maxMinutes),
    }),
  };
}

/**
 * A gate's decision: the conversation's result, or problems to send back, with
 * the result if they stay unsolved. A gate that keeps the parts of an answer
 * that passed names in `request` what the next answer gives instead of the
 * complete answer, such as only the parts still missing or refused.
 */
export type AgentAnswerVerdict<Result> = Readonly<{
  /** Task-owned counts for this answer only. Never checkpoint the measurements. */
  measurements?: Readonly<Record<string, number>>;
}> & (
  | Readonly<{ accepted: Result }>
  | Readonly<{ returned: readonly string[]; failure: Result; request?: string }>
);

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

/** A safe reason for a terminal prompt. Replaying an older checkpoint uses its original failure scope. */
export function agentConversationFailure(error: unknown, isolateTurnFailures = true) {
  if (agentBudgetExhausted(error)) return 'budget_exhausted';
  if (agentPromptTimedOut(error)) return 'timeout';
  if (unusableAnswerProblems(error) !== null) return 'unusable_answer';
  if (!(error instanceof Error)) return null;
  if (!isolateTurnFailures) return error.name === 'ThinkPromptError' ? 'provider' : null;
  if (error.name === 'ThinkPromptAbortedError') return 'turn_aborted';
  if (error.name === 'ThinkPromptSkippedError') return 'turn_skipped';
  if (error.name !== 'ThinkPromptError') return null;
  if (turnUnrecovered(error)) return 'reply_lost';
  // Only the exhausted service outage stops later groups. Think forwards the
  // provider's text, which can echo private inputs. Persist only known reasons.
  const message = error.message.replace(/^Failed after \d+ attempts\. Last error: /iu, '');
  if (message !== error.message && /^Service Unavailable$/iu.test(message)) return 'provider';
  if (/^tool_choice: .*not supported for this model\.?$/iu.test(message)) return 'tool_choice_unsupported';
  if (/^(?:input|prompt) is too long\b|^input too long\b/iu.test(message)) return 'input_too_long';
  if (/^(?:too many requests|rate limit (?:exceeded|reached)|this request would exceed .*rate limit)\b/iu.test(message)) return 'rate_limited';
  if (/^(?:unauthorized|invalid x-api-key|invalid api key|incorrect api key provided)\b/iu.test(message)) return 'provider_auth_failed';
  return 'turn_failed';
}

export type AgentConversationFailure = NonNullable<ReturnType<typeof agentConversationFailure>>;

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
 * Every round, correction and restart draws on one cumulative budget of model
 * steps and tokens, which the Agent enforces at each step (`AttemptAgent`).
 * Before another round is sent, a durable step reads what the conversation
 * spent; once the budget holds no further request, or its record cannot be
 * read, the conversation ends with `AgentBudgetExhaustedError` instead of
 * sending it. An Agent that never opened a budget, as one prepared before
 * budgets existed, reports none, and its conversation keeps only the
 * per-turn budgets.
 *
 * The gate sees the result the last return would have stood with, read back
 * from its durable step, so a gate that keeps what passed can check only the
 * rest. The output schema stays the same every round: the final-answer tool is
 * part of the cached prompt prefix, so it must not change between rounds.
 */
export function runAgentConversation<Schema extends z.ZodObject, Result>(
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
    /** The conversation's cumulative budget as its Agent counts it; `null` when the Agent holds none. */
    readBudget?(): Promise<AgentConversationBudget | null>;
  }>,
): Promise<Result> {
  return runPromise(Effect.gen(function* () {
    const { name, prompt, output, timeoutMinutes, gate, clearConversation, readBudget } = options;
    const answerReturns = options.answerReturns ?? AGENT_ANSWER_RETURNS;
    let message = prompt;
    let request = COMPLETE_ANSWER_REQUEST;
    let previous: Result | undefined;
    let returns = 0;
    let restarted = false;
    /** Ends the conversation before round `next` once its budget holds no further request; the read is a step, so a replay decides the same. */
    const ensureBudgetFor = Effect.fn('agent-runtime.ensure-budget-for')(function* (next: number, cause?: unknown): Effect.fn.Return<void, unknown> {
      if (readBudget === undefined) return;
      // Limit a new checkpoint to the replay fields. A replay supplies a previously stored step result.
      const checkpoint = yield* portStep(() => step.do(`budget before round ${next}`, () => runPromise(
        Effect.map(portStep(readBudget), (read) => budgetCheckpointSchema.parse(read)),
      )));
      const budget = budgetCheckpointSchema.parse(checkpoint);
      const exhaustion = budget === null ? null : agentBudgetExhaustion(budget);
      if (budget !== null && exhaustion !== null) {
        return yield* Effect.fail(new AgentBudgetExhaustedError(budget, exhaustion, cause === undefined ? undefined : { cause }));
      }
    });
    for (let round = 1; ; round += 1) {
      // The SDK derives a prompt's idempotency key from its name, so each round needs its own.
      const roundName = round === 1 ? name : `${name} round ${round}`;
      const prompted = yield* Effect.result(portStep(() => step.prompt(roundName, { prompt: message, output, timeoutMinutes })));
      if (Result.isFailure(prompted)) {
        const error = prompted.failure;
        const problems = unusableAnswerProblems(error);
        if (problems !== null) {
          if (returns >= answerReturns) return yield* Effect.fail(error);
          yield* ensureBudgetFor(round + 1, error);
          returns += 1;
          message = agentAnswerReturnMessage(problems, request);
        } else {
          if (!turnUnrecovered(error) || restarted) return yield* Effect.fail(error);
          yield* ensureBudgetFor(round + 1, error);
          restarted = true;
          yield* portStep(() => step.do('clear conversation', clearConversation));
          message = previous === undefined || options.restartPrompt === undefined ? prompt : options.restartPrompt(previous);
        }
        continue;
      }
      const answer: z.infer<Schema> = prompted.success;
      // Only the callback checks an answer. A replay reads the original verdict without logging it again.
      const verdict = yield* portStep(() => step.do(`check answer ${round}`, () => runPromise(
        Effect.map(portStep(() => gate(answer, previous)), ({ measurements, ...decision }) => {
          if (measurements) console.info(JSON.stringify({
            event: 'agent.answer',
            ...step.turn(roundName),
            round,
            verdict: 'accepted' in decision ? 'accepted' : 'returned',
            measurements,
          }));
          return decision;
        }),
      )));
      if ('accepted' in verdict) return verdict.accepted;
      if (returns >= answerReturns) return verdict.failure;
      yield* ensureBudgetFor(round + 1);
      returns += 1;
      previous = verdict.failure;
      request = verdict.request ?? COMPLETE_ANSWER_REQUEST;
      message = agentAnswerReturnMessage(verdict.returned, request);
    }
  }));
}
