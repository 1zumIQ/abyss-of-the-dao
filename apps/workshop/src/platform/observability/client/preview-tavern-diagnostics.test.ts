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

import { loadWorkshopBrowserObservability } from '@/platform/observability/client/loader';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { ClientModuleLoadError } from '@daoyuan/monitoring/client-module';
import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  workshopTavernHostMessageCodec,
  type WorkshopTavernHostMessage,
} from '@daoyuan/domain/tavern';
import {
  formatWorkshopLocalPreviewFailureDetails,
  reportWorkshopTavernActionFailure,
  reportWorkshopTavernClientFailure,
  WorkshopTavernClientRuntimeError,
} from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
  WorkshopTavernSessionTerminatedError,
} from '@daoyuan/previewer/workshop/client/errors';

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

/** Reports a failed action as its notice does; returns the consented event and the copied report. */
async function reportAction(...failure: Parameters<typeof reportWorkshopTavernActionFailure>) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const copied = formatWorkshopLocalPreviewFailureDetails([reportWorkshopTavernActionFailure(...failure)]);
  await getClient()!.flush(1_000);
  return { event: outgoingEvents().at(-1), copied };
}

describe('Tavern failure reporting', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });

  it('copies the concrete controller rejection with its package and entry', () => {
    const details = formatWorkshopLocalPreviewFailureDetails([reportWorkshopTavernActionFailure(
      new WorkshopTavernBridgeActionError('verification-failed', false, {
        stage: 'target-materialization',
        field: 'regexes',
        reason: 'preserved-regex-unavailable',
        packageId: 'dlc:publisher.package',
        entryId: 'entry_018f0000-0000-7000-8000-000000000001',
      }, 'action_0123456789'),
      'prepare',
    )]);
    expect(details).toContain('Code: verification-failed');
    expect(details).toContain('Reason: preserved-regex-unavailable');
    expect(details).toContain('Package: dlc:publisher.package');
    expect(details).toContain('Entry: entry_018f0000-0000-7000-8000-000000000001');
  });

  it('copies the cause chain by names and codes without its messages', () => {
    const copied = formatWorkshopLocalPreviewFailureDetails([reportWorkshopTavernActionFailure(
      new WorkshopTavernBridgeTransportError('prepare', 'timeout', new RangeError('private token')),
      'prepare',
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
    const details = reportWorkshopTavernActionFailure(error, 'capture');
    const { failureId } = details;
    expect(reportWorkshopTavernActionFailure(error, 'capture').failureId).toBe(failureId);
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
    // A read has no write whose outcome a record could state.
    expect(event?.tags).not.toHaveProperty('daoyuan.outcome');
    const exported = formatWorkshopLocalPreviewFailureDetails([details]);
    expect(exported).not.toContain('Outcome:');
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
    const { event, copied } = await reportAction(error, 'apply');
    expect(event?.tags).toMatchObject({ 'workshop.outcome': outcome, 'daoyuan.outcome': outcome });
    expect(copied).toContain(`Outcome: ${outcome}`);
  });

  it('delivers the host evidence and outcome the notice and copied report state', async () => {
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
    const { event, copied } = await reportAction(error, 'apply');
    // A known partial change is a partial outcome, not an unknown one.
    expect(event?.tags).toMatchObject({ 'workshop.outcome': 'partial' });
    expect(event?.contexts?.WorkshopTavernBridgeActionError).toMatchObject({ evidence });
    expect(copied).toContain('Outcome: partial\nAction ID');
    expect(copied).toContain('Tavern change: partially-written');
    expect(copied).toContain('Tavern write completion: partial-confirmed');
  });

  describe('a binding refusal after an earlier write is unconfirmed (#1287)', () => {
    const actionId = 'action_08e060bf570974a0a73559d4b1c946af2b47';
    const diagnostic = {
      stage: 'apply-write' as const, field: 'worldbook-bindings' as const, reason: 'conflict-target-changed' as const,
    };
    const evidence = {
      persistence: {
        status: 'recorded' as const,
        completion: 'partial-unknown' as const,
        confirmedWriteCount: 1,
        writes: [
          { target: 'character-regexes' as const, outcome: 'confirmed' as const, elapsedMs: 6935 },
          { target: 'managed-worldbook' as const, outcome: 'unknown' as const, elapsedMs: 11826 },
          { target: 'character-binding' as const, outcome: 'conflict-not-applied' as const, elapsedMs: 7114 },
        ],
        omittedWriteCount: 0,
      },
      verification: { status: 'not-reached' as const },
      hostRead: {
        status: 'settled-with-error' as const,
        operation: 'checkSettingsWrites',
        elapsedMs: 1,
        deadlineMs: 30_000,
        requests: null,
        omittedRequestCount: 0,
      },
    };

    it('names the producing guard, host read, writes and release in the primary event and the copied report', async () => {
      const error = new WorkshopTavernBridgeActionError('partial-apply', true, diagnostic, actionId, {
        ...evidence,
        conflict: { status: 'recorded', origin: 'settings-save-indeterminate', checkpoint: 'settings-admission' },
      }, { hostRelease: 'scripts-2026.12.20' });
      const { event, copied } = await reportAction(error, 'apply');
      expect(event?.tags).toMatchObject({
        'workshop.action_id': actionId,
        'workshop.field': 'worldbook-bindings',
        'workshop.reason': 'conflict-target-changed',
        'workshop.outcome': 'unknown',
        'workshop.origin': 'settings-save-indeterminate',
        'workshop.checkpoint': 'settings-admission',
        'workshop.host_operation': 'checkSettingsWrites',
        'workshop.host_release': 'scripts-2026.12.20',
      });
      expect(event?.contexts?.workshop).toMatchObject({
        actionId,
        error: {
          durationMs: 1,
          budgetMs: 30_000,
          writes: evidence.persistence.writes,
        },
      });
      // Grouping stays on the public reason and target, as before the origin was known.
      expect(event?.fingerprint).toEqual(['workshop', 'session', 'tavern_apply_prepared',
        'conflict-target-changed', 'apply-write', 'worldbook-bindings']);
      for (const line of [
        `Action ID: ${actionId}`,
        'Origin: settings-save-indeterminate',
        'Checkpoint: settings-admission',
        'Host operation: checkSettingsWrites',
        'Duration (ms): 1',
        'Timeout budget (ms): 30000',
        'Host release: scripts-2026.12.20',
        'Tavern conflict: settings-save-indeterminate at settings-admission',
        'Tavern writes confirmed: character-regexes',
        'Tavern writes not-submitted: none',
        'Tavern writes conflict-not-applied: character-binding',
        'Tavern writes unknown: managed-worldbook',
      ]) {
        expect(copied).toContain(line);
      }
    });

    it('reports the origin of an older host\'s refusal as unavailable', async () => {
      // A host release that is not a label stays out of the record and its tags.
      const error = new WorkshopTavernBridgeActionError('partial-apply', true, diagnostic, actionId, evidence, {
        hostRelease: 'Private Character build',
      });
      const { event, copied } = await reportAction(error, 'apply');
      expect(event?.tags).toMatchObject({ 'workshop.origin': 'unavailable', 'workshop.host_operation': 'checkSettingsWrites' });
      expect(event?.tags).not.toHaveProperty('workshop.checkpoint');
      expect(event?.tags).not.toHaveProperty('workshop.host_release');
      expect(JSON.stringify([event?.tags, event?.contexts?.workshop])).not.toContain('Private');
      expect(copied).toContain('Origin: unavailable');
      expect(copied).not.toContain('Checkpoint:');
      expect(copied).not.toContain('Tavern conflict:');
      expect(copied).not.toContain('Host release:');
    });
  });

  describe('two failed applies the host saved differently (#1401, #1402)', () => {
    const actionId = 'action_08e060bf570974a0a73559d4b1c946af2b48';
    /** The page's error for a terminal that crossed the bridge as bytes. */
    function received(failure: Pick<Extract<WorkshopTavernHostMessage, { type: 'failure' }>, 'diagnostic' | 'evidence'>) {
      const encoded = workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId: 'channel_0123456789',
        sessionNonce: 'session_0123456789',
        type: 'failure',
        actionId,
        code: 'partial-apply',
        partial: true,
        ...failure,
      });
      const message = workshopTavernHostMessageCodec.decode(JSON.parse(JSON.stringify(encoded))).data;
      if (message.type !== 'failure') throw new TypeError('Expected a failure');
      return new WorkshopTavernBridgeActionError(
        message.code, message.partial, message.diagnostic, message.actionId, message.evidence, { hostRelease: '20261222000000-a1b2c3d' },
      );
    }

    it('separates a failed editor check from timed reads and from the write outcome', async () => {
      const { event, copied } = await reportAction(received({
        diagnostic: { stage: 'apply-write', field: 'character-scripts', reason: 'character-response-invalid' },
        evidence: {
          hostCheck: { status: 'recorded', operation: 'refreshCharacterEditor', checkpoint: 'card-json' },
          changes: { status: 'recorded', kind: 'apply', added: 0, removed: 1, updated: 1 },
          persistence: {
            status: 'recorded', completion: 'unknown', confirmedWriteCount: 0, omittedWriteCount: 0,
            writes: [{ target: 'character-scripts', outcome: 'unknown', elapsedMs: 600 }],
          },
        },
      }), 'apply');
      expect(event?.tags).toMatchObject({
        'daoyuan.outcome': 'unknown', 'workshop.host_operation': 'refreshCharacterEditor', 'workshop.checkpoint': 'card-json',
      });
      expect(copied).toContain('Tavern requested changes: apply, added 0, removed 1, updated 1');
      expect(copied).toContain('Tavern host check: refreshCharacterEditor card-json');
      expect(copied).not.toContain('Tavern host read');
    });

    it('attributes a write deadline to the write even when its timer ran late', async () => {
      const { event, copied } = await reportAction(received({
        diagnostic: { stage: 'apply-write', field: 'worldbook', reason: 'host-operation-timeout' },
        evidence: {
          hostCheck: { status: 'recorded', checkpoint: 'write-timeout', elapsedMs: 78_468, deadlineMs: 60_000 },
          persistence: {
            status: 'recorded', completion: 'unknown', confirmedWriteCount: 0, omittedWriteCount: 0,
            writes: [{ target: 'managed-worldbook', outcome: 'unknown', elapsedMs: 78_468 }],
          },
        },
      }), 'apply');
      expect(event?.tags).toMatchObject({ 'workshop.checkpoint': 'write-timeout', 'daoyuan.outcome': 'unknown' });
      expect(event?.contexts?.workshop).toMatchObject({ error: { durationMs: 78_468, budgetMs: 60_000 } });
      expect(copied).toContain('Tavern host check: write-timeout');
      expect(copied).not.toContain('Tavern host read');
    });

    it('copies the first safe location of an unconfirmed Worldbook write', async () => {
      const firstDifference = {
        path: '$.entries[81].content', observed: 'string' as const, target: 'string' as const,
        firstDifferenceIndex: 123, observedUid: 55, targetUid: 55,
      };
      const { event, copied } = await reportAction(received({
        diagnostic: { stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-mismatch' },
        evidence: {
          persistence: {
            status: 'recorded', completion: 'unknown', confirmedWriteCount: 0, omittedWriteCount: 0,
            writes: [{ target: 'managed-worldbook', outcome: 'unknown', elapsedMs: 2_400 }],
          },
          verification: { status: 'mismatch', slot: 'managed-worldbook' },
          readback: { status: 'recorded', firstDifference },
        },
      }), 'apply');
      expect(event?.tags?.['daoyuan.outcome']).toBe('unknown');
      expect(event?.contexts?.WorkshopTavernBridgeActionError).toMatchObject({ evidence: { readback: { firstDifference } } });
      expect(copied).toContain('Tavern first difference: $.entries[81].content, observed string, target string, firstDifferenceIndex 123');
    });

    it('states an unknown script write whose confirmation could not be read', async () => {
      const { event, copied } = await reportAction(received({
        diagnostic: { stage: 'apply-write', field: 'character-scripts', reason: 'host-request-failed' },
        evidence: {
          ledger: { status: 'no-installation' },
          persistence: {
            status: 'recorded',
            completion: 'partial-unknown',
            confirmedWriteCount: 1,
            writes: [
              { target: 'character-regexes', outcome: 'confirmed', elapsedMs: 900 },
              { target: 'character-scripts', outcome: 'unknown', elapsedMs: 4_000 },
            ],
            omittedWriteCount: 0,
          },
          verification: { status: 'not-reached' },
          hostRead: {
            status: 'settled-with-error', operation: 'readPersistedCharacter',
            elapsedMs: 3_900, deadlineMs: 30_000, omittedRequestCount: 0,
            requests: [{ endpoint: 'character', phase: 'failed', elapsedMs: 3_900, receivedBytes: 120, lastChunkMs: 800 }],
          },
        },
      }), 'apply');
      expect(event?.tags).toMatchObject({
        'daoyuan.action_id': actionId,
        'daoyuan.stage': 'apply-write',
        'daoyuan.reason': 'host-request-failed',
        'daoyuan.outcome': 'unknown',
        'daoyuan.host_release': '20261222000000-a1b2c3d',
        'workshop.host_operation': 'readPersistedCharacter',
      });
      for (const line of [
        'Stage: apply-write',
        'Reason: host-request-failed',
        'Outcome: unknown',
        'Host release: 20261222000000-a1b2c3d',
        'Tavern change: possibly-partial',
        'Tavern Ledger: no-installation',
        'Tavern writes confirmed: character-regexes',
        'Tavern writes unknown: character-scripts',
        'Tavern final verification: not-reached',
        'Tavern host read: readPersistedCharacter settled-with-error',
        'Tavern host request 1: character failed after 3900 ms, receivedBytes 120, lastChunkMs 800',
      ]) expect(copied).toContain(line);
      expect(copied).not.toContain('Tavern final snapshot blocked by');
    });

    it('keeps two confirmed writes, an unknown one and the ambiguous ownership the final readback found (#1402)', async () => {
      const { event, copied } = await reportAction(received({
        diagnostic: { stage: 'apply-final-verification', field: 'snapshot-blocked', reason: 'readback-mismatch' },
        evidence: {
          persistence: {
            status: 'recorded',
            completion: 'partial-unknown',
            confirmedWriteCount: 2,
            writes: [
              { target: 'character-regexes', outcome: 'confirmed', elapsedMs: 2_274 },
              { target: 'managed-worldbook', outcome: 'unknown', elapsedMs: 1_985 },
              { target: 'character-binding', outcome: 'confirmed', elapsedMs: 7_222 },
            ],
            omittedWriteCount: 0,
          },
          verification: { status: 'mismatch', slot: 'blocked' },
          readback: { status: 'recorded', blocked: { reasons: ['ownership-ambiguous'], omittedReasonCount: 0 } },
        },
      }), 'apply');
      expect(event?.tags).toMatchObject({
        'daoyuan.stage': 'apply-final-verification',
        'daoyuan.reason': 'readback-mismatch',
        'daoyuan.outcome': 'unknown',
      });
      expect(event?.contexts?.WorkshopTavernBridgeActionError).toMatchObject({
        evidence: { readback: { blocked: { reasons: ['ownership-ambiguous'] } } },
      });
      for (const line of [
        'Stage: apply-final-verification',
        'Outcome: unknown',
        'Tavern change: possibly-partial',
        'Tavern writes confirmed: character-regexes, character-binding',
        'Tavern writes unknown: managed-worldbook',
        'Tavern final verification: mismatch, slot blocked',
        'Tavern final snapshot blocked by: ownership-ambiguous',
      ]) expect(copied).toContain(line);
    });

    it('never calls a repair committed when its final inspection does not show the plan', async () => {
      const { event, copied } = await reportAction(received({
        diagnostic: { stage: 'apply-final-verification', reason: 'repair-postcondition' },
        evidence: {
          persistence: {
            status: 'recorded', completion: 'confirmed', confirmedWriteCount: 1, omittedWriteCount: 0,
            writes: [{ target: 'managed-worldbook', outcome: 'confirmed', elapsedMs: 900 }],
          },
          verification: { status: 'mismatch', slot: 'installations' },
        },
      }), 'apply-maintenance');
      expect(event?.tags?.['daoyuan.outcome']).toBe('partial');
      expect(copied).toContain('Outcome: partial');
      expect(copied).toContain('Tavern change: partially-written');
    });

    it('states why the first of two failed final reads failed', async () => {
      const { copied } = await reportAction(received({
        diagnostic: { stage: 'apply-final-verification', field: 'snapshot', reason: 'host-http-error', providerStatus: 503 },
        evidence: {
          verification: { status: 'unreadable', slot: null },
          readback: {
            status: 'recorded',
            firstRead: { stage: 'apply-final-verification', field: 'worldbook-entry', reason: 'host-operation-timeout' },
          },
        },
      }), 'apply');
      expect(copied).toContain('Reason: host-http-error');
      expect(copied).toContain('Tavern first final read: host-operation-timeout, worldbook-entry');
    });
  });

  it.each([
    ['a refused preparation', new WorkshopTavernBridgeActionError('verification-failed', false, {
      stage: 'action-input', field: 'plan', reason: 'snapshot-unavailable',
    }, 'action_page_1', {}, { hostRelease: 'release-1' })],
    ['a page deadline', new WorkshopTavernBridgeTransportError('prepare', 'timeout', undefined, {
      stage: 'controller-prepare', durationMs: 240_000, budgetMs: 240_000,
    }, { actionId: 'action_page_1', hostRelease: 'release-1' })],
  ])('pairs %s with the Tavern runtime by action ID and release', async (_label, error) => {
    const { event, copied } = await reportAction(error, 'prepare');
    expect(event?.tags).toMatchObject({
      'daoyuan.action_id': 'action_page_1', 'daoyuan.host_release': 'release-1', 'daoyuan.outcome': 'not_submitted',
    });
    expect(copied).toContain('Action ID: action_page_1');
    expect(copied).toContain('Host release: release-1');
  });

  it('measures preparation through dispatch without claiming the host received the request', async () => {
    const { event, copied } = await reportAction(new WorkshopTavernBridgeTransportError('prepare', 'timeout', undefined, {
      stage: 'bridge-response', durationMs: 61_500, budgetMs: 60_000, dispatchMs: 340,
    }), 'prepare');
    expect(event?.tags?.['daoyuan.outcome']).toBe('not_submitted');
    expect(event?.contexts?.workshop).toMatchObject({
      error: { durationMs: 61_500, budgetMs: 60_000, counters: { dispatchMs: 340 } },
    });
    expect(copied).toContain('Tavern bridge dispatch: 340 ms through postMessage');
  });

  it('names no action or host for a page that never connected', async () => {
    const { event, copied } = await reportAction(new WorkshopTavernBridgeTransportError('capture', 'unavailable'), 'capture');
    expect(event?.tags).not.toHaveProperty('daoyuan.action_id');
    expect(event?.tags).not.toHaveProperty('daoyuan.host_release');
    expect(copied).toContain('Reason: unavailable');
    expect(copied).not.toMatch(/Action ID|Host release/u);
  });

  it('groups a bridge that did not load by that page part, whichever action needed it', async () => {
    for (const action of ['capture', 'prepare'] as const) {
      const { event, copied } = await reportAction(new WorkshopTavernBridgeTransportError(
        action, 'module-load-failed',
        new ClientModuleLoadError({ component: 'tavern_bridge', reason: 'module-load-failed', cause: new TypeError('chunk') }),
      ), action);
      expect(event?.fingerprint).toEqual(['workshop', 'component', 'tavern_bridge', 'module-load-failed']);
      expect(copied).toContain('Component: tavern_bridge');
    }
  });

  it('shows no diagnostic ID for an interrupted action it does not report', async () => {
    const { event, copied } = await reportAction(new WorkshopTavernSessionTerminatedError({
      interruptedOperation: 'apply', actionId: 'action_page_2', hostRelease: 'release-1',
    }), 'apply');
    expect(event).toBeUndefined();
    expect(copied).not.toContain('Diagnostic ID');
    for (const line of ['Stage: interrupted-apply', 'Outcome: unknown', 'Action ID: action_page_2', 'Host release: release-1']) {
      expect(copied).toContain(line);
    }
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
