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
    ['approve', 'Approval cannot be undone'],
    ['reject', 'Rejection cannot be undone for this submission'],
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

  it('warns that a publication retry cannot be cancelled', () => {
    const description = highRiskConfirmationDescription(
      publicationRetryConfirmationPolicy(
        'mod:pub.snow@1.2.3（publication-123）',
      ),
    );

    expect(description).toContain('Target: mod:pub.snow@1.2.3（publication-123）');
    expect(description).toContain('resume from its current progress');
    expect(description).toContain("Once scheduled, this retry cannot be cancelled");
  });
});
