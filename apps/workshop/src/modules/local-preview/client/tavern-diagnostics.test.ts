import { beforeEach, describe, expect, it, vi } from 'vitest';

const sentry = vi.hoisted(() => ({
  captureException: vi.fn(),
  scope: { setContext: vi.fn(), setFingerprint: vi.fn(), setTag: vi.fn() },
}));
vi.mock('@sentry/nextjs', () => ({
  captureException: sentry.captureException,
  withScope(callback: (scope: typeof sentry.scope) => void) { callback(sentry.scope); },
}));

import { sanitizeWorkshopSentryEvent } from '@/platform/observability';
import { formatWorkshopFailureDetails } from '@/platform/observability/support';
import { describeWorkshopTavernClientFailure, reportWorkshopTavernClientFailure } from './tavern-diagnostics';
import { WorkshopTavernBridgeActionError, WorkshopTavernBridgeTransportError } from './workshop-preview-errors';

describe('Tavern failure reporting', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('uses the same identity and classification in Console, exported details and sanitized Sentry', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const actionId = 'action_08e060bf570974a0a73559d4b1c946af2b44';
    const error = new WorkshopTavernBridgeActionError('host-incompatible', false, {
      stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'worldbook-binding-missing',
    }, actionId);
    const failureId = reportWorkshopTavernClientFailure(error, 'tavern_capture_snapshot');
    expect(reportWorkshopTavernClientFailure(error, 'tavern_capture_snapshot')).toBe(failureId);
    expect(sentry.captureException).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledOnce();
    const failure = sentry.scope.setContext.mock.calls[0]?.[1];
    const event = sanitizeWorkshopSentryEvent({ type: undefined, contexts: { workshop: failure },
      request: { url: 'https://private.example/character' }, extra: { body: 'private lore' },
      exception: { values: [{ type: 'Error', value: 'private local error' }] },
    }, { originalException: error });
    expect(event?.contexts?.workshop).toMatchObject({ failureId, actionId,
      error: { code: 'host-incompatible', phase: 'ownership-scan', field: 'worldbook-bindings', reason: 'worldbook-binding-missing' },
    });
    expect(event?.exception?.values?.[0]?.value).toBe('host-incompatible: worldbook-binding-missing');
    expect(event?.tags).toMatchObject({ 'workshop.failure_id': failureId, 'workshop.action_id': actionId });
    const exported = formatWorkshopFailureDetails({ ...describeWorkshopTavernClientFailure(error), failureId, operation: 'tavern_capture_snapshot' });
    for (const value of [failureId, actionId, 'ownership-scan', 'worldbook-bindings', 'worldbook-binding-missing']) {
      expect(exported).toContain(value);
    }
    expect(JSON.stringify(event)).not.toContain('private');
    expect(event?.fingerprint).not.toContain(actionId);
  });

  it('separates failures by reason and target while keeping repeated actions grouped', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fingerprints = [
      { field: 'worldbook-bindings' as const, reason: 'worldbook-binding-missing' as const },
      { field: 'worldbook-bindings' as const, reason: 'character-bindings-unsynchronized' as const },
      { field: 'worldbook-bindings' as const, reason: 'host-http-error' as const },
      { field: 'worldbook-names' as const, reason: 'host-http-error' as const },
      { field: 'worldbook-bindings' as const, reason: 'host-http-error' as const, providerStatus: 403 },
      { field: 'worldbook-bindings' as const, reason: 'host-http-error' as const, providerStatus: 500 },
    ].map((diagnostic) => {
      const error = new WorkshopTavernBridgeActionError('host-incompatible', false, { stage: 'ownership-scan', ...diagnostic });
      reportWorkshopTavernClientFailure(error, 'tavern_capture_snapshot');
      const failure = sentry.scope.setContext.mock.calls.at(-1)?.[1];
      return sanitizeWorkshopSentryEvent({ type: undefined, contexts: { workshop: failure } }, { originalException: error })?.fingerprint;
    });
    expect(new Set(fingerprints.map(value => JSON.stringify(value))).size).toBe(6);
  });

  it('reports transport timeouts without serializing their original cause', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new WorkshopTavernBridgeTransportError('prepare', 'timeout', new Error('private token'), {
      stage: 'artifact-download', durationMs: 240_000, budgetMs: 240_000,
    });
    reportWorkshopTavernClientFailure(error, 'tavern_prepare_apply');
    const failure = sentry.scope.setContext.mock.calls[0]?.[1];
    expect(failure.error).toMatchObject({ phase: 'artifact-download', reason: 'timeout', durationMs: 240_000 });
    expect(JSON.stringify(failure)).not.toContain('private token');
  });

  it('preserves the original failure when reporting is unavailable', () => {
    vi.spyOn(console, 'error').mockImplementation(() => { throw new Error('Console unavailable'); });
    sentry.captureException.mockImplementationOnce(() => { throw new Error('Sentry unavailable'); });
    const error = new WorkshopTavernBridgeActionError('host-incompatible', false, { stage: 'ownership-scan', reason: 'host-request-failed' });
    expect(() => reportWorkshopTavernClientFailure(error, 'tavern_capture_snapshot')).not.toThrow();
    expect(describeWorkshopTavernClientFailure(error)).toMatchObject({ reason: 'host-request-failed' });
  });
});
