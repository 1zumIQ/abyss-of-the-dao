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
    ['approve', '批准后不能把这次提交改为驳回'],
    ['reject', '驳回后不能把这次提交改为批准'],
  ] as const)('identifies the %s target, consequence, and irreversibility', (
    action,
    irreversibleCopy,
  ) => {
    const description = highRiskConfirmationDescription(
      reviewDecisionConfirmationPolicy(action, 'Snow v1.2.3（submission-123）'),
    );

    expect(description).toContain('目标：Snow v1.2.3（submission-123）');
    expect(description).toContain('后果：');
    expect(description).toContain(`不可撤销：${irreversibleCopy}`);
  });

  it('warns that a publication retry creates an immutable new attempt', () => {
    const description = highRiskConfirmationDescription(
      publicationRetryConfirmationPolicy(
        'mod:pub.snow@1.2.3（publication-123）',
      ),
    );

    expect(description).toContain('目标：mod:pub.snow@1.2.3（publication-123）');
    expect(description).toContain('发起一次新的尝试');
    expect(description).toContain('重试登记后不能撤销或删除这次尝试');
  });
});
