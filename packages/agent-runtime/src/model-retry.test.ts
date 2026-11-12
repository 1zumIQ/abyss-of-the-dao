import { describe, expect, it } from 'vitest';

import { agentModelRetryDelay, agentReplyLost } from '@daoyuan/agent-runtime/model-retry';

describe('agentReplyLost', () => {
  it.each([
    ['a relay error passed on as text', 'WorkBuddy: connection lost mid-reply (ECONNRESET: The socket connection was closed unexpectedly.)'],
    ['an error object', new Error('read ECONNRESET')],
    ['a broken body behind the AI SDK generic error', new Error('Failed to process successful response', {
      cause: new Error('Network connection lost.'),
    })],
  ])('recognizes %s', (_name, error) => {
    expect(agentReplyLost(error)).toBe(true);
  });

  it.each([
    ['a bad key', new Error('Incorrect API key provided')],
    ['a rate limit', new Error('Rate limit reached')],
    ['a generic failure without a connection cause', new Error('Failed to process successful response')],
    ['no error', undefined],
  ])('leaves %s to the Workflow', (_name, error) => {
    expect(agentReplyLost(error)).toBe(false);
  });
});

describe('agentModelRetryDelay', () => {
  it('doubles from thirty seconds, as Workflows backs off', () => {
    expect([0, 1, 2].map(agentModelRetryDelay)).toEqual(['30 seconds', '60 seconds', '120 seconds']);
  });
});
