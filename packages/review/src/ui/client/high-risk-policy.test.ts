import { messages } from './messages';
import { describe, expect, it } from 'vitest';

import {
  publicationRetryConfirmationPolicy,
  reviewDecisionConfirmationPolicy,
} from './high-risk-policy';

describe('review high-risk confirmation policies', () => {
  it.each([
    ['approve', 'reviewdecisionconfirmationpolicy.theApprovalDecisionIsSavedPermanentlyAndAutomaticallyStarts', 'reviewdecisionconfirmationpolicy.afterApprovalThisSubmissionCannotBeRejectedLaterPublication'],
    ['reject', 'reviewdecisionconfirmationpolicy.theRejectionReasonAndPreciseFeedbackAreSavedPermanently', 'reviewdecisionconfirmationpolicy.afterRejectionThisSubmissionCannotBeApproved'],
  ] as const)('identifies the %s target, consequence, and irreversibility', (
    action,
    consequence,
    irreversible,
  ) => {
    const policy = reviewDecisionConfirmationPolicy(action, 'Snow v1.2.3（submission-123）');

    expect(policy.targetLabel).toBe('Snow v1.2.3（submission-123）');
    expect(policy.consequence).toBe(messages.en[consequence]);
    expect(policy.irreversibility).toBe(messages.en[irreversible]);
  });

  it('warns that a publication retry cannot be cancelled', () => {
    const policy = publicationRetryConfirmationPolicy('mod:pub.snow@1.2.3（publication-123）');

    expect(policy.targetLabel).toBe('mod:pub.snow@1.2.3（publication-123）');
    expect(policy.consequence).toBe(messages.en['publicationretryconfirmationpolicy.theSystemStartsANewAttemptFromCurrentPublication']);
    expect(policy.irreversibility).toBe(messages.en['publicationretryconfirmationpolicy.theRegisteredRetryAttemptCannotBeCancelledOrDeleted']);
  });
});
