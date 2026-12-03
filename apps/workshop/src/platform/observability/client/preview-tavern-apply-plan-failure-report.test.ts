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
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { WorkshopTavernApplyPlanError } from '@daoyuan/previewer/workshop/client/errors';
import { formatWorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import type { WorkshopTavernApplyPlanFailureEvidenceV1 } from '@daoyuan/previewer/domain/tavern-apply-rejection';
import {
  projectWorkshopWorkerException,
  restoreWorkshopWorkerException,
} from '@daoyuan/previewer/worker/protocol';

import { workshopPreviewUiFailureDetails } from '@daoyuan/previewer/workshop/session/failure-details';
import { classifyWorkshopPreviewFailure } from '@daoyuan/previewer/workshop/session/failure-policy';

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

function outgoingEvents(): ErrorEvent[] {
  return delivered.flatMap(([, items]) => items
    .filter(([header]) => header.type === 'event')
    .map(([, event]) => event as ErrorEvent));
}

// The Worker's exception arrives as bounded text rebuilt in this realm: its
// name, message, stack and cause survive, its own subject field does not.
// worker-failure-report.test.ts drives the same reply through the session.
function workerRejection(): WorkshopTavernApplyPlanError {
  const exception = Object.assign(new Error('Workshop Tavern apply plan is invalid', {
    cause: new TypeError('Workshop Tavern preserved Regex ID does not match the Installation Ledger'),
  }), { subject });
  return new WorkshopTavernApplyPlanError('plan-invalid', 'preserved-regex-id-mismatch', {
    cause: restoreWorkshopWorkerException(projectWorkshopWorkerException(exception)), subject, evidence,
  });
}

/** Mirrors the Preview owner: one disposition feeds the remote event and the notice. */
async function reportAndCopy(error: WorkshopTavernApplyPlanError) {
  const disposition = classifyWorkshopPreviewFailure(error);
  const failureId = reportWorkshopClientFailure(error, {
    subsystem: 'session',
    operation: 'local_preview_prepare_tavern_apply',
    retryable: disposition.ui?.error.retryable,
    errorProjection: disposition.report!.projection,
  }, { capture: disposition.report!.error });
  await getClient()!.flush(1_000);
  return {
    failureId,
    copied: formatWorkshopLocalPreviewFailureDetails([workshopPreviewUiFailureDetails(
      { ...disposition.ui!.error, failureId },
      'prepare_tavern_apply',
    )]),
  };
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

describe('Tavern apply-plan rejection through the serialized browser Sentry transport', () => {
  it('delivers and copies the same reason, subject and compared Regex IDs', async () => {
    const { failureId, copied } = await reportAndCopy(workerRejection());

    expect(outgoingEvents()).toHaveLength(1);
    const [event] = outgoingEvents();
    expect(event?.tags).toMatchObject({
      'workshop.failure_id': failureId,
      'workshop.code': 'WORKSHOP_TAVERN_APPLY_PLAN_PRESERVED_REGEX_ID_MISMATCH',
    });
    expect(event?.contexts?.workshop).toMatchObject({
      error: { reason: 'preserved-regex-id-mismatch' },
    });
    expect(event?.contexts?.WorkshopTavernApplyPlanError).toMatchObject({
      workerReason: 'preserved-regex-id-mismatch',
      subject,
      evidence: {
        ledger: { status: 'recorded', regexId: LEDGER_ID },
        signedRegexId: OBSERVED_ID,
        ledgerAssignment: 'reassigned-at-installation',
        candidates: [{ scope: 'character', position: 3, regexId: OBSERVED_ID }],
        capture: { snapshotId: 'snapshot_evidence_fixture' },
      },
    });

    for (const line of [
      `Diagnostic ID: ${failureId}`,
      'Error code：WORKSHOP_TAVERN_APPLY_PLAN_PRESERVED_REGEX_ID_MISMATCH',
      'Reason：preserved-regex-id-mismatch',
      `Package：${subject.packageId}`,
      `Entry：${subject.entryId}`,
      `Ledger record: recorded, version 1.0.0, Regex ID ${LEDGER_ID}`,
      `Signed Regex ID: ${OBSERVED_ID} (Ledger assignment: reassigned-at-installation)`,
      `Observed candidate 1: character #3, Regex ID ${OBSERVED_ID}, claimed by ${subject.packageId}/${subject.entryId}`,
      'Ledger ID observed: nowhere in the captured scopes',
    ]) expect(copied).toContain(line);
  });

  it('delivers and copies the same omission when the evidence failed its schema', async () => {
    const evidenceOmission = {
      reason: 'schema-invalid' as const,
      kind: 'entry-inventory' as const,
      issueCount: 1,
      paths: ['unexpectedEntryIds'],
    };
    const { copied } = await reportAndCopy(new WorkshopTavernApplyPlanError(
      'plan-invalid',
      'installed-inventory-mismatch',
      { subject: { packageId: subject.packageId, entryId: null }, evidenceOmission },
    ));

    const [event] = outgoingEvents();
    expect(event?.contexts?.WorkshopTavernApplyPlanError).toMatchObject({ evidence: null, evidenceOmission });
    expect(copied).toContain('Evidence: entry-inventory omitted (schema-invalid, 1 issue at unexpectedEntryIds)');
  });

  it('keeps the same local diagnostics when remote reporting is off', async () => {
    writeErrorReportingPreference(false);
    const { failureId, copied } = await reportAndCopy(workerRejection());

    expect(outgoingEvents()).toHaveLength(0);
    expect(failureId).toEqual(expect.any(String));
    expect(copied).toContain(`Diagnostic ID: ${failureId}`);
    expect(copied).toContain('Reason：preserved-regex-id-mismatch');
    expect(copied).toContain(`Ledger record: recorded, version 1.0.0, Regex ID ${LEDGER_ID}`);
  });
});
