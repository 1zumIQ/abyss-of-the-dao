import type { AuthAdapterFailure } from '@daoyuan/auth/browser';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { reportWorkshopAuthFailure, workshopAuthFailureDetails } from './auth-failure-reporting';

vi.mock('@daoyuan/workshop-observability/browser-reporter', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-observability/browser-reporter')>(),
  reportWorkshopClientFailure: vi.fn(() => '690fcd74-6c21-4c7f-a475-8fc5a6b1d894'),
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

  it('keeps the stage, cause, status, failure ID, attempts and request', () => {
    const error = new TypeError('Failed to fetch');
    reportWorkshopAuthFailure({
      kind: 'retryable',
      stage: 'session-confirmation',
      reason: 'server-unavailable',
      diagnostics: {
        error,
        status: 503,
        failureId: '690fcd74-6c21-4c7f-a475-8fc5a6b1d894',
        request: { endpoint: '/embed/external/attempt/result', elapsedMs: 60, pageHidden: false },
        attempts: 3,
        sessionBefore: 'authenticated',
      },
    });

    expect(reportedContext()).toEqual({
      error,
      context: {
        subsystem: 'identity',
        operation: 'browser_auth',
        failureId: '690fcd74-6c21-4c7f-a475-8fc5a6b1d894',
        httpStatus: 503,
        endpoint: '/embed/external/attempt/result',
        attempt: 3,
        retryable: true,
        errorProjection: {
          kind: 'BrowserAuthFailure',
          phase: 'session-confirmation',
          reason: 'server-unavailable',
          sessionBefore: 'authenticated',
          durationMs: 60,
          classification: 'page-visible',
        },
      },
    });
  });

  it('leaves a flow that threw to its own exception, without an invented status or reason', () => {
    reportWorkshopAuthFailure({
      kind: 'terminal',
      stage: 'session-confirmation',
      reason: 'unexpected-http-status',
      status: 0,
      diagnostics: { error: new Error('lost'), status: 0 },
    });

    const { context } = reportedContext();
    expect(context).not.toHaveProperty('httpStatus');
    expect(context).toMatchObject({ retryable: false, errorProjection: { kind: 'UnknownFailure', phase: 'session-confirmation' } });
    expect(context.errorProjection).not.toHaveProperty('reason');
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
    expect(workshopAuthFailureDetails(failure)).toBeNull();
  });

  it('gives the sign-in surface the server reference and the stage that failed', () => {
    const failureId = '690fcd74-6c21-4c7f-a475-8fc5a6b1d894';
    expect(workshopAuthFailureDetails({
      kind: 'retryable',
      stage: 'result-poll',
      reason: 'server-unavailable',
      diagnostics: { error: new Error('503'), status: 503, failureId },
    })).toMatchObject({ failureId, operation: 'browser_auth', stage: 'result-poll', reason: 'server-unavailable', httpStatus: 503 });
  });
});
