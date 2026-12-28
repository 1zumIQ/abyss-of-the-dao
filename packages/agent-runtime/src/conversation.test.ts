import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import {
  AgentBudgetExhaustedError,
  agentConversationFailure,
  agentConversationStep,
  agentPromptTimedOut,
  runAgentConversation,
  type AgentAnswerVerdict,
  type AgentConversationBudget,
  type AgentConversationStep,
} from '@daoyuan/agent-runtime/conversation';
import { AGENT_TURN_UNRECOVERED_MESSAGE } from '@daoyuan/agent-runtime/model-retry';

const output = z.object({ value: z.number() });
/** Think's error once its continuations of a lost reply ran out. */
const UNRECOVERED = AGENT_TURN_UNRECOVERED_MESSAGE;
/** The AI SDK's error once its retries of a failed request ran out. */
const REQUEST_RETRIED = 'Failed after 3 attempts. Last error: Service Unavailable';

function failure(name: string, message = 'failed', cause?: unknown) {
  return Object.assign(new Error(message, { cause }), { name });
}

/** A step that gives each round the next result, repeating the last. */
function conversation(
  results: readonly unknown[],
  gate: (answer: { value: number }, previous: string | undefined) => AgentAnswerVerdict<string> = ({ value }) => (
    { accepted: `accepted ${value}` }
  ),
  options: Readonly<{
    answerReturns?: number;
    restartPrompt?: (previous: string) => string;
    readBudget?: () => Promise<AgentConversationBudget | null>;
  }> = {},
) {
  const rounds: { name: string; prompt: string }[] = [];
  const events: string[] = [];
  const clearConversation = vi.fn(async () => {
    events.push('clear');
  });
  const step: AgentConversationStep = {
    turn: (stepName) => ({ executionId: 'test', stepName }),
    do: async (_name, callback) => callback(),
    async prompt(name, { prompt, output: schema }) {
      rounds.push({ name, prompt });
      events.push(name);
      const result = results[Math.min(rounds.length, results.length) - 1];
      if (result instanceof Error) throw result;
      return schema.parse(result);
    },
  };
  return {
    rounds,
    events,
    clearConversation,
    run: () => runAgentConversation(step, {
      name: 'review',
      prompt: 'Review it',
      output,
      timeoutMinutes: 10,
      gate: async (answer, previous) => gate(answer, previous),
      clearConversation,
      ...options,
    }),
  };
}

describe('runAgentConversation', () => {
  it('returns an accepted answer after one round', async () => {
    const chat = conversation([{ value: 1 }]);
    await expect(chat.run()).resolves.toBe('accepted 1');
    expect(chat.rounds).toEqual([{ name: 'review', prompt: 'Review it' }]);
  });

  it('sends rejected answers back in the same conversation until one passes', async () => {
    const chat = conversation([{ value: 1 }, { value: 2 }], ({ value }) => (
      value === 1 ? { returned: ['Value 1 is wrong.'], failure: 'rejected' } : { accepted: `accepted ${value}` }
    ));
    await expect(chat.run()).resolves.toBe('accepted 2');
    expect(chat.rounds[1]).toEqual({ name: 'review round 2', prompt: expect.stringContaining('- Value 1 is wrong.') });
    expect(chat.clearConversation).not.toHaveBeenCalled();
  });

  it('settles on the gate failure once the returns are used up', async () => {
    const chat = conversation([{ value: 1 }], () => ({ returned: ['Wrong.'], failure: 'rejected' }));
    await expect(chat.run()).resolves.toBe('rejected');
    expect(chat.rounds).toHaveLength(3);
  });

  it('asks only for what a partial verdict names, and gives the gate what the last return kept', async () => {
    const seen: (string | undefined)[] = [];
    const invalid = failure('ThinkPromptValidationError', 'invalid', { issues: [{ path: ['value'], message: 'Too small' }] });
    const chat = conversation([{ value: 1 }, invalid, { value: 2 }], ({ value }, previous) => {
      seen.push(previous);
      return value === 1
        ? { returned: ['Part b is missing.'], failure: 'kept a', request: 'Give part b only.' }
        : { accepted: `${previous} and b` };
    }, { answerReturns: 3 });
    await expect(chat.run()).resolves.toBe('kept a and b');
    expect(seen).toEqual([undefined, 'kept a']);
    expect(chat.rounds[1]!.prompt).toContain('Give part b only.');
    expect(chat.rounds[1]!.prompt).not.toContain('complete answer');
    // A schema failure of the correction still asks for the correction, not the whole answer.
    expect(chat.rounds[2]!.prompt).toContain('- value: Too small');
    expect(chat.rounds[2]!.prompt).toContain('Give part b only.');
  });

  it('bounds the returns as the task sets, and the problem lines of one return', async () => {
    const problems = Array.from({ length: 130 }, (_, index) => `Problem ${index + 1}.`);
    const chat = conversation([{ value: 1 }], () => ({ returned: problems, failure: 'rejected' }), { answerReturns: 4 });
    await expect(chat.run()).resolves.toBe('rejected');
    expect(chat.rounds).toHaveLength(5);
    const message = chat.rounds[1]!.prompt;
    expect(message).toContain('- Problem 100.');
    expect(message).not.toContain('Problem 101.');
    expect(message).toContain('30 more problems');
  });

  it('restarts a cleared conversation from the correction once an answer was returned', async () => {
    const chat = conversation(
      [{ value: 1 }, failure('ThinkPromptError', UNRECOVERED), { value: 2 }],
      ({ value }) => (value === 1 ? { returned: ['Part b is missing.'], failure: 'kept a' } : { accepted: 'done' }),
      { restartPrompt: (previous) => `Write what ${previous} lacks` },
    );
    await expect(chat.run()).resolves.toBe('done');
    expect(chat.events).toEqual(['review', 'review round 2', 'clear', 'review round 3']);
    expect(chat.rounds[2]!.prompt).toBe('Write what kept a lacks');
  });

  it('returns a schema failure and a turn without an answer as messages', async () => {
    const invalid = failure('ThinkPromptValidationError', 'invalid', { issues: [{ path: ['value'], message: 'Too small' }] });
    const noAnswer = failure('ThinkPromptError', 'Model ended the turn without calling the think_final_answer tool');
    const chat = conversation([invalid, noAnswer, { value: 3 }]);
    await expect(chat.run()).resolves.toBe('accepted 3');
    expect(chat.rounds[1]!.prompt).toContain('- value: Too small');
    expect(chat.rounds[2]!.prompt).toContain('without giving an answer');
  });

  it.each([
    'Model response did not contain a tool call even though tool choice was required.',
    'Model response did not contain a call to the required tool \'think_final_answer\'.',
  ])('returns a step whose required tool call the model left out as a message: %s', async (message) => {
    const chat = conversation([failure('ThinkPromptError', message), { value: 5 }]);
    await expect(chat.run()).resolves.toBe('accepted 5');
    expect(chat.rounds[1]!.prompt).toContain('without giving an answer');
  });

  it('surfaces the error once unusable answers use up the returns', async () => {
    const invalid = failure('ThinkPromptValidationError');
    const chat = conversation([invalid]);
    await expect(chat.run()).rejects.toBe(invalid);
    expect(chat.rounds).toHaveLength(3);
  });

  it('restarts a lost reply Think could not continue from the first message in a cleared conversation', async () => {
    const chat = conversation([failure('ThinkPromptError', UNRECOVERED), { value: 4 }]);
    await expect(chat.run()).resolves.toBe('accepted 4');
    expect(chat.events).toEqual(['review', 'clear', 'review round 2']);
    expect(chat.rounds.every(({ prompt }) => prompt === 'Review it')).toBe(true);
  });

  it('surfaces a turn Think could not continue twice, after one restart', async () => {
    const lost = failure('ThinkPromptError', UNRECOVERED);
    const chat = conversation([lost]);
    await expect(chat.run()).rejects.toBe(lost);
    expect(chat.rounds).toHaveLength(2);
    expect(chat.clearConversation).toHaveBeenCalledOnce();
  });

  it('surfaces a provider error the AI SDK already retried without a restart', async () => {
    const unavailable = failure('ThinkPromptError', REQUEST_RETRIED);
    const chat = conversation([unavailable]);
    await expect(chat.run()).rejects.toBe(unavailable);
    expect(chat.rounds).toHaveLength(1);
    expect(chat.clearConversation).not.toHaveBeenCalled();
  });

  describe('with a cumulative budget', () => {
    /** The Agent's step count before each round after the first, repeating the last, with tokens to spare. */
    const budgets = (...spent: readonly number[]) => {
      let read = 0;
      return async (): Promise<AgentConversationBudget> => ({
        modelSteps: 10, spentSteps: spent[Math.min(read++, spent.length - 1)]!, tokens: 1_000_000, spentTokens: 0, requestTokens: 0,
      });
    };
    const rejected = () => ({ returned: ['Wrong.'], failure: 'rejected' });

    it('keeps correcting while the budget leaves steps', async () => {
      const chat = conversation([{ value: 1 }, { value: 2 }], ({ value }) => (
        value === 1 ? rejected() : { accepted: `accepted ${value}` }
      ), { readBudget: budgets(9) });
      await expect(chat.run()).resolves.toBe('accepted 2');
      expect(chat.rounds).toHaveLength(2);
    });

    it('ends with the budget instead of sending a correction once it is spent', async () => {
      const chat = conversation([{ value: 1 }], rejected, { readBudget: budgets(10) });
      await expect(chat.run()).rejects.toMatchObject({ name: 'AgentBudgetExhaustedError', exhaustion: 'steps' });
      expect(chat.rounds).toHaveLength(1);
    });

    it('ends with the budget once another request as large as its largest would not fit its tokens', async () => {
      const chat = conversation([{ value: 1 }], rejected, {
        readBudget: async () => ({ modelSteps: 10, spentSteps: 2, tokens: 100_000, spentTokens: 70_000, requestTokens: 30_000 }),
      });
      await expect(chat.run()).rejects.toMatchObject({ name: 'AgentBudgetExhaustedError', exhaustion: 'tokens' });
      expect(chat.rounds).toHaveLength(1);
    });

    it('ends without another round when the Agent cannot read its budget record', async () => {
      const chat = conversation([{ value: 1 }], rejected, { readBudget: async () => ({ unreadable: true }) });
      await expect(chat.run()).rejects.toMatchObject({ name: 'AgentBudgetExhaustedError', exhaustion: 'unreadable' });
      expect(chat.rounds).toHaveLength(1);
    });

    it('replays the recorded budget and gate decisions without measuring an answer twice', async ({ onTestFinished }) => {
      const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      onTestFinished(() => log.mockRestore());
      const checkpoints = new Map<string, unknown>();
      const answers = [{ value: 1 }, { value: 2 }];
      let spent = 9;
      const readBudget = vi.fn(async () => (
        { modelSteps: 10, spentSteps: spent, tokens: 1_000_000, spentTokens: 0, requestTokens: 0, startTokens: 42 }
      ));
      const step: AgentConversationStep = {
        turn: (stepName) => ({ executionId: 'test', stepName }),
        async do<Result>(name: string, callback: () => Promise<Result>) {
          if (!checkpoints.has(name)) checkpoints.set(name, await callback());
          return checkpoints.get(name) as Result;
        },
        async prompt(name, { output: schema }) {
          if (!checkpoints.has(name)) checkpoints.set(name, answers[checkpoints.size === 0 ? 0 : 1]);
          return schema.parse(checkpoints.get(name));
        },
      };
      const run = () => runAgentConversation(step, {
        name: 'review', prompt: 'Review it', output, timeoutMinutes: 10, readBudget, clearConversation: async () => undefined,
        gate: async ({ value }) => ({
          ...(value === 1 ? rejected() : { accepted: `accepted ${value}` }),
          measurements: { value },
        }),
      });
      await expect(run()).resolves.toBe('accepted 2');
      expect(checkpoints.get('check answer 1')).toEqual(rejected());
      expect(checkpoints.get('check answer 2')).toEqual({ accepted: 'accepted 2' });
      expect(checkpoints.get('budget before round 2')).toEqual({
        modelSteps: 10, spentSteps: 9, tokens: 1_000_000, spentTokens: 0, requestTokens: 0,
      });
      spent = 10;
      readBudget.mockClear();
      // The Workflow replays the whole run after the Agent spent the rest.
      await expect(run()).resolves.toBe('accepted 2');
      expect(readBudget).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledTimes(2);
    });

    it('ends with the budget instead of returning an unusable answer', async () => {
      const invalid = failure('ThinkPromptValidationError');
      const chat = conversation([invalid], undefined, { readBudget: budgets(12) });
      const ended = chat.run();
      await expect(ended).rejects.toBeInstanceOf(AgentBudgetExhaustedError);
      await expect(ended).rejects.toMatchObject({ cause: invalid });
      expect(chat.rounds).toHaveLength(1);
    });

    it('lets a restart draw on what the corrections left, and ends when they left nothing', async () => {
      const lost = failure('ThinkPromptError', UNRECOVERED);
      const chat = conversation([{ value: 1 }, lost], rejected, { readBudget: budgets(4, 10) });
      await expect(chat.run()).rejects.toMatchObject({ name: 'AgentBudgetExhaustedError', cause: lost });
      expect(chat.rounds).toHaveLength(2);
      expect(chat.clearConversation).not.toHaveBeenCalled();
    });

    it('keeps only the per-turn budgets for an Agent that holds no conversation budget', async () => {
      const chat = conversation([{ value: 1 }], rejected, { readBudget: async () => null });
      await expect(chat.run()).resolves.toBe('rejected');
      expect(chat.rounds).toHaveLength(3);
    });

    it('settles on the gate failure when the returns run out before the budget', async () => {
      const chat = conversation([{ value: 1 }], rejected, { readBudget: budgets(1), answerReturns: 1 });
      await expect(chat.run()).resolves.toBe('rejected');
      expect(chat.rounds).toHaveLength(2);
    });
  });

  it.each(['ThinkPromptTimeoutError', 'ThinkPromptAbortedError', 'ThinkPromptSkippedError'])('surfaces %s at once', async (name) => {
    const stopped = failure(name);
    const chat = conversation([stopped]);
    await expect(chat.run()).rejects.toBe(stopped);
    expect(chat.rounds).toHaveLength(1);
  });
});

describe('agentPromptTimedOut', () => {
  it('recognizes only a prompt that stopped waiting', () => {
    expect(agentPromptTimedOut(failure('ThinkPromptTimeoutError'))).toBe(true);
    expect(agentPromptTimedOut(failure('ThinkPromptError'))).toBe(false);
    expect(agentPromptTimedOut('ThinkPromptTimeoutError')).toBe(false);
  });
});

describe('agentConversationFailure', () => {
  it('names why a conversation ended in an error of the turn', () => {
    expect(agentConversationFailure(failure('ThinkPromptTimeoutError'))).toBe('timeout');
    expect(agentConversationFailure(failure('ThinkPromptValidationError'))).toBe('unusable_answer');
    expect(agentConversationFailure(failure('ThinkPromptError', 'Model ended the turn without calling the answer tool')))
      .toBe('unusable_answer');
    expect(agentConversationFailure(failure('ThinkPromptError', REQUEST_RETRIED))).toBe('provider');
    const spent = new AgentBudgetExhaustedError({ unreadable: true }, 'unreadable');
    expect(agentConversationFailure(spent)).toBe('budget_exhausted');
    // An older checkpoint's failure scope does not change what a spent budget is.
    expect(agentConversationFailure(spent, false)).toBe('budget_exhausted');
  });

  it.each([
    ['ThinkPromptError', UNRECOVERED, 'reply_lost'],
    ['ThinkPromptError', 'Service Unavailable', 'turn_failed'],
    ['ThinkPromptError', 'Failed after 3 attempts. Last error: Input too long', 'input_too_long'],
    ['ThinkPromptError', 'prompt is too long: 205000 tokens', 'input_too_long'],
    ['ThinkPromptError', 'Failed after 3 attempts. Last error: Too Many Requests', 'rate_limited'],
    ['ThinkPromptError', 'Rate limit reached', 'rate_limited'],
    ['ThinkPromptError', 'invalid x-api-key: private-example', 'provider_auth_failed'],
    ['ThinkPromptError', 'Incorrect API key provided: private-example', 'provider_auth_failed'],
    ['ThinkPromptError', 'Unclassified submission error: private-example', 'turn_failed'],
    ['ThinkPromptAbortedError', 'Aborted', 'turn_aborted'],
    ['ThinkPromptSkippedError', 'Skipped', 'turn_skipped'],
  ])('keeps a terminal %s (%s) local to the turn under a safe reason', (name, message, reason) => {
    expect(agentConversationFailure(failure(name, message))).toBe(reason);
  });

  it('identifies a model that rejects forced tool calls while preserving the older lane policy', () => {
    const error = failure('ThinkPromptError', 'tool_choice: type "tool" and "any" are not supported for this model.');
    expect(agentConversationFailure(error)).toBe('tool_choice_unsupported');
    expect(agentConversationFailure(error, false)).toBe('provider');
  });

  it('leaves every other error to the caller', () => {
    expect(agentConversationFailure(new Error('database is down'))).toBeNull();
    expect(agentConversationFailure('ThinkPromptError')).toBeNull();
  });
});

describe('agentConversationStep', () => {
  it.each([
    [1, 30, '1 minute'],
    [0, 30, '1 minute'],
    [Number.NaN, 30, '1 minute'],
    [12.9, 30, '12 minutes'],
    [45, 30, '30 minutes'],
    [45, 120, '45 minutes'],
  ])('waits %d minutes within a maximum of %d as %s', async (minutes, maximum, duration) => {
    const prompt = vi.fn().mockResolvedValue({ value: 1 });
    const step = agentConversationStep({ prompt, do: vi.fn() }, 'run', 'group 1', maximum, vi.fn());
    await step.prompt('write', { prompt: 'Answer', output, timeoutMinutes: minutes });
    expect(step.turn('write')).toEqual({ executionId: 'run', stepName: 'group 1: write' });
    expect(prompt).toHaveBeenCalledExactlyOnceWith('group 1: write', { prompt: 'Answer', output, timeout: duration });
  });
});
