/** @vitest-environment jsdom */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient, getCurrentScope } from '@sentry/browser';
import type { Envelope, ErrorEvent } from '@sentry/core';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';

const delivered = vi.hoisted(() => [] as Envelope[]);
vi.mock('@sentry/browser', async () => {
  const sdk = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
  const { createTransport, parseEnvelope } = await vi.importActual<typeof import('@sentry/core')>('@sentry/core');
  return {
    ...sdk,
    makeFetchTransport: (options: Parameters<typeof sdk.makeFetchTransport>[0]) => createTransport(options, async (request) => {
      delivered.push(parseEnvelope(request.body));
      return { statusCode: 200 };
    }),
  };
});
vi.mock('@sentry/nextjs', async () => import('@sentry/browser'));

import { loadWorkshopBrowserObservability } from '@/platform/observability/client/loader';
import {
  WorkshopLocalPreviewDetailError,
  WorkshopTavernApplyPlanError,
} from '@daoyuan/previewer/workshop/client/errors';
import {
  WorkshopPreviewSession,
  type WorkshopPreviewWorkerLike,
} from '@daoyuan/previewer/workshop/client/session';
import { formatWorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import { previewViewStateSchema } from '@daoyuan/previewer/testing/workshop-preview-context';
import { LocalPreviewSolverRejectionError } from '@daoyuan/previewer/domain/resolver/kernel';
import type { WorkshopTavernApplyPlanFailureEvidenceV1 } from '@daoyuan/previewer/domain/tavern-apply-rejection';
import {
  createEmptyWorkshopPreviewWorkerProjection,
  encodeWorkshopPreviewWorkerResponse,
  projectWorkshopWorkerException,
  readWorkshopWorkerErrorEvent,
  type WorkshopPreviewIncompleteCheck,
  type WorkshopPreviewWorkerFailure,
} from '@daoyuan/previewer/worker/protocol';
import {
  decodeWorkshopLocalPreviewDetailRequest,
  encodeWorkshopLocalPreviewDetailResponse,
  type WorkshopLocalPreviewDetailRequest,
  type WorkshopLocalPreviewDetailResponse,
} from '@daoyuan/previewer/worker/detail-protocol';
import {
  decodeWorkshopTavernApplyWorkerRequest,
  encodeWorkshopTavernApplyWorkerResponse,
  type WorkshopTavernApplyWorkerRequest,
  type WorkshopTavernApplyWorkerResponse,
} from '@daoyuan/previewer/worker/tavern-apply-protocol';
import { respondToLocalPreviewDetailRequest } from '@daoyuan/previewer/worker/runtime-detail';
import {
  respondToTavernApplyRequest,
  workshopTavernApplyPlanErrorResponse,
} from '@daoyuan/previewer/worker/runtime-tavern-apply';
import { WorkshopTavernApplyPlanFailure } from '@daoyuan/previewer/worker/tavern-apply-plan';

import { reportWorkshopPreviewFailure, workshopPreviewUiFailureDetails } from '@daoyuan/previewer/workshop/session/failure-details';
import { recordWorkshopPreviewWorkerFailure } from '@daoyuan/previewer/worker/failure-reporter';

const LEDGER_ID = '01890d57-02d8-4cc1-98a1-123456789361';
const OBSERVED_ID = '01890d57-02d8-4cc1-98a1-123456789302';
const subject = { packageId: 'dlc:daoyuan.evidence_fixture', entryId: 'entry_regex' } as const;
const evidence: WorkshopTavernApplyPlanFailureEvidenceV1 = {
  kind: 'regex-identity',
  basis: 'ledger-recorded-regex-id',
  scope: 'character',
  release: { packageId: subject.packageId, version: '1.0.0', artifactSha256: '3'.repeat(64) },
  entryId: subject.entryId,
  capture: {
    snapshotId: 'snapshot_evidence_fixture',
    installation: { installationId: '01890d57-02d8-4cc1-98a1-123456789399', revision: 4 },
  },
  ledger: { status: 'recorded', version: '1.0.0', regexId: LEDGER_ID },
  signedRegexId: OBSERVED_ID,
  ledgerAssignment: 'reassigned-at-installation',
  candidates: [{
    scope: 'character', position: 3, regexId: OBSERVED_ID,
    claims: [{ packageId: subject.packageId, entryId: subject.entryId }], omittedClaimCount: 0,
  }],
  omittedCandidateCount: 0,
  signedContent: { status: 'matches', differingFields: [] },
  standInRejection: null,
  recordedIdObservations: [],
  omittedRecordedIdObservationCount: 0,
};

const emptyState = previewViewStateSchema.parse({
  analysis: { status: 'no-verdict', verdict: null, reason: 'pending-card-context' },
  readOnly: false,
  card: null,
  baseline: 0,
  undoDepth: 0,
  packageIntentDirection: null,
  projection: createEmptyWorkshopPreviewWorkerProjection(),
});

type WorkerAnswers = Readonly<{
  detail?: (request: WorkshopLocalPreviewDetailRequest) => WorkshopLocalPreviewDetailResponse;
  apply?: (request: WorkshopTavernApplyWorkerRequest) => WorkshopTavernApplyWorkerResponse;
  failure?: WorkshopPreviewWorkerFailure;
  incompleteCheck?: WorkshopPreviewIncompleteCheck;
}>;

/**
 * A dedicated Worker whose replies come from the Worker's own responders and
 * codecs. Every message crosses as a structured clone in both directions.
 */
function createWorker(answers: WorkerAnswers): WorkshopPreviewWorkerLike {
  const listeners = new Set<(event: MessageEvent<unknown>) => void>();
  const reply = (message: unknown): void => {
    const data = structuredClone(message);
    queueMicrotask(() => {
      for (const listener of listeners) listener(new MessageEvent('message', { data }));
    });
  };
  return {
    addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void) {
      if (type === 'message') listeners.add(listener);
    },
    removeEventListener(type: string, listener: (event: MessageEvent<unknown>) => void) {
      if (type === 'message') listeners.delete(listener);
    },
    postMessage(message: unknown, transfer: readonly Transferable[] = []) {
      const received = structuredClone(message, { transfer: [...transfer] });
      let apply: WorkshopTavernApplyWorkerRequest | null = null;
      try {
        apply = decodeWorkshopTavernApplyWorkerRequest(received);
      } catch {
        // Not a Tavern apply request.
      }
      if (apply !== null) {
        reply(encodeWorkshopTavernApplyWorkerResponse(answers.apply!(apply)));
        return;
      }
      let detail: WorkshopLocalPreviewDetailRequest | null = null;
      try {
        detail = decodeWorkshopLocalPreviewDetailRequest(received);
      } catch {
        // Not a selected-detail request.
      }
      if (detail !== null) {
        reply(encodeWorkshopLocalPreviewDetailResponse(answers.detail!(detail)));
        return;
      }
      // Bootstrap is scaffolding here. Under jsdom, cloned Registry bytes come
      // from another realm than the decoder's Uint8Array, so only the action
      // identity is read from the Preview request.
      const action = received as { sessionRevision: number; actionId: string };
      reply(encodeWorkshopPreviewWorkerResponse({
        sessionRevision: action.sessionRevision,
        actionId: action.actionId,
        ...(answers.failure === undefined
          ? { kind: 'state', state: emptyState, incompleteCheck: answers.incompleteCheck }
          : { kind: 'error', failure: answers.failure }),
      }));
    },
    terminate() {
      listeners.clear();
    },
  } as WorkshopPreviewWorkerLike;
}

function createSession(answers: WorkerAnswers): WorkshopPreviewSession {
  return new WorkshopPreviewSession({
    workerFactory: () => createWorker(answers),
    registryBytes: {
      loadForWorker: async () => ({
        descriptorBytes: new Uint8Array([1]),
        indexBytes: new Uint8Array([2]),
      }),
    },
    registryResources: { fetchReleaseDocuments: async () => [] },
    lifecycleTarget: null,
  });
}

function outgoingEvents(): ErrorEvent[] {
  return delivered.flatMap(([, items]) => items
    .filter(([header]) => header.type === 'event')
    .map(([, event]) => event as ErrorEvent));
}

/** The failure ID in the Worker's own Console record for `operation`. */
function workerRecordFailureId(operation: string): string {
  const calls = vi.mocked(console.error).mock.calls;
  const record = calls.find(([text]) => typeof text === 'string' && text.includes(`${operation} failed`));
  const failureId = /\(([0-9a-f-]{36})\)$/u.exec(String(record?.[0]))?.[1];
  if (failureId === undefined) throw new TypeError(`Expected a Worker record for ${operation}`);
  return failureId;
}

/** Reports as the Preview owner does, and copies what its notice offers. */
async function reportAndCopy(error: unknown, operation: string) {
  const failure = reportWorkshopPreviewFailure(error, operation)!;
  await getClient()!.flush(1_000);
  const details = workshopPreviewUiFailureDetails(failure.error);
  return { failureId: details.failureId, copied: formatWorkshopLocalPreviewFailureDetails([details]) };
}

// The loader installs the consented SDK once per page, as in the app.
beforeAll(async () => {
  writeErrorReportingPreference(true);
  loadWorkshopBrowserObservability('true', 'https://public@sentry.example/42', 'preview');
  await vi.dynamicImportSettled();
  expect(getClient()).toBeDefined();
});

beforeEach(() => {
  delivered.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  writeErrorReportingPreference(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await getClient()?.close(1_000);
  getCurrentScope().setClient(undefined);
});

describe('Local Preview Worker failures through the real Worker replies and Sentry transport', () => {
  it('reports the nested resolver crash location after the main Worker forwards it', async () => {
    const filename = 'https://daoyuan.example/workshop/assets/resolver-worker-abc.js';
    const { cause } = readWorkshopWorkerErrorEvent(new globalThis.ErrorEvent('error', {
      message: 'Uncaught TypeError: resolver failed',
      filename,
      lineno: 12,
      colno: 7,
    }));
    const session = createSession({
      failure: {
        category: 'resolver',
        code: 'RESOLVER_FAILED',
        stage: 'worker-runtime',
        exception: projectWorkshopWorkerException(new Error('Local preview solver infrastructure failed', { cause })),
      },
    });
    try {
      const error = await session.start().catch((reason: unknown) => reason);
      await reportAndCopy(error, 'start');
      expect(outgoingEvents()).toHaveLength(1);
      const crash = outgoingEvents()[0]?.exception?.values?.find(
        exception => exception.type === 'WorkshopWorkerUncaughtError',
      );
      expect(crash?.stacktrace?.frames).toEqual([
        expect.objectContaining({ filename, lineno: 12, colno: 7 }),
      ]);
    } finally {
      session.dispose();
    }
  });

  it('reports a check the solver refused under the Worker record ID while its state stands', async () => {
    const rejection = new LocalPreviewSolverRejectionError('unsupported-schema');
    const failureId = recordWorkshopPreviewWorkerFailure(rejection, { subsystem: 'session', operation: 'preview_resolver_input' });
    const session = createSession({
      incompleteCheck: { failureId, reason: rejection.reason, exception: projectWorkshopWorkerException(rejection) },
    });
    try {
      await session.start();
      await getClient()!.flush(1_000);
      expect(outgoingEvents()).toHaveLength(1);
      const [event] = outgoingEvents();
      expect(event?.tags).toMatchObject({
        'workshop.failure_id': failureId,
        'workshop.code': 'WORKSHOP_PREVIEW_CHECK_INCOMPLETE',
        'workshop.operation': 'preview_resolver_input',
      });
      expect(event?.exception?.values).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'WorkshopPreviewIncompleteCheckError' }),
        expect.objectContaining({ type: 'LocalPreviewSolverRejectionError', value: rejection.message }),
      ]));
    } finally {
      session.dispose();
    }
  });

  it('delivers the apply-plan rejection reason, subject and evidence from the Worker reply', async () => {
    const rejection = new WorkshopTavernApplyPlanFailure('preserved-regex-id-mismatch', {
      cause: new TypeError('Workshop Tavern preserved Regex ID does not match the Installation Ledger'),
      subject,
      evidence,
    });
    const session = createSession({
      apply: (request) => workshopTavernApplyPlanErrorResponse(request, rejection),
    });
    try {
      const error = await session.createTavernApplyPlan('snapshot_evidence_fixture').catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(WorkshopTavernApplyPlanError);
      const { failureId, copied } = await reportAndCopy(error, 'prepare_tavern_apply');

      expect(outgoingEvents()).toHaveLength(1);
      const [event] = outgoingEvents();
      expect(event?.tags).toMatchObject({
        'workshop.failure_id': failureId,
        'workshop.code': 'WORKSHOP_TAVERN_APPLY_PLAN_PRESERVED_REGEX_ID_MISMATCH',
        'workshop.outcome': 'not_submitted',
      });
      expect(event?.contexts?.WorkshopTavernApplyPlanError).toMatchObject({
        workerReason: 'preserved-regex-id-mismatch',
        subject,
        evidence: { ledger: { regexId: LEDGER_ID }, signedRegexId: OBSERVED_ID },
      });
      // The Worker's own exception keeps its class name and cause in the event.
      expect(event?.exception?.values).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'WorkshopTavernApplyPlanFailure', value: 'Workshop Tavern apply plan is invalid' }),
        expect.objectContaining({ type: 'TypeError', value: 'Workshop Tavern preserved Regex ID does not match the Installation Ledger' }),
      ]));
      for (const line of [
        `Diagnostic ID: ${failureId}`,
        'Reason: preserved-regex-id-mismatch',
        `Package: ${subject.packageId}`,
        `Entry: ${subject.entryId}`,
        `Ledger record: recorded, version 1.0.0, Regex ID ${LEDGER_ID}`,
      ]) expect(copied).toContain(line);
    } finally {
      session.dispose();
    }
  });

  it('reports an unexpected apply-planning failure under the Worker record ID', async () => {
    const unexpected = new TypeError('Plan projection read a missing entry', {
      cause: new RangeError('Entry index 4 is out of range'),
    });
    const session = createSession({
      apply: (request) => respondToTavernApplyRequest(request, {
        reportFailure: recordWorkshopPreviewWorkerFailure,
        readOnly: false,
        latestRevision: request.sessionRevision,
        registry: { descriptor: {}, index: { current: {} } },
        snapshot: { format: 'workshop-tavern-snapshot', tavern: { snapshotId: request.snapshotId } },
        currentDraft: () => { throw unexpected; },
      } as unknown as Parameters<typeof respondToTavernApplyRequest>[1]).response,
    });
    try {
      const error = await session.createTavernApplyPlan('snapshot_unexpected_fixture').catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(WorkshopTavernApplyPlanError);
      const workerFailureId = workerRecordFailureId('session.tavern_apply_plan');
      expect(error).toMatchObject({ workerReason: 'plan-contract-invalid', failureId: workerFailureId });

      const { failureId, copied } = await reportAndCopy(error, 'prepare_tavern_apply');
      expect(failureId).toBe(workerFailureId);
      const [event] = outgoingEvents();
      expect(event?.tags).toMatchObject({ 'workshop.failure_id': workerFailureId });
      expect(event?.exception?.values).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'TypeError', value: unexpected.message }),
        expect.objectContaining({ type: 'RangeError', value: 'Entry index 4 is out of range' }),
      ]));
      expect(copied).toContain(`Diagnostic ID: ${workerFailureId}`);
    } finally {
      session.dispose();
    }
  });

  it('reports a selected-detail Worker failure under the Worker record ID with its exception chain', async () => {
    const projectionFailure = new TypeError('Graph node owner is missing', {
      cause: new RangeError('Node index 4 is out of range'),
    });
    const session = createSession({
      detail: (request) => respondToLocalPreviewDetailRequest(request, {
        reportFailure: recordWorkshopPreviewWorkerFailure,
        latestRevision: request.sessionRevision,
        replacements: null,
        replacementOriginal: () => null,
        restoreChanges: () => null,
        interactionNode: () => { throw projectionFailure; },
        readPackageContent: () => undefined,
      }),
    });
    try {
      const error = await session.loadLocalPreviewNodeDetail({
        nodeKind: 'package',
        ownerId: 'dlc:daoyuan.detail_fixture',
      }).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(WorkshopLocalPreviewDetailError);
      await getClient()!.flush(1_000);

      const workerFailureId = workerRecordFailureId('session.preview_detail');
      expect(error).toMatchObject({ workerCode: 'INTERNAL', failureId: workerFailureId });
      expect(outgoingEvents()).toHaveLength(1);
      const [event] = outgoingEvents();
      expect(event?.tags).toMatchObject({
        'workshop.failure_id': workerFailureId,
        'workshop.operation': 'preview_detail',
      });
      expect(event?.exception?.values).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'WorkshopLocalPreviewDetailError' }),
        expect.objectContaining({ type: 'TypeError', value: projectionFailure.message }),
        expect.objectContaining({ type: 'RangeError', value: 'Node index 4 is out of range' }),
      ]));
    } finally {
      session.dispose();
    }
  });

  it('keeps the Worker record ID locally when remote reporting is off', async () => {
    writeErrorReportingPreference(false);
    const session = createSession({
      detail: (request) => respondToLocalPreviewDetailRequest(request, {
        reportFailure: recordWorkshopPreviewWorkerFailure,
        latestRevision: request.sessionRevision,
        replacements: null,
        replacementOriginal: () => null,
        restoreChanges: () => null,
        interactionNode: () => { throw new TypeError('Graph node owner is missing'); },
        readPackageContent: () => undefined,
      }),
    });
    try {
      const error = await session.loadLocalPreviewNodeDetail({
        nodeKind: 'package',
        ownerId: 'dlc:daoyuan.detail_fixture',
      }).catch((reason: unknown) => reason);
      await getClient()!.flush(1_000);
      expect(outgoingEvents()).toHaveLength(0);
      const workerFailureId = workerRecordFailureId('session.preview_detail');
      expect(error).toMatchObject({ failureId: workerFailureId });
      // The page's own Console record carries the same ID.
      expect(console.error).toHaveBeenCalledWith(
        `[DaoYuan Workshop] session.preview_detail failed (${workerFailureId})`,
        error,
      );
    } finally {
      session.dispose();
    }
  });
});
