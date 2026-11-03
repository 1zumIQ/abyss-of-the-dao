import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { readWorkshopCleanupOutboxPage } from '@daoyuan/database/workshop/cleanup-outbox';
import { scriptReviewReportCleanupMessageCodec } from '@daoyuan/database/workshop/cleanup-outbox/messages';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import { scriptReviewReportFixtureIds } from '@daoyuan/script-review/testing/report-fixtures';

import {
  createMemoryScriptReviewReportStore,
  deleteScriptReviewPackage,
  failedScriptReviewReport,
  seedFailedScriptReviewAttempt,
} from './__fixtures__/test-fixtures';
import { createDrizzleScriptReviewAttemptPersistence } from './drizzle-persistence';
import { createDrizzleScriptReviewReportCleanupPersistence } from './drizzle-report-cleanup-persistence';
import type { ScriptReviewReportDescriptor } from './persistence';
import { createScriptReviewReportCleanup } from './report-cleanup';
import { writeScriptReviewReport } from './report-storage';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac36001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac36002',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac36003',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac36004',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac36005',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac36006',
  claimToken: '019b1022-8a8e-7a86-96e8-3d458ac36008',
  // The report fixture's attempt and submission, so its stored report belongs to them.
  submission: scriptReviewReportFixtureIds.submissionId,
  initialAttempt: scriptReviewReportFixtureIds.attemptId,
  retryAttempt: scriptReviewReportFixtureIds.laterAttemptId,
});
const { snapshotHash } = scriptReviewReportFixtureIds;

const attempts = createDrizzleScriptReviewAttemptPersistence();
const ledger = createDrizzleScriptReviewReportCleanupPersistence();
let testDatabase: WorkshopPGliteTestDatabase;

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

/** Settles the initial attempt failed with its partial report, then admits an unsettled retry. */
async function seedAttempts(report: ScriptReviewReportDescriptor | null): Promise<void> {
  await seedFailedScriptReviewAttempt(testDatabase, { ids, attemptId: ids.initialAttempt, report });
  await inTransaction((transaction) => attempts.admitRetryAttempt(transaction, {
    attemptId: ids.retryAttempt,
    submissionId: ids.submission,
    expectedSnapshotHash: snapshotHash,
    reviewConfigurationId: 'script-review-v1',
    agentBypassThreshold: 1,
    afterAttemptId: ids.initialAttempt,
    initiatedByProfileId: ids.profile,
    bypassedToolStages: [],
  }));
}

function deletePackage(requestedAt?: Date): Promise<readonly string[]> {
  return deleteScriptReviewPackage(testDatabase, ids.packageRecord, requestedAt);
}

type LedgerRow = Readonly<{
  attempt_id: string;
  state: string;
  failure_count: number;
  failure_code: string | null;
  next_attempt_at: Date | null;
  settled_at: Date | null;
}>;

async function ledgerRows(): Promise<readonly LedgerRow[]> {
  const { rows } = await testDatabase.database.query<LedgerRow>(`
    select attempt_id, state, failure_count, failure_code, next_attempt_at, settled_at
    from workshop_script_review_report_cleanups order by attempt_id
  `);
  return rows;
}

async function rejection(statement: string, parameters: unknown[] = []): Promise<string> {
  return testDatabase.database.query(statement, parameters).then(
    () => { throw new Error('Expected the database to reject the statement'); },
    (error: unknown) => String(error),
  );
}

async function writeReport() {
  const memory = createMemoryScriptReviewReportStore();
  const report = await writeScriptReviewReport(memory.store, {
    packageRecordId: ids.packageRecord,
    report: failedScriptReviewReport(),
  });
  return { ...memory, report };
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Script Review report cleanup ledger', () => {
  it('copies only recorded reports before the cascade and schedules one wake-up', async () => {
    const { report } = await writeReport();
    await seedAttempts(report);
    const requestedAt = new Date('2026-10-30T00:00:00Z');

    const outboxIds = await deletePackage(requestedAt);

    expect(outboxIds).toHaveLength(1);
    const outbox = await inTransaction((transaction) => (
      readWorkshopCleanupOutboxPage(transaction, 'script_review_report_cleanup', 10)
    ));
    expect(outbox).toEqual([expect.objectContaining({
      outboxId: outboxIds[0],
      aggregateId: ids.packageRecord,
      availableAt: requestedAt,
    })]);
    expect(scriptReviewReportCleanupMessageCodec.decode(outbox[0]!.payload).data)
      .toEqual({ outboxId: outboxIds[0], packageRecordId: ids.packageRecord });
    // The unsettled retry has no report; the cascade removed both attempts but not the ledger.
    expect(await ledgerRows()).toEqual([expect.objectContaining({
      attempt_id: ids.initialAttempt,
      state: 'pending',
      failure_count: 0,
      next_attempt_at: expect.any(Date),
    })]);
    const { rows } = await testDatabase.database.query<{ count: number }>(
      'select count(*)::integer as count from workshop_script_review_attempts',
    );
    expect(rows[0]!.count).toBe(0);
  });

  it('schedules nothing for a package whose attempts recorded no report', async () => {
    await seedAttempts(null);

    await expect(deletePackage()).resolves.toEqual([]);
    expect(await ledgerRows()).toEqual([]);
    await expect(inTransaction((transaction) => (
      readWorkshopCleanupOutboxPage(transaction, 'script_review_report_cleanup', 10)
    ))).resolves.toEqual([]);
  });

  it('admits only recorded descriptors and keeps settled rows as immutable history', async () => {
    const { report } = await writeReport();
    await seedAttempts(report);
    const insert = `
      insert into workshop_script_review_report_cleanups (
        attempt_id, submission_id, package_record_id,
        report_pathname, report_sha256, report_byte_length, report_etag, next_attempt_at
      ) values ($1, $2, $3, $4, $5, $6, $7, now())
    `;
    const parameters = [
      ids.initialAttempt, ids.submission, ids.packageRecord,
      report.pathname, report.sha256, report.byteLength, report.etag,
    ];
    await expect(rejection(insert, [...parameters.slice(0, 6), '"another-object"']))
      .resolves.toContain('must copy a recorded report');

    await testDatabase.database.query(insert, parameters);
    await expect(rejection(`
      update workshop_script_review_report_cleanups set report_etag = '"another-object"'
    `)).resolves.toContain('immutable');
    await expect(rejection(`
      update workshop_script_review_report_cleanups set failure_count = 2, failure_code = 'REPORT_DELETE_FAILED'
    `)).resolves.toContain('Invalid Workshop script review report cleanup state transition');
    await expect(rejection('delete from workshop_script_review_report_cleanups'))
      .resolves.toContain('retained history');

    await expect(inTransaction((transaction) => ledger.recordDeleted(transaction, ids.initialAttempt)))
      .resolves.toBe(true);
    expect(await ledgerRows()).toEqual([expect.objectContaining({
      state: 'deleted',
      next_attempt_at: null,
      settled_at: expect.any(Date),
    })]);
    await expect(inTransaction((transaction) => ledger.recordDeleted(transaction, ids.initialAttempt)))
      .resolves.toBe(false);
    await expect(rejection(`
      update workshop_script_review_report_cleanups set state = 'pending', next_attempt_at = now(), settled_at = null
    `)).resolves.toContain('immutable');
  });

  it('backs a failed delete off with compare-and-set writes and observes it when overdue', async () => {
    const { report } = await writeReport();
    await seedAttempts(report);
    await deletePackage();
    const now = new Date(Date.now() + 1_000);
    const retryAt = new Date(now.getTime() + 60_000);

    const due = await inTransaction((transaction) => ledger.readDueReports(transaction, {
      packageRecordId: ids.packageRecord,
      now,
      limit: 4,
    }));
    expect(due).toEqual({
      items: [expect.objectContaining({ attemptId: ids.initialAttempt, report, failureCount: 0 })],
      hasMoreDue: false,
      nextAttemptAt: null,
    });

    const failure = {
      attemptId: ids.initialAttempt,
      expectedFailureCount: 0,
      failureCode: 'REPORT_DELETE_FAILED',
      nextAttemptAt: retryAt,
    };
    await expect(inTransaction((transaction) => ledger.recordFailure(transaction, failure))).resolves.toBe(true);
    // A duplicate delivery that saw the same row cannot count the failure twice.
    await expect(inTransaction((transaction) => ledger.recordFailure(transaction, failure))).resolves.toBe(false);
    await expect(inTransaction((transaction) => ledger.readDueReports(transaction, {
      packageRecordId: ids.packageRecord,
      now,
      limit: 4,
    }))).resolves.toEqual({ items: [], hasMoreDue: false, nextAttemptAt: retryAt });

    await expect(inTransaction((transaction) => ledger.recordBlocked(transaction, {
      attemptId: ids.initialAttempt,
      expectedFailureCount: 1,
      failureCode: 'REPORT_IDENTITY_CONFLICT',
    }))).resolves.toBe(true);
    expect(await ledgerRows()).toEqual([expect.objectContaining({
      state: 'blocked',
      failure_count: 2,
      failure_code: 'REPORT_IDENTITY_CONFLICT',
      next_attempt_at: null,
    })]);
  });

  it('deletes the recorded object and settles its row', async () => {
    const { store, objects, report } = await writeReport();
    await seedAttempts(report);
    await deletePackage();
    const cleanup = createScriptReviewReportCleanup({
      persistence: ledger,
      store,
      runTransaction: inTransaction,
      onBlocked: () => { throw new Error('Unexpected blocked report'); },
      now: () => new Date(Date.now() + 1_000),
    });

    await expect(cleanup.runCleanup(ids.packageRecord)).resolves.toEqual({ status: 'completed' });
    expect(objects.has(report.pathname)).toBe(false);
    expect(await ledgerRows()).toEqual([expect.objectContaining({ state: 'deleted' })]);
    await expect(cleanup.runCleanup(ids.packageRecord)).resolves.toEqual({ status: 'completed' });
  });
});
