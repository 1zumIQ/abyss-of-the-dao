import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  agentConversationFailure,
  agentPromptTimedOut,
  runAgentConversation,
  type AgentAnswerVerdict,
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
  options: Readonly<{ answerReturns?: number; restartPrompt?: (previous: string) => string }> = {},
) {
  const rounds: { name: string; prompt: string }[] = [];
  const events: string[] = [];
  const clearConversation = vi.fn(async () => {
    events.push('clear');
  });
  const step: AgentConversationStep = {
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
  });

  it.each([
    ['ThinkPromptError', UNRECOVERED],
    ['ThinkPromptError', 'Failed after 3 attempts. Last error: Input too long'],
    ['ThinkPromptError', 'Unclassified submission error'],
    ['ThinkPromptAbortedError', 'Aborted'],
    ['ThinkPromptSkippedError', 'Skipped'],
  ])('keeps a terminal prompt without evidence of a provider outage local to the turn (%s, %s)', (name, message) => {
    expect(agentConversationFailure(failure(name, message))).toBe('turn_failed');
  });

  it('leaves every other error to the caller', () => {
    expect(agentConversationFailure(new Error('database is down'))).toBeNull();
    expect(agentConversationFailure('ThinkPromptError')).toBeNull();
  });
});
