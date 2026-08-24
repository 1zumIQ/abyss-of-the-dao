import { describe, expect, it } from 'vitest';

import {
  WorkshopTavernApplyPlanError,
  WorkshopTavernSessionTerminatedError,
} from '@/modules/local-preview/client/workshop-preview-errors';
import {
  WorkshopPrivateArtifactReadError,
} from '@/modules/local-preview/client/private-artifact-fetch';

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

  it.each([
    ['authorization-required', 'artifact-authorization-required', 'action'],
    ['temporarily-unavailable', 'artifact-unavailable', 'registry'],
    ['verification-failed', 'artifact-invalid', 'registry'],
  ] as const)(
    'presents a safe %s private artifact failure',
    (reason, code, category) => {
    const result = classifyWorkshopPreviewFailure(
      new WorkshopPrivateArtifactReadError(reason),
    );

    expect(result.ui).toMatchObject({
      target: 'action',
      error: { code, category },
    });
    expect(result.ui?.error.message).not.toContain('自动检查引擎');
    expect(result.report === null).toBe(reason === 'authorization-required');
  },
  );

  it('keeps an already-owned Tavern connection end local and silent', () => {
    const result = classifyWorkshopPreviewFailure(
      new WorkshopTavernSessionTerminatedError(),
    );

    expect(result.ui).toMatchObject({
      target: 'action',
      error: { code: 'session-ended' },
    });
    expect(result.report).toBeNull();
  });
});
