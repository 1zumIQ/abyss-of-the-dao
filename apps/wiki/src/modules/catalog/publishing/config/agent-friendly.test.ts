import { describe, expect, it } from 'vitest';
import {
  AGENT_FRIENDLY_ENV_KEY,
  acceptsAgentMarkdown,
  isAgentFriendlyEnabled,
  parseAgentFriendlyEnabled,
} from './agent-friendly.mjs';

describe('publishing agent-friendly policy', () => {
  it('defaults to enabled and accepts only explicit lowercase booleans', () => {
    expect(parseAgentFriendlyEnabled(undefined)).toBe(true);
    expect(parseAgentFriendlyEnabled('true')).toBe(true);
    expect(parseAgentFriendlyEnabled('false')).toBe(false);
    expect(isAgentFriendlyEnabled({})).toBe(true);
    expect(isAgentFriendlyEnabled({ [AGENT_FRIENDLY_ENV_KEY]: 'false' })).toBe(false);
  });

  it('rejects empty, capitalized, and unsupported values', () => {
    for (const value of ['', 'TRUE', 'False', '0', '1']) {
      expect(() => parseAgentFriendlyEnabled(value)).toThrow(AGENT_FRIENDLY_ENV_KEY);
    }
  });

  it.each([
    ['text/markdown', true],
    ['text/html, TEXT/MARKDOWN; q=0.5', true],
    ['text/markdown;q=0, text/html', false],
    ['text/markdown; q=0.000, text/html', false],
    ['text/html', false],
    ['*/*', false],
  ])('negotiates the Markdown media type from %s', (accept, expected) => {
    expect(acceptsAgentMarkdown(accept)).toBe(expected);
  });
});
