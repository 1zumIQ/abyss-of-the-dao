import { describe, expect, it } from 'vitest';

import { presentAuthFailure, presentUserCancelled } from './failure-presenter';
import type { AuthAdapterFailure } from './types';

const context = {
  surface: 'wiki-iframe',
  navigation: 'popup',
  session: 'embed-cookie',
} as const;

describe('Auth failure presenter', () => {
  it('keeps a failed logout retryable without claiming the session is cleared', () => {
    const presentation = presentAuthFailure({
      kind: 'retryable', stage: 'session-confirmation', reason: 'network',
    }, { ...context, operation: 'logout' });
    expect(presentation.message).toContain('未能确认退出');
    expect(presentation.actions).toEqual(['retry-current-stage']);
  });

  it('preserves the storage recovery instructions when logout cannot clear persistent credentials', () => {
    const presentation = presentAuthFailure({
      kind: 'terminal', stage: 'credential-storage', reason: 'storage-unavailable',
    }, { ...context, operation: 'logout' });
    expect(presentation.message).toContain('无法安全保存登录凭据');
    expect(presentation.actions).toEqual(['update-host', 'retry-current-stage']);
  });

  it.each(['popup', 'external-browser'] as const)(
    'distinguishes session confirmation timeout from authorization waiting with %s navigation',
    (navigation) => {
      const presentation = presentAuthFailure({
        kind: 'retryable', stage: 'session-confirmation', reason: 'deadline-exceeded',
      }, { ...context, surface: 'workshop-tavern-iframe', navigation });
      expect(presentation.severity).toBe('error');
      expect(presentation.message).toContain('确认登录状态超时');
      expect(presentation.message).toContain('若尚未打开 Discord 授权页');
      expect(presentation.message).not.toContain('请确认已完成 Discord 授权');
      expect(presentation.actions).toEqual(['restart-login']);
    },
  );

  it.each(['navigation', 'result-poll'] as const)(
    'preserves authorization waiting instructions for a %s timeout',
    (stage) => {
      const presentation = presentAuthFailure({
        kind: 'retryable', stage, reason: 'deadline-exceeded',
      }, context);
      expect(presentation.message).toContain('等待授权结果超时');
      expect(presentation.message).not.toContain('若尚未打开 Discord 授权页');
      expect(presentation.actions).toEqual(['restart-login']);
    },
  );

  it('keeps capability probe timeout distinct and retryable at the current stage', () => {
    const presentation = presentAuthFailure({
      kind: 'retryable', stage: 'capability-probe', reason: 'deadline-exceeded',
    }, context);
    expect(presentation.message).toContain('登录能力检测超时');
    expect(presentation.actions).toEqual(['retry-current-stage']);
  });

  it('keeps session confirmation timeout during logout from asking for another login', () => {
    const presentation = presentAuthFailure({
      kind: 'retryable', stage: 'session-confirmation', reason: 'deadline-exceeded',
    }, { ...context, operation: 'logout' });
    expect(presentation.message).toContain('未能确认退出');
    expect(presentation.actions).toEqual(['retry-current-stage']);
  });

  it.each([
    [
      { kind: 'retryable', stage: 'capability-probe', reason: 'network' },
      '登录能力检测',
      ['retry-current-stage'],
    ],
    [
      { kind: 'retryable', stage: 'result-poll', reason: 'network' },
      '连接登录服务',
      ['retry-current-stage'],
    ],
    [
      { kind: 'terminal', stage: 'session-confirmation', reason: 'cookie-missing' },
      '没能保存登录状态',
      ['adjust-cookie-settings', 'restart-login'],
    ],
    [
      { kind: 'terminal', stage: 'oauth-callback', reason: 'invalid-credential' },
      '登录未能完成',
      ['restart-login'],
    ],
  ] satisfies readonly [AuthAdapterFailure, string, string[]][])(
    'keeps %o distinct',
    (failure, fragment, actions) => {
      const presentation = presentAuthFailure(failure, context);
      expect(presentation).toMatchObject({ severity: 'error', actions });
      expect(presentation.message).toContain(fragment);
    },
  );

  it('uses the external Cookie-missing wording only for the external navigation', () => {
    expect(presentAuthFailure({
      kind: 'terminal',
      stage: 'session-confirmation',
      reason: 'cookie-missing',
    }, {
      ...context,
      surface: 'tauri-wiki-iframe',
      navigation: 'external-browser',
    }).message).toContain('TauriTavern');
  });

  it('maps the two explicit capability-unavailable reasons without an unknown fallback', () => {
    expect(presentAuthFailure({
      kind: 'capability-unavailable',
      reason: 'cookie-roundtrip-missed',
    }, context)).toMatchObject({
      actions: ['open-top-level-workshop'],
    });
    expect(presentAuthFailure({
      kind: 'capability-unavailable',
      reason: 'verified-host-unsupported',
    }, context)).toMatchObject({
      actions: ['open-top-level-workshop', 'update-host'],
    });
  });

  it('keeps explicit user cancellation out of adapter failures', () => {
    expect(presentUserCancelled()).toEqual({
      severity: 'info',
      message: expect.stringContaining('已取消'),
      actions: ['none'],
    });
  });
});

