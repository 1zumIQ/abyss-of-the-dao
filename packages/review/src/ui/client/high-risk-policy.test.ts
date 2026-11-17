import { describe, expect, it } from 'vitest';

import {
  publicationRetryConfirmationPolicy,
  reviewDecisionConfirmationPolicy,
} from './high-risk-policy';

describe('review high-risk confirmation policies', () => {
  it.each([
    ['approve', /Publication starts automatically/u],
    ['reject', /reason and feedback.*resubmit/u],
  ] as const)('identifies the %s target, consequence, and irreversibility', (
    action,
    consequence,
  ) => {
    const policy = reviewDecisionConfirmationPolicy(action, 'Snow v1.2.3（submission-123）');

    expect(policy.targetLabel).toBe('Snow v1.2.3（submission-123）');
    expect(policy.consequence).toMatch(consequence);
    expect(policy.irreversibility).toMatch(/can't be undone/u);
  });

  it('warns that a publication retry cannot be cancelled', () => {
    const policy = publicationRetryConfirmationPolicy('mod:pub.snow@1.2.3（publication-123）');

    expect(policy.targetLabel).toBe('mod:pub.snow@1.2.3（publication-123）');
    expect(policy.consequence).toMatch(/resume.*current progress/u);
    expect(policy.irreversibility).toMatch(/can't be cancelled/u);
  });
});
