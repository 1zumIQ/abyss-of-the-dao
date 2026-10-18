import { describe, expect, it } from 'vitest';

import { isReviewClaimControlVisible } from './review-claim-visibility';

describe('review claim control visibility', () => {
  it('shows claim controls only while the submission is pending', () => {
    expect(isReviewClaimControlVisible(null)).toBe(true);
    expect(isReviewClaimControlVisible({ outcome: 'approved' })).toBe(false);
    expect(isReviewClaimControlVisible({ outcome: 'rejected' })).toBe(false);
  });
});
