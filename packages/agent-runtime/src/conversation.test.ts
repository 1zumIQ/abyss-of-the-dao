import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  agentConversationFailure,
  agentPromptTimedOut,
  runAgentConversation,
  type AgentAnswerVerdict,
  type AgentConversationStep,
} from '@daoyuan/agent-runtime/conversation';

const output = z.object({ value: z.number() });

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
    async sleep(_name, duration) {
      events.push(`sleep ${duration}`);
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

  it('restarts from the first message in a cleared conversation after a provider failure, with growing delays', async () => {
    const lost = failure('ThinkPromptError', 'connection lost mid-reply');
    const chat = conversation([lost, lost, lost, { value: 4 }]);
    await expect(chat.run()).resolves.toBe('accepted 4');
    expect(chat.events).toEqual([
      'review',
      'sleep 30 seconds',
      'clear',
      'review round 2',
      'sleep 60 seconds',
      'clear',
      'review round 3',
      'sleep 120 seconds',
      'clear',
      'review round 4',
    ]);
    expect(chat.rounds.every(({ prompt }) => prompt === 'Review it')).toBe(true);
  });

  it('surfaces the provider failure once the restarts are used up', async () => {
    const lost = failure('ThinkPromptError', 'connection lost mid-reply');
    const chat = conversation([lost]);
    await expect(chat.run()).rejects.toBe(lost);
    expect(chat.rounds).toHaveLength(4);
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
    expect(agentConversationFailure(failure('ThinkPromptError', 'connection lost mid-reply'))).toBe('provider');
  });

  it('leaves every other error to the caller', () => {
    expect(agentConversationFailure(failure('ThinkPromptAbortedError'))).toBeNull();
    expect(agentConversationFailure(new Error('database is down'))).toBeNull();
    expect(agentConversationFailure('ThinkPromptError')).toBeNull();
  });
});
