import { describe, expect, it } from 'vitest';

import {
  WorkshopTavernApplyPlanError,
} from '@/modules/local-preview/client/workshop-preview-errors';

import { classifyWorkshopPreviewFailure } from './workshop-preview-failure-policy';

describe('Workshop Tavern apply-plan failure presentation', () => {
  it('presents safe recognition guidance and reports the stable reason', () => {
    const result = classifyWorkshopPreviewFailure(
      new WorkshopTavernApplyPlanError(
        'plan-invalid',
        'builtin-regex-change-invalid',
      ),
    );

    expect(result.ui).toMatchObject({
      target: 'action',
      error: { code: 'tavern-plan-invalid', category: 'action' },
    });
    expect(result.ui?.error.message).not.toContain('自动检查引擎');
    expect(result.report?.projection.code).toBe(
      'WORKSHOP_TAVERN_APPLY_PLAN_BUILTIN_REGEX_CHANGE_INVALID',
    );
  });

  it('keeps an unexpected plan-contract failure in the internal category', () => {
    const result = classifyWorkshopPreviewFailure(
      new WorkshopTavernApplyPlanError(
        'plan-invalid',
        'plan-contract-invalid',
      ),
    );

    expect(result.ui?.error).toMatchObject({
      code: 'check-engine-failed',
      category: 'internal',
    });
  });
});
