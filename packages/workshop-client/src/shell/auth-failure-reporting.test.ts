import type { AuthAdapterFailure } from '@daoyuan/auth/browser';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { reportWorkshopAuthFailure } from './auth-failure-reporting';

vi.mock('@daoyuan/workshop-observability/browser-reporter', () => ({
  reportWorkshopClientFailure: vi.fn(() => null),
}));

const report = vi.mocked(reportWorkshopClientFailure);

function reportedContext() {
  expect(report).toHaveBeenCalledOnce();
  const [error, context, options] = report.mock.calls[0]!;
  expect(options).toEqual({ logToConsole: false });
  // The sanitizer silently drops a context its schema rejects.
  expect(createSanitizedWorkshopFailure(error, 'browser', { ...context, boundary: 'react' })).not.toBeNull();
  return { error, context };
}

describe('Workshop Auth failure reporting', () => {
  beforeEach(() => {
    report.mockClear();
  });

  it('keeps the stage, cause, status, failure ID and request lifetime', () => {
    const error = new TypeError('Failed to fetch');
    reportWorkshopAuthFailure({
      kind: 'retryable',
      stage: 'session-confirmation',
      reason: 'server-unavailable',
      diagnostics: {
        error,
        status: 503,
        failureId: '690fcd74-6c21-4c7f-a475-8fc5a6b1d894',
        request: { endpoint: '/embed/bootstrap', elapsedMs: 60, pageHidden: false },
      },
    });

    expect(reportedContext()).toEqual({
      error,
      context: {
        subsystem: 'identity',
        operation: 'browser_auth',
        failureId: '690fcd74-6c21-4c7f-a475-8fc5a6b1d894',
        httpStatus: 503,
        retryable: true,
        errorProjection: {
          kind: 'BrowserAuthFailure',
          phase: 'session-confirmation',
          reason: 'server-unavailable',
          durationMs: 60,
          classification: 'page-visible',
        },
      },
    });
  });

  it('omits a transport status the failure schema cannot carry', () => {
    reportWorkshopAuthFailure({
      kind: 'terminal',
      stage: 'session-confirmation',
      reason: 'unexpected-http-status',
      status: 0,
      diagnostics: { error: new Error('lost'), status: 0 },
    });

    const { context } = reportedContext();
    expect(context).not.toHaveProperty('httpStatus');
    expect(context).toMatchObject({ retryable: false, errorProjection: { reason: 'unexpected-http-status' } });
  });

  it.each([
    { kind: 'terminal', stage: 'oauth-callback', reason: 'invalid-credential' },
    {
      kind: 'capability-unavailable',
      reason: 'cookie-roundtrip-missed',
      diagnostics: { error: new Error('probe') },
    },
  ] as const satisfies readonly AuthAdapterFailure[])('keeps $reason local', (failure) => {
    reportWorkshopAuthFailure(failure);
    expect(report).not.toHaveBeenCalled();
  });
});
