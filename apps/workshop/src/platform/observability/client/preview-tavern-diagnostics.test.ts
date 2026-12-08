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
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';
import { workshopTavernHostMessageCodec } from '@daoyuan/domain/tavern';
import {
  describeWorkshopTavernClientFailure,
  formatWorkshopLocalPreviewFailureDetails,
  reportWorkshopTavernClientFailure,
  workshopTavernStateOutcome,
  WorkshopTavernClientRuntimeError,
} from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import { WorkshopTavernBridgeActionError, WorkshopTavernBridgeTransportError } from '@daoyuan/previewer/workshop/client/errors';

function outgoingEvents(): ErrorEvent[] {
  return delivered.flatMap(([, items]) => items
    .filter(([header]) => header.type === 'event')
    .map(([, event]) => event as ErrorEvent));
}

beforeAll(async () => {
  window.localStorage.clear();
  writeErrorReportingPreference(true);
  loadWorkshopBrowserObservability('true', 'https://public@sentry.example/42', 'preview');
  await vi.dynamicImportSettled();
});

beforeEach(() => {
  delivered.length = 0;
  writeErrorReportingPreference(true);
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await getClient()?.close(1_000);
  getCurrentScope().setClient(undefined);
});

describe('Tavern failure reporting', () => {
  it('copies the concrete controller rejection with its package and entry', () => {
    const details = formatWorkshopFailureDetails(describeWorkshopTavernClientFailure(
      new WorkshopTavernBridgeActionError('verification-failed', false, {
        stage: 'target-materialization',
        field: 'regexes',
        reason: 'preserved-regex-unavailable',
        packageId: 'dlc:publisher.package',
        entryId: 'entry_018f0000-0000-7000-8000-000000000001',
      }, 'action_0123456789'),
    ));
    expect(details).toContain('Code: verification-failed');
    expect(details).toContain('Reason: preserved-regex-unavailable');
    expect(details).toContain('Package: dlc:publisher.package');
    expect(details).toContain('Entry: entry_018f0000-0000-7000-8000-000000000001');
  });

  it('copies the cause chain by names and codes without its messages', () => {
    const copied = formatWorkshopLocalPreviewFailureDetails([describeWorkshopTavernClientFailure(
      new WorkshopTavernBridgeTransportError('prepare', 'timeout', new RangeError('private token')),
    )]);
    expect(copied).toContain('Error: WorkshopTavernBridgeTransportError [WORKSHOP_TAVERN_BRIDGE_TRANSPORT_FAILED]');
    expect(copied).toContain('Cause 1: RangeError');
    expect(copied).not.toContain('private token');
  });

  it('delivers a protocol decode cause to Sentry without uploading the rejected message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const decoded = workshopTavernHostMessageCodec.safeDecode({
      schemaVersion: 999, data: { body: 'PRIVATE_REJECTED_MESSAGE_BODY' },
    });
    if (decoded.success) throw new Error('Expected rejected protocol fixture');
    const error = new WorkshopTavernClientRuntimeError('port-message-invalid', { cause: decoded.error });
    reportWorkshopTavernClientFailure(error, 'port_message_decoding');
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
    expect(outgoingEvents()[0]?.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'ZodError' }),
      expect.objectContaining({ type: 'WorkshopTavernClientRuntimeError' }),
    ]));
    expect(JSON.stringify(outgoingEvents())).not.toContain('PRIVATE_REJECTED_MESSAGE_BODY');
  });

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

  it.each([
    [new WorkshopTavernBridgeActionError('apply-outcome-unknown', true, undefined, 'action_08e060bf570974a0a73559d4b1c946af2b45'), 'unknown'],
    [new WorkshopTavernBridgeActionError('write-failed', false, { stage: 'apply-preflight' }), 'not_submitted'],
    [new WorkshopTavernBridgeActionError('partial-apply', true, { stage: 'apply-write', field: 'regexes' }), 'unknown'],
    // A current host's only Worldbook save was acknowledged, then the final comparison differed.
    [new WorkshopTavernBridgeActionError('partial-apply', true, {
      stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-mismatch',
    }, undefined, {
      persistence: {
        status: 'recorded',
        completion: 'unknown',
        confirmedWriteCount: 0,
        writes: [{ target: 'managed-worldbook', outcome: 'unknown', elapsedMs: 3 }],
        omittedWriteCount: 0,
      },
      verification: { status: 'mismatch', slot: 'managed-worldbook' },
    }), 'unknown'],
  ] as const)('tags the event with the outcome the copied report states (%#)', async (error, outcome) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    reportWorkshopTavernClientFailure(error, 'tavern_apply_prepared');
    await getClient()!.flush(1_000);
    expect(outgoingEvents()[0]?.tags).toMatchObject({ 'workshop.outcome': outcome });
  });

  it('delivers the host evidence and outcome the notice and copied report state', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const evidence = {
      persistence: {
        status: 'recorded' as const,
        completion: 'partial-confirmed' as const,
        confirmedWriteCount: 1,
        writes: [
          { target: 'character-regexes' as const, outcome: 'confirmed' as const, elapsedMs: 3 },
          { target: 'managed-worldbook' as const, outcome: 'conflict-not-applied' as const, elapsedMs: 2 },
        ],
        omittedWriteCount: 0,
      },
      verification: { status: 'not-reached' as const },
    };
    const error = new WorkshopTavernBridgeActionError('partial-apply', true, {
      stage: 'apply-write', field: 'worldbook',
    }, 'action_08e060bf570974a0a73559d4b1c946af2b46', evidence);
    reportWorkshopTavernClientFailure(error, 'tavern_apply_prepared');
    await getClient()!.flush(1_000);
    const [event] = outgoingEvents();
    // A known partial change is a partial outcome, not an unknown one.
    expect(event?.tags).toMatchObject({ 'workshop.outcome': 'partial' });
    expect(event?.contexts?.WorkshopTavernBridgeActionError).toMatchObject({ evidence });
    const copied = formatWorkshopLocalPreviewFailureDetails([{
      ...describeWorkshopTavernClientFailure(error),
      outcome: workshopTavernStateOutcome(error),
      hostEvidence: error.evidence,
    }]);
    expect(copied).toContain('Outcome: partially-written');
    expect(copied).toContain('Tavern write completion: partial-confirmed');
  });

  it('copies the schema paths of omitted apply-plan evidence without its values', () => {
    expect(formatWorkshopLocalPreviewFailureDetails([{
      code: 'WORKSHOP_TAVERN_APPLY_PLAN_INSTALLED_INVENTORY_MISMATCH',
      evidenceOmission: {
        reason: 'schema-invalid',
        kind: 'entry-inventory',
        issueCount: 1,
        paths: ['unexpectedEntryIds'],
      },
    }])).toContain('Evidence: entry-inventory omitted (schema-invalid, 1 issue at unexpectedEntryIds)');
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
    writeErrorReportingPreference(false);
    reportWorkshopTavernClientFailure(new WorkshopTavernBridgeTransportError('prepare', 'timeout'), 'tavern_prepare_apply');
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
  });
});
