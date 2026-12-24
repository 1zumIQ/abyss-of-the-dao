import { messages } from './messages';
import { describe, expect, it } from 'vitest';

import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { presentReviewMutationFailure } from './failure-presentation';

const fallback = 'presentreviewdecisionfailure.theReviewDecisionDidNotCompleteReloadAndRetry';

describe('review action failure presentation', () => {
  it.each([
    ['REVIEW_OWNER_INELIGIBLE', 409, 'presentreviewdecisionfailure.theModAuthorIsNotEligibleToPublishSo'],
    ['REVIEW_DEPENDENCY_INVALID', 422, 'presentreviewdecisionfailure.currentPublicationChecksFailedSoApprovalDidNotComplete'],
    ['REVIEW_FEEDBACK_LOCATOR_INVALID', 422, 'presentreviewdecisionfailure.theFeedbackTargetOrLocationIsInvalidSoThe'],
    ['PUBLICATION_NOT_RETRYABLE', 409, 'publicationretry.theCurrentStatusDoesNotAllowRetries'],
  ] as const)('localizes %s without the stored diagnostic', (code, status, key) => {
    const error = new WorkshopMutationError('Private diagnostic from the server', status, code);
    for (const locale of ['en', 'zh'] as const) {
      expect(presentReviewMutationFailure(error, fallback, locale)).toBe(messages[locale][key]);
    }
  });

  it('keeps unknown outcomes ahead of domain copy and unknown codes ahead of raw diagnostics', () => {
    expect(presentReviewMutationFailure(
      new WorkshopMutationError('Private diagnostic', 422, 'REVIEW_DEPENDENCY_INVALID', true), fallback, 'zh',
    )).toMatch(/结果未确认/u);
    expect(presentReviewMutationFailure(
      new WorkshopMutationError('Private diagnostic', 400, 'FUTURE_CODE'), fallback, 'zh',
    )).toMatch(/审核未完成/u);
    expect(presentReviewMutationFailure(new TypeError('Private diagnostic'), fallback, 'zh'))
      .toMatch(/审核未完成/u);
  });
});
