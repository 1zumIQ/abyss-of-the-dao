import { describe, expect, it } from 'vitest';

import { driftOutcome, formatJsonArtifact } from './operation';

describe('driftOutcome', () => {
  it('fails only a checked plan with pending changes', () => {
    expect(driftOutcome('Rules', { update: 1, add: 2 }, true)).toEqual({
      status: 'failed',
      reason: 'Rules has drifted: 1 to update, 2 to add',
    });
    expect(driftOutcome('Rules', { update: 1, add: 0 }, false)).toEqual({ status: 'passed' });
    expect(driftOutcome('Rules', { update: 0, add: 0 }, true)).toEqual({ status: 'passed' });
  });
});

describe('formatJsonArtifact', () => {
  it('pretty-prints with a final newline', () => {
    expect(formatJsonArtifact({ a: [1] })).toBe('{\n  "a": [\n    1\n  ]\n}\n');
  });
});
