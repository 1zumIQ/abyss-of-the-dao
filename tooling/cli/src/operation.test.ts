import { describe, expect, it } from 'vitest';

import { driftOutcome } from './operation';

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
