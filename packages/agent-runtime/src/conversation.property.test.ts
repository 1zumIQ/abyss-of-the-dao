import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  AgentBudgetExhaustedError,
  agentBudgetExhaustion,
  runAgentConversation,
  type AgentAnswerVerdict,
  type AgentConversationBudget,
  type AgentConversationStep,
} from '@daoyuan/agent-runtime/conversation';
import { AGENT_TURN_UNRECOVERED_MESSAGE } from '@daoyuan/agent-runtime/model-retry';

/** What one round of the conversation does. */
type RoundOutcome =
  | Readonly<{ kind: 'accept' }>
  | Readonly<{ kind: 'return'; problems: number; request: string | undefined }>
  | Readonly<{ kind: 'unusable'; via: 'schema' | 'no-answer' | 'tool-choice' }>
  | Readonly<{ kind: 'unrecovered' }>
  | Readonly<{ kind: 'other' }>;

const outcomeArb: fc.Arbitrary<RoundOutcome> = fc.oneof(
  { weight: 1, arbitrary: fc.constant({ kind: 'accept' } as const) },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('return' as const),
      // Crosses the 100 problem lines one return carries.
      problems: fc.oneof(fc.integer({ min: 1, max: 3 }), fc.integer({ min: 99, max: 230 })),
      request: fc.option(fc.constantFrom('Give only entry 2 again.', 'Give the missing entries.'), { nil: undefined }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant('unusable' as const), via: fc.constantFrom('schema', 'no-answer', 'tool-choice') }),
  },
  { weight: 3, arbitrary: fc.constant({ kind: 'unrecovered' } as const) },
  { weight: 1, arbitrary: fc.constant({ kind: 'other' } as const) },
);

const budgetArb: fc.Arbitrary<AgentConversationBudget | null> = fc.oneof(
  fc.constant(null),
  fc.constant({ unreadable: true } as const),
  fc.record({
    modelSteps: fc.integer({ min: 1, max: 6 }),
    spentSteps: fc.integer({ min: 0, max: 7 }),
    tokens: fc.integer({ min: 1, max: 100 }),
    spentTokens: fc.integer({ min: 0, max: 120 }),
    requestTokens: fc.integer({ min: 0, max: 60 }),
  }),
);

const output = z.object({ value: z.number() });
const RETURN_HEADER = 'Your answer was not accepted:';

function roundError(outcome: RoundOutcome): Error {
  const named = (name: string, message: string) => Object.assign(new Error(message), { name });
  switch (outcome.kind) {
    case 'unusable':
      return outcome.via === 'schema'
        ? named('ThinkPromptValidationError', 'invalid answer')
        : named('ThinkPromptError', outcome.via === 'no-answer'
          ? 'Model ended the turn without calling the final answer tool'
          : 'Model response did not contain a tool call');
    case 'unrecovered':
      return named('ThinkPromptError', AGENT_TURN_UNRECOVERED_MESSAGE);
    default:
      return named('ThinkPromptError', 'Failed after 3 attempts. Last error: Bad Request');
  }
}

/** What the policy promises for a script of rounds, read off its documented rules. */
function expectedOutcome(
  rounds: readonly RoundOutcome[],
  answerReturns: number,
  budgets: readonly (AgentConversationBudget | null)[] | undefined,
): Readonly<{ resolves: string } | { rejects: 'budget' | number }> {
  let returns = 0;
  let restarted = false;
  let reads = 0;
  const budgetLeft = () => {
    if (budgets === undefined) return true;
    const budget = budgets[Math.min(reads, budgets.length - 1)]!;
    reads += 1;
    return budget === null || agentBudgetExhaustion(budget) === null;
  };
  for (const [index, round] of rounds.entries()) {
    switch (round.kind) {
      case 'accept':
        return { resolves: `accepted ${index + 1}` };
      case 'return':
        if (returns >= answerReturns) return { resolves: `failure ${index + 1}` };
        if (!budgetLeft()) return { rejects: 'budget' };
        returns += 1;
        break;
      case 'unusable':
        if (returns >= answerReturns) return { rejects: index };
        if (!budgetLeft()) return { rejects: 'budget' };
        returns += 1;
        break;
      case 'unrecovered':
        if (restarted) return { rejects: index };
        if (!budgetLeft()) return { rejects: 'budget' };
        restarted = true;
        break;
      case 'other':
        return { rejects: index };
    }
  }
  throw new Error('The script ran out of rounds');
}

describe('gated Agent conversation policy', () => {
  it('ends every scripted conversation as its rules say, within its return, restart and problem-line bounds', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(outcomeArb, { minLength: 1, maxLength: 8 }),
        fc.option(fc.integer({ min: 0, max: 3 }), { nil: undefined }),
        fc.option(fc.array(budgetArb, { minLength: 1, maxLength: 6 }), { nil: undefined }),
        async (script, answerReturns, budgets) => {
          // A terminal round ends every script, so the conversation always ends.
          const rounds: readonly RoundOutcome[] = [...script, { kind: 'other' }];
          const errors = rounds.map(roundError);
          const prompts: { name: string; prompt: string }[] = [];
          const events: string[] = [];
          const gatePrevious: (string | undefined)[] = [];
          let budgetReads = 0;
          const step: AgentConversationStep = {
            turn: (stepName) => ({ executionId: 'test', stepName }),
            do: async (name, callback) => {
              events.push(name);
              return callback();
            },
            async prompt(name, { prompt, output: schema }) {
              prompts.push({ name, prompt });
              events.push(`prompt:${name}`);
              const index = prompts.length - 1;
              const round = rounds[index]!;
              if (round.kind !== 'accept' && round.kind !== 'return') throw errors[index]!;
              return schema.parse({ value: index + 1 });
            },
          };
          const run = runAgentConversation(step, {
            name: 'review',
            prompt: 'Review it',
            output,
            timeoutMinutes: 10,
            ...(answerReturns === undefined ? {} : { answerReturns }),
            async gate({ value }, previous): Promise<AgentAnswerVerdict<string>> {
              gatePrevious.push(previous);
              const round = rounds[value - 1]!;
              if (round.kind === 'accept') return { accepted: `accepted ${value}` };
              if (round.kind !== 'return') throw new Error('Only answered rounds reach the gate');
              return {
                returned: Array.from({ length: round.problems }, (_, problem) => `problem ${problem + 1}`),
                failure: `failure ${value}`,
                ...(round.request === undefined ? {} : { request: round.request }),
              };
            },
            restartPrompt: (previous) => `Restart after ${previous}`,
            clearConversation: async () => {
              events.push('cleared');
            },
            ...(budgets === undefined ? {} : {
              readBudget: async () => budgets[Math.min(budgetReads++, budgets.length - 1)]!,
            }),
          });
          const settled = await run.then(
            (value) => ({ value }),
            (error: unknown) => ({ error }),
          );

          const expected = expectedOutcome(rounds, answerReturns ?? 2, budgets);
          if ('resolves' in expected) {
            expect(settled).toEqual({ value: expected.resolves });
          } else if (expected.rejects === 'budget') {
            expect('error' in settled && settled.error).toBeInstanceOf(AgentBudgetExhaustedError);
          } else {
            expect('error' in settled && settled.error).toBe(errors[expected.rejects]);
          }

          // Each round has its own prompt name: the SDK derives the idempotency key from it.
          expect(new Set(prompts.map(({ name }) => name)).size).toBe(prompts.length);
          // A conversation restarts at most once, and only after a turn that could not recover.
          const clears = events.flatMap((event, index) => (event === 'cleared' ? [index] : []));
          expect(clears.length).toBeLessThanOrEqual(1);
          for (const clear of clears) {
            // Rounds are sent in order, so the prompts before the clear name the round that failed.
            const failedRound = events.slice(0, clear).filter((event) => event.startsWith('prompt:')).length - 1;
            expect(rounds[failedRound]!.kind).toBe('unrecovered');
          }
          // Returns stay within their bound, each listing at most 100 problems and summarizing the rest.
          const returnMessages = prompts.filter(({ prompt }) => prompt.startsWith(RETURN_HEADER));
          expect(returnMessages.length).toBeLessThanOrEqual(answerReturns ?? 2);
          for (const [index, { prompt }] of prompts.entries()) {
            if (!prompt.startsWith(RETURN_HEADER)) continue;
            const listed = prompt.split('\n').filter((line) => line.startsWith('- problem '));
            expect(listed.length).toBeLessThanOrEqual(100);
            const sent = rounds[index - 1]!;
            if (sent.kind === 'return') {
              const summary = prompt.split('\n').find((line) => line.startsWith('- …and '));
              expect(listed.length + Number(summary?.match(/\d+/u)?.[0] ?? 0)).toBe(sent.problems);
              expect(prompt.endsWith(sent.request ?? 'Correct these and give your complete answer again.')).toBe(true);
            }
          }
          // The gate sees the failure the last return would stand with, and a restart resumes from it.
          let lastFailure: string | undefined;
          let gateCalls = 0;
          for (const [index, { prompt }] of prompts.entries()) {
            if (index > 0 && rounds[index - 1]!.kind === 'unrecovered') {
              expect(prompt).toBe(lastFailure === undefined ? 'Review it' : `Restart after ${lastFailure}`);
            }
            const round = rounds[index]!;
            if (round.kind !== 'accept' && round.kind !== 'return') continue;
            expect(gatePrevious[gateCalls]).toBe(lastFailure);
            gateCalls += 1;
            if (round.kind === 'return') lastFailure = `failure ${index + 1}`;
          }
          expect(gatePrevious).toHaveLength(gateCalls);
          // No round is sent after a budget read that left no further request.
          if ('error' in settled && settled.error instanceof AgentBudgetExhaustedError) {
            expect(events.at(-1)).toMatch(/^budget before round /u);
          }
        },
      ),
      { numRuns: 300, seed: 20261208 },
    );
  });

  it('never frees a spent budget by spending more of it or by holding less', () => {
    const budgetShape = fc.record({
      modelSteps: fc.integer({ min: 1, max: 1_000 }),
      spentSteps: fc.integer({ min: 0, max: 1_200 }),
      tokens: fc.integer({ min: 1, max: 100_000 }),
      spentTokens: fc.integer({ min: 0, max: 120_000 }),
      requestTokens: fc.integer({ min: 0, max: 50_000 }),
    });
    const growth = fc.record({
      spentSteps: fc.nat(50),
      spentTokens: fc.nat(5_000),
      requestTokens: fc.nat(5_000),
      modelSteps: fc.nat(50),
      tokens: fc.nat(5_000),
    });
    fc.assert(
      fc.property(budgetShape, growth, (budget, more) => {
        const spentMore = {
          ...budget,
          spentSteps: budget.spentSteps + more.spentSteps,
          spentTokens: budget.spentTokens + more.spentTokens,
          requestTokens: budget.requestTokens + more.requestTokens,
        };
        const heldLess = {
          ...budget,
          modelSteps: Math.max(1, budget.modelSteps - more.modelSteps),
          tokens: Math.max(1, budget.tokens - more.tokens),
        };
        if (agentBudgetExhaustion(budget) !== null) {
          expect(agentBudgetExhaustion(spentMore)).not.toBeNull();
          expect(agentBudgetExhaustion(heldLess)).not.toBeNull();
        }
        if (budget.spentSteps >= budget.modelSteps) expect(agentBudgetExhaustion(budget)).toBe('steps');
        if (agentBudgetExhaustion(budget) === null) {
          // A budget that holds another request has a step and room for a request as large as the largest so far.
          expect(budget.spentSteps + 1).toBeLessThanOrEqual(budget.modelSteps);
          expect(budget.spentTokens + budget.requestTokens).toBeLessThan(budget.tokens);
        }
      }),
      { numRuns: 300, seed: 20261209 },
    );
  });
});
