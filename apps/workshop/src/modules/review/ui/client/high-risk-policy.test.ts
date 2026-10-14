import { describe, expect, it } from 'vitest';

import {
  highRiskConfirmationDescription,
} from '@/modules/shell/ui/HighRiskConfirmDialog';

import {
  publicationRetryConfirmationPolicy,
  reviewDecisionConfirmationPolicy,
} from './high-risk-policy';

describe('review high-risk confirmation policies', () => {
  it.each([
    ['approve', 'After approval, this submission cannot be rejected'],
    ['reject', 'After rejection, this submission cannot be approved'],
  ] as const)('identifies the %s target, consequence, and irreversibility', (
    action,
    irreversibleCopy,
  ) => {
    const description = highRiskConfirmationDescription(
      reviewDecisionConfirmationPolicy(action, 'Snow v1.2.3（submission-123）'),
    );

    expect(description).toContain('Target: Snow v1.2.3（submission-123）');
    expect(description).toContain('Consequence: ');
    expect(description).toContain(`Irreversible: ${irreversibleCopy}`);
  });

  it('warns that a publication retry creates an immutable new attempt', () => {
    const description = highRiskConfirmationDescription(
      publicationRetryConfirmationPolicy(
        'mod:pub.snow@1.2.3（publication-123）',
      ),
    );

    expect(description).toContain('Target: mod:pub.snow@1.2.3（publication-123）');
    expect(description).toContain('starts a new attempt');
    expect(description).toContain("The registered retry attempt cannot be cancelled or deleted");
  });
});
