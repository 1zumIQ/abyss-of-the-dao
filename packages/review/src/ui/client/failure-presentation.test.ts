import { describe, expect, it } from 'vitest';

import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { presentReviewMutationFailure } from './failure-presentation';

const fallback = 'presentreviewdecisionfailure.theReviewDecisionDidNotCompleteReloadAndRetry';

describe('review action failure presentation', () => {
  it.each([
    ['REVIEW_OWNER_INELIGIBLE', 409, /author can't publish/u, /没有发布资格/u],
    ['REVIEW_DEPENDENCY_INVALID', 422, /Latest checks failed/u, /最新检查/u],
    ['REVIEW_FEEDBACK_LOCATOR_INVALID', 422, /feedback location/u, /反馈位置/u],
    ['PUBLICATION_NOT_RETRYABLE', 409, /Retry not allowed/u, /不允许重试/u],
  ] as const)('localizes %s without the stored diagnostic', (code, status, english, chinese) => {
    const error = new WorkshopMutationError('Private diagnostic from the server', status, code);
    expect(presentReviewMutationFailure(error, fallback, 'en')).toMatch(english);
    expect(presentReviewMutationFailure(error, fallback, 'zh')).toMatch(chinese);
    expect(presentReviewMutationFailure(error, fallback, 'zh')).not.toContain(error.message);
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
