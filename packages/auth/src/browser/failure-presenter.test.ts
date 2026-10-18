import { describe, expect, it } from 'vitest';

import { presentAuthFailure, presentUserCancelled } from './failure-presenter';
import type { AuthAdapterFailure } from './types';

const context = {
  surface: 'wiki-iframe',
  navigation: 'popup',
  session: 'embed-cookie',
} as const;

describe('Auth failure presenter', () => {
  it.each([
    [
      { kind: 'retryable', stage: 'capability-probe', reason: 'network' },
      '无法连接登录能力检测服务。请检查网络后重试。',
    ],
    [
      { kind: 'retryable', stage: 'result-poll', reason: 'network' },
      '暂时无法连接登录服务。请检查网络后再试。',
    ],
    [
      { kind: 'terminal', stage: 'session-confirmation', reason: 'cookie-missing' },
      'Discord 授权已完成，但浏览器没能保存登录状态。请允许网站保存登录信息后再试。',
    ],
    [
      { kind: 'terminal', stage: 'oauth-callback', reason: 'invalid-credential' },
      '没能连接 Discord，请再试一次',
    ],
  ] satisfies readonly [AuthAdapterFailure, string][])(
    'keeps %o distinct',
    (failure, message) => {
      expect(presentAuthFailure(failure, context).message).toBe(message);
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
      message: '已取消 Discord 登录',
      actions: ['none'],
    });
  });
});

