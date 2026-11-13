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
  gate: (answer: { value: number }) => AgentAnswerVerdict<string> = ({ value }) => ({ accepted: `accepted ${value}` }),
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
      gate: async (answer) => gate(answer),
      clearConversation,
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

  it('returns a schema failure and a turn without an answer as messages', async () => {
    const invalid = failure('ThinkPromptValidationError', 'invalid', { issues: [{ path: ['value'], message: 'Too small' }] });
    const noAnswer = failure('ThinkPromptError', 'Model ended the turn without calling the think_final_answer tool');
    const chat = conversation([invalid, noAnswer, { value: 3 }]);
    await expect(chat.run()).resolves.toBe('accepted 3');
    expect(chat.rounds[1]!.prompt).toContain('- value: Too small');
    expect(chat.rounds[2]!.prompt).toContain('without giving an answer');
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
    expect(agentConversationFailure(failure('ThinkPromptError', UNRECOVERED))).toBe('provider');
  });

  it('leaves every other error to the caller', () => {
    expect(agentConversationFailure(failure('ThinkPromptAbortedError'))).toBeNull();
    expect(agentConversationFailure(new Error('database is down'))).toBeNull();
    expect(agentConversationFailure('ThinkPromptError')).toBeNull();
  });
});
