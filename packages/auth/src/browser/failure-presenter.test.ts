import { describe, expect, it } from 'vitest';

import { presentAuthFailure, presentUserCancelled } from './failure-presenter';
import { authFailureReason, type AuthAdapterFailure } from './types';

const context = {
  surface: 'wiki-iframe',
  navigation: 'popup',
  session: 'embed-cookie',
} as const;

describe('Auth failure presenter', () => {
  it.each(['network', 'deadline-exceeded'] as const)('keeps a %s logout failure retryable without claiming the session is cleared', (reason) => {
    const presentation = presentAuthFailure({
      kind: 'retryable', stage: 'session-confirmation', reason,
    }, { ...context, operation: 'logout' });
    expect(presentation.messageKey).toBe('logoutUnconfirmed');
    expect(presentation.actions).toEqual(['retry-current-stage']);
  });

  it('preserves the storage recovery instructions when logout cannot clear persistent credentials', () => {
    const presentation = presentAuthFailure({
      kind: 'terminal', stage: 'credential-storage', reason: 'storage-unavailable',
    }, { ...context, operation: 'logout' });
    expect(presentation.messageKey).toBe('logoutStorageUnavailable');
    expect(presentation.actions).toEqual(['update-host', 'retry-current-stage']);
  });

  it.each(['popup', 'external-browser'] as const)(
    'distinguishes session confirmation timeout from authorization waiting with %s navigation',
    (navigation) => {
      const presentation = presentAuthFailure({
        kind: 'retryable', stage: 'session-confirmation', reason: 'deadline-exceeded',
      }, { ...context, surface: 'workshop-tavern-iframe', navigation });
      expect(presentation.severity).toBe('error');
      expect(presentation.messageKey).toBe('sessionTimeout');
      expect(presentation.actions).toEqual(['restart-login']);
    },
  );

  it.each(['navigation', 'result-poll'] as const)(
    'preserves authorization waiting instructions for a %s timeout',
    (stage) => {
      const presentation = presentAuthFailure({
        kind: 'retryable', stage, reason: 'deadline-exceeded',
      }, context);
      expect(presentation.messageKey).toBe('authorizationTimeout');
      expect(presentation.actions).toEqual(['restart-login']);
    },
  );

  it('keeps capability probe timeout distinct and retryable at the current stage', () => {
    const presentation = presentAuthFailure({
      kind: 'retryable', stage: 'capability-probe', reason: 'deadline-exceeded',
    }, context);
    expect(presentation.messageKey).toBe('probeTimeout');
    expect(presentation.actions).toEqual(['retry-current-stage']);
  });

  it.each([
    [
      { kind: 'retryable', stage: 'capability-probe', reason: 'network' },
      'probeNetwork',
      ['retry-current-stage'],
    ],
    [
      { kind: 'retryable', stage: 'result-poll', reason: 'network' },
      'network',
      ['retry-current-stage'],
    ],
    [
      { kind: 'terminal', stage: 'session-confirmation', reason: 'cookie-missing' },
      'browserSessionStorageFailed',
      ['adjust-cookie-settings', 'restart-login'],
    ],
    [
      { kind: 'terminal', stage: 'oauth-callback', reason: 'invalid-credential' },
      'signInFailed',
      ['restart-login'],
    ],
  ] satisfies readonly [AuthAdapterFailure, string, string[]][])(
    'keeps %o distinct',
    (failure, messageKey, actions) => {
      const presentation = presentAuthFailure(failure, context);
      expect(presentation).toMatchObject({ severity: 'error', actions });
      expect(presentation.messageKey).toBe(messageKey);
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
    }).messageKey).toBe('tauriSessionStorageFailed');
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
      messageKey: 'cancelled',
      actions: ['none'],
    });
  });
});

describe('authFailureReason', () => {
  const failure = { kind: 'terminal', stage: 'session-confirmation', reason: 'unexpected-http-status' } as const;

  it('classifies an answered status but not a flow that threw, whose exception must group on its own', () => {
    expect(authFailureReason({ ...failure, status: 418 })).toBe('unexpected-http-status');
    expect(authFailureReason({ ...failure, status: 0, diagnostics: { error: new Error('defect') } })).toBeUndefined();
  });
});
