/** @vitest-environment jsdom */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient, getCurrentScope } from '@sentry/browser';
import type { Envelope, ErrorEvent } from '@sentry/core';

const delivered = vi.hoisted(() => [] as Envelope[]);

vi.mock('@sentry/browser', async () => {
  const sdk = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
  return {
    ...sdk,
    makeFetchTransport: () => ({
      send: async (envelope: Envelope) => { delivered.push(envelope); return { statusCode: 200 }; },
      flush: async () => true,
    }),
  };
});
// Vitest resolves Next's server entry; exercise its real browser SDK exports.
vi.mock('@sentry/nextjs', async () => import('@sentry/browser'));

import { loadWorkshopBrowserObservability } from '@/platform/observability/client/loader';
import { writeWorkshopErrorReportingPreference } from '@/platform/observability/client/error-reporting-preference';
import { formatWorkshopFailureDetails } from '@/platform/observability/support';
import { describeWorkshopTavernClientFailure, reportWorkshopTavernClientFailure } from './tavern-diagnostics';
import { WorkshopTavernBridgeActionError, WorkshopTavernBridgeTransportError } from './workshop-preview-errors';

function outgoingEvents(): ErrorEvent[] {
  return delivered.flatMap(([, items]) => items
    .filter(([header]) => header.type === 'event')
    .map(([, event]) => event as ErrorEvent));
}

beforeAll(async () => {
  window.localStorage.clear();
  writeWorkshopErrorReportingPreference(true);
  loadWorkshopBrowserObservability('true', 'https://public@sentry.example/42', 'preview');
  await vi.dynamicImportSettled();
});

beforeEach(() => {
  delivered.length = 0;
  writeWorkshopErrorReportingPreference(true);
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await getClient()?.close(1_000);
  getCurrentScope().setClient(undefined);
});

describe('Tavern failure reporting', () => {
  it('uses the same identity and classification in Console, exported details and consented Sentry', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const actionId = 'action_08e060bf570974a0a73559d4b1c946af2b44';
    const error = new WorkshopTavernBridgeActionError('host-incompatible', false, {
      stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'worldbook-binding-missing',
    }, actionId);
    const failureId = reportWorkshopTavernClientFailure(error, 'tavern_capture_snapshot');
    expect(reportWorkshopTavernClientFailure(error, 'tavern_capture_snapshot')).toBe(failureId);
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError.mock.calls[0]?.[0]).toContain(failureId);
    const [event] = outgoingEvents();
    expect(event?.contexts?.workshop).toMatchObject({ failureId, actionId,
      error: { code: 'host-incompatible', phase: 'ownership-scan', field: 'worldbook-bindings', reason: 'worldbook-binding-missing' },
    });
    expect(event?.exception?.values?.[0]?.value).toBe(error.message);
    expect(event?.tags).toMatchObject({ 'workshop.failure_id': failureId, 'workshop.action_id': actionId });
    const exported = formatWorkshopFailureDetails({ ...describeWorkshopTavernClientFailure(error), failureId, operation: 'tavern_capture_snapshot' });
    for (const value of [failureId, actionId, 'ownership-scan', 'worldbook-bindings', 'worldbook-binding-missing']) {
      expect(exported).toContain(value);
    }
    expect(event?.fingerprint).not.toContain(actionId);
  });

  it('separates failures by reason and target while keeping repeated actions grouped', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const diagnostics = [
      { field: 'worldbook-bindings' as const, reason: 'worldbook-binding-missing' as const },
      { field: 'worldbook-bindings' as const, reason: 'character-bindings-unsynchronized' as const },
      { field: 'worldbook-bindings' as const, reason: 'host-http-error' as const },
      { field: 'worldbook-names' as const, reason: 'host-http-error' as const },
      { field: 'worldbook-bindings' as const, reason: 'host-http-error' as const, providerStatus: 403 },
      { field: 'worldbook-bindings' as const, reason: 'host-http-error' as const, providerStatus: 500 },
    ];
    for (const diagnostic of diagnostics) {
      const error = new WorkshopTavernBridgeActionError('host-incompatible', false, { stage: 'ownership-scan', ...diagnostic });
      reportWorkshopTavernClientFailure(error, 'tavern_capture_snapshot');
    }
    await getClient()!.flush(1_000);
    const fingerprints = outgoingEvents().map(event => event.fingerprint);
    expect(fingerprints).toHaveLength(diagnostics.length);
    expect(new Set(fingerprints.map(value => JSON.stringify(value))).size).toBe(6);
  });

  it('keeps timeout context safe while retaining its original cause only with consent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new WorkshopTavernBridgeTransportError('prepare', 'timeout', new Error('private token'), {
      stage: 'artifact-download', durationMs: 240_000, budgetMs: 240_000,
    });
    reportWorkshopTavernClientFailure(error, 'tavern_prepare_apply');
    await getClient()!.flush(1_000);
    const [event] = outgoingEvents();
    expect(event?.contexts?.workshop).toMatchObject({
      error: { phase: 'artifact-download', reason: 'timeout', durationMs: 240_000 },
    });
    expect(JSON.stringify(event?.contexts)).not.toContain('private token');
    expect(event?.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'Error', value: 'private token' }),
    ]));
    writeWorkshopErrorReportingPreference(false);
    reportWorkshopTavernClientFailure(new WorkshopTavernBridgeTransportError('prepare', 'timeout'), 'tavern_prepare_apply');
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
  });
});
