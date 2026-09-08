import { describe, expect, it } from 'vitest';
import { WorkshopCryptoError } from '@daoyuan/catalog/embed/protocol/workshop-crypto';

import {
  WorkshopTavernApplyPlanError,
  WorkshopTavernSessionTerminatedError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewWorkerActionError,
} from '@/modules/local-preview/client/workshop-preview-errors';
import {
  WorkshopPrivateArtifactReadError,
} from '@/modules/local-preview/client/private-artifact-fetch';

import { classifyWorkshopPreviewFailure } from './workshop-preview-failure-policy';

describe('Workshop Tavern apply-plan failure presentation', () => {
  it.each(['CRYPTO_UNAVAILABLE', 'CRYPTO_ALGORITHM_UNSUPPORTED', 'CRYPTO_OPERATION_FAILED'] as const)(
    'keeps %s distinct in directory and artifact diagnostics', (reason) => {
      const cause = new WorkshopCryptoError(reason, 'SHA-256', 'digest', { cause: new Error('private value') });
      for (const error of [cause, new WorkshopPreviewBootstrapError('registry-load', { registryFailureReason: reason, cause })]) {
        const result = classifyWorkshopPreviewFailure(error);
        expect(result.report?.projection.reason).toBe(reason);
        expect(result.ui?.error.message).toContain(reason === 'CRYPTO_OPERATION_FAILED' ? '异常' : '更新浏览器');
        expect(result.ui?.error.message).not.toMatch(/内容校验未通过|信任配置不一致|private value/u);
      }
    },
  );

  it('uses the optional reason for preset guidance and retains generic historical failures', () => {
    const failure = { category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null } as const;
    const historical = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError(failure));
    expect(historical.ui?.error).toMatchObject({ code: 'check-incomplete', retryable: true });

    const current = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError({
      ...failure,
      reason: 'preset-only-package',
    }));
    expect(current.ui).toMatchObject({
      target: 'action',
      error: { code: 'preset-only-package', category: 'action', retryable: false },
    });
    expect(current.ui?.error.message).toContain('无可安装内容');
    expect(current.report).toBeNull();
  });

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
