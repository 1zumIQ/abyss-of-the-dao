import { describe, expect, it } from '@jest/globals';
import {
  AGENT_FRIENDLY_ENV_KEY,
  isAgentFriendlyEnabled,
  parseAgentFriendlyEnabled,
} from './agent-friendly.cjs';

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
});
