import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import { scriptReviewReportFixtureIds } from '@daoyuan/script-review/testing/report-fixtures';

import {
  createMemoryScriptReviewReportStore,
  deleteScriptReviewPackage,
  failedScriptReviewReport,
  seedFailedScriptReviewAttempt,
} from './__fixtures__/test-fixtures';
import {
  listOverdueScriptReviewReportCleanupPackages,
  lockScriptReviewReportCleanupPackage,
} from './drizzle-report-cleanup-administration';
import { writeScriptReviewReport } from './report-storage';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac36101',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac36102',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac36103',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac36104',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac36105',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac36106',
  claimToken: '019b1022-8a8e-7a86-96e8-3d458ac36108',
  // The report fixture's attempt and submission, so its stored report belongs to them.
  submission: scriptReviewReportFixtureIds.submissionId,
  attempt: scriptReviewReportFixtureIds.attemptId,
});

/** Deleted packages seeded straight into the ledger, in package ID order. */
const seeded = Object.freeze({
  failing: '019b1022-8a8e-7a86-96e8-3d458ac36201',
  fresh: '019b1022-8a8e-7a86-96e8-3d458ac36202',
  backingOff: '019b1022-8a8e-7a86-96e8-3d458ac36203',
  settled: '019b1022-8a8e-7a86-96e8-3d458ac36204',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac36301',
});

let testDatabase: WorkshopPGliteTestDatabase;

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

/** Records a failed attempt's report, then deletes the unpublished package as authoring does. */
async function deletePackageWithRecordedReport(): Promise<void> {
  const { store } = createMemoryScriptReviewReportStore();
  const report = await writeScriptReviewReport(store, {
    packageRecordId: ids.packageRecord,
    report: failedScriptReviewReport(),
  });
  await seedFailedScriptReviewAttempt(testDatabase, { ids, attemptId: ids.attempt, report });
  await deleteScriptReviewPackage(testDatabase, ids.packageRecord);
}

type SeededRow = Readonly<{
  attemptId: string;
  packageRecordId: string;
  state: 'pending' | 'deleted' | 'blocked';
  failureCount: number;
  failureCode: string | null;
  nextAttemptAt: string | null;
  updatedAt: string;
}>;

/**
 * Writes settled history and backoff states the guard only reaches through
 * executions, at exact times. Replica writes skip the guard, not the checks.
 */
async function seedLedgerRows(rows: readonly SeededRow[]): Promise<void> {
  const { database } = testDatabase;
  await withReplicaFixtureWrites(database, async () => {
    for (const row of rows) {
      const settledAt = row.state === 'pending' ? null : row.updatedAt;
      await database.query(`
        insert into workshop_script_review_report_cleanups (
          attempt_id, submission_id, package_record_id,
          report_pathname, report_sha256, report_byte_length, report_etag,
          state, failure_count, failure_code, next_attempt_at, settled_at, created_at, updated_at
        ) values ($1, $2, $3, $4, $5, 128, '"report-etag"', $6, $7, $8, $9, $10, '2030-01-01T00:00:00Z', $11)
      `, [
        row.attemptId,
        seeded.submission,
        row.packageRecordId,
        `packages/${row.packageRecordId}/submissions/${seeded.submission}/script-review/${row.attemptId}/report.json`,
        'b'.repeat(64),
        row.state,
        row.failureCount,
        row.failureCode,
        row.nextAttemptAt,
        settledAt,
        row.updatedAt,
      ]);
    }
  });
}

function attemptId(index: number): string {
  return `019b1022-8a8e-7a86-96e8-3d458ac364${index.toString(16).padStart(2, '0')}`;
}

async function seedPackages(): Promise<void> {
  await seedLedgerRows([
    // Two failing reports; the newest failure is the second one even though the first is older.
    {
      attemptId: attemptId(1), packageRecordId: seeded.failing, state: 'pending',
      failureCount: 2, failureCode: 'REPORT_DELETE_FAILED',
      nextAttemptAt: '2030-01-01T01:00:00.123456Z', updatedAt: '2030-01-01T00:50:00Z',
    },
    {
      attemptId: attemptId(2), packageRecordId: seeded.failing, state: 'pending',
      failureCount: 1, failureCode: 'REPORT_DELETE_UNCONFIRMED',
      nextAttemptAt: '2030-01-01T03:00:00Z', updatedAt: '2030-01-01T00:55:00Z',
    },
    {
      attemptId: attemptId(3), packageRecordId: seeded.failing, state: 'deleted',
      failureCount: 4, failureCode: null, nextAttemptAt: null, updatedAt: '2030-01-01T00:58:00Z',
    },
    // Due at the same millisecond and never attempted.
    {
      attemptId: attemptId(4), packageRecordId: seeded.fresh, state: 'pending',
      failureCount: 0, failureCode: null,
      nextAttemptAt: '2030-01-01T01:00:00.123Z', updatedAt: '2030-01-01T00:00:00Z',
    },
    // Ordinary backoff that is not yet overdue.
    {
      attemptId: attemptId(5), packageRecordId: seeded.backingOff, state: 'pending',
      failureCount: 1, failureCode: 'REPORT_DELETE_FAILED',
      nextAttemptAt: '2030-01-01T05:00:00Z', updatedAt: '2030-01-01T00:40:00Z',
    },
    // Settled for good; nothing remains to recover.
    {
      attemptId: attemptId(6), packageRecordId: seeded.settled, state: 'blocked',
      failureCount: 1, failureCode: 'REPORT_IDENTITY_CONFLICT',
      nextAttemptAt: null, updatedAt: '2030-01-01T00:30:00Z',
    },
  ]);
}

function list(query: Partial<Parameters<typeof listOverdueScriptReviewReportCleanupPackages>[1]> = {}) {
  return inTransaction((transaction) => listOverdueScriptReviewReportCleanupPackages(transaction, {
    cutoff: new Date('2030-01-01T04:00:00Z'),
    cursor: null,
    limit: 10,
    packageRecordId: null,
    ...query,
  }));
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Script Review report cleanup administration reads', () => {
  it('lists a deleted package once its copied report is due by the cutoff', async () => {
    await deletePackageWithRecordedReport();
    const { rows } = await testDatabase.database.query<{ next_attempt_at: Date }>(
      'select next_attempt_at from workshop_script_review_report_cleanups',
    );
    const dueAt = rows[0]!.next_attempt_at;

    await expect(list({ cutoff: new Date(dueAt.getTime() - 1) })).resolves.toEqual([]);
    await expect(list({ cutoff: new Date(dueAt.getTime() + 1) })).resolves.toEqual([{
      packageRecordId: ids.packageRecord,
      plannedAt: new Date(dueAt.getTime()),
      pendingReportCount: 1,
      failureCount: 0,
      latestFailureAt: null,
      failureCode: null,
    }]);
    await expect(inTransaction((transaction) => (
      lockScriptReviewReportCleanupPackage(transaction, ids.packageRecord)
    ))).resolves.toEqual({ pendingReportCount: 1 });
  });

  it('summarizes only overdue pending rows per package, oldest plan first', async () => {
    await seedPackages();

    await expect(list()).resolves.toEqual([
      {
        packageRecordId: seeded.failing,
        plannedAt: new Date('2030-01-01T01:00:00.123Z'),
        pendingReportCount: 2,
        failureCount: 2,
        latestFailureAt: new Date('2030-01-01T00:55:00Z'),
        failureCode: 'REPORT_DELETE_UNCONFIRMED',
      },
      {
        packageRecordId: seeded.fresh,
        plannedAt: new Date('2030-01-01T01:00:00.123Z'),
        pendingReportCount: 1,
        failureCount: 0,
        latestFailureAt: null,
        failureCode: null,
      },
    ]);
    await expect(list({ cutoff: new Date('2030-01-01T05:00:00Z') })).resolves.toEqual([
      expect.objectContaining({ packageRecordId: seeded.failing }),
      expect.objectContaining({ packageRecordId: seeded.fresh }),
      expect.objectContaining({ packageRecordId: seeded.backingOff, failureCount: 1 }),
    ]);
  });

  it('pages at millisecond plan time and reads one package on request', async () => {
    await seedPackages();

    const [first] = await list({ limit: 1 });
    expect(first).toMatchObject({ packageRecordId: seeded.failing });
    await expect(list({
      cursor: { plannedAt: first!.plannedAt, packageRecordId: first!.packageRecordId },
    })).resolves.toEqual([expect.objectContaining({ packageRecordId: seeded.fresh })]);
    await expect(list({ packageRecordId: seeded.fresh }))
      .resolves.toEqual([expect.objectContaining({ packageRecordId: seeded.fresh })]);
    await expect(list({ packageRecordId: seeded.backingOff })).resolves.toEqual([]);
    await expect(list({ packageRecordId: seeded.settled })).resolves.toEqual([]);
  });

  it('locks a package for recovery and tells settled history from an unknown package', async () => {
    await seedPackages();

    await expect(inTransaction((transaction) => (
      lockScriptReviewReportCleanupPackage(transaction, seeded.failing)
    ))).resolves.toEqual({ pendingReportCount: 2 });
    await expect(inTransaction((transaction) => (
      lockScriptReviewReportCleanupPackage(transaction, seeded.settled)
    ))).resolves.toEqual({ pendingReportCount: 0 });
    await expect(inTransaction((transaction) => (
      lockScriptReviewReportCleanupPackage(transaction, ids.packageRecord)
    ))).resolves.toBeNull();
  });
});
