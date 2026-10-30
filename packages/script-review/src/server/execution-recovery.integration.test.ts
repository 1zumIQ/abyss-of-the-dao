import { afterEach, beforeEach, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import { scriptReviewReportFixtureIds } from '@daoyuan/script-review/testing/report-fixtures';

import { seedScriptReviewSubmission } from './__fixtures__/test-fixtures';
import { createDrizzleScriptReviewAttemptPersistence } from './drizzle-persistence';
import { createScriptReviewExecutionRecovery } from './execution-recovery';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac38001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac38002',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac38003',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac38004',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac38005',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac38006',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac38007',
  claimToken: '019b1022-8a8e-7a86-96e8-3d458ac38009',
});
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac38008';
const workflowRunId = `script-review-${attemptId}`;

let testDatabase: WorkshopPGliteTestDatabase;
const persistence = createDrizzleScriptReviewAttemptPersistence();

function inTransaction<Result>(operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

function recovery() {
  return createScriptReviewExecutionRecovery({ runTransaction: inTransaction });
}

async function admit(): Promise<void> {
  await seedScriptReviewSubmission(testDatabase, {
    ids,
    snapshotHash: scriptReviewReportFixtureIds.snapshotHash,
    publisherProfileIds: [ids.profile],
  });
  await inTransaction((transaction) => persistence.admitInitialAttempt(transaction, {
    attemptId,
    submissionId: ids.submission,
    expectedSnapshotHash: scriptReviewReportFixtureIds.snapshotHash,
    reviewConfigurationId: 'script-review-v1',
    agentBypassThreshold: 1,
  }));
}

async function acknowledge(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(
      'update workshop_script_review_attempts set workflow_run_id = $1 where attempt_id = $2',
      [workflowRunId, attemptId],
    );
  });
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

it('lists only attempts with an acknowledged run and no outcome', async () => {
  await admit();
  await expect(recovery().listUnsettledRuns()).resolves.toEqual([]);

  await acknowledge();

  await expect(recovery().listUnsettledRuns()).resolves.toEqual([
    { attemptId, workflowRunId, status: 'pending' },
  ]);
});

it('fails an abandoned pending attempt retryably, then leaves it alone', async () => {
  await admit();
  await acknowledge();
  const [run] = await recovery().listUnsettledRuns();

  await expect(recovery().settleAbandonedRun(run!)).resolves.toBe(true);

  const settled = await inTransaction((transaction) => persistence.readAttempt(transaction, attemptId));
  expect(settled).toMatchObject({
    ok: true,
    value: {
      status: 'failed',
      failure: { code: 'SCRIPT_REVIEW_EXECUTION_ABANDONED', stage: 'dispatch', retryable: true },
    },
  });
  await expect(recovery().listUnsettledRuns()).resolves.toEqual([]);
});

it('fails an abandoned running attempt at settlement', async () => {
  await admit();
  await inTransaction((transaction) => persistence.startAttempt(transaction, { attemptId, workflowRunId }));
  const [run] = await recovery().listUnsettledRuns();
  expect(run?.status).toBe('running');

  await expect(recovery().settleAbandonedRun(run!)).resolves.toBe(true);

  const settled = await inTransaction((transaction) => persistence.readAttempt(transaction, attemptId));
  expect(settled).toMatchObject({ ok: true, value: { status: 'failed', failure: { stage: 'report' } } });
});

it('does not overwrite an attempt its run settled first', async () => {
  await admit();
  await inTransaction((transaction) => persistence.startAttempt(transaction, { attemptId, workflowRunId }));
  const [run] = await recovery().listUnsettledRuns();
  await inTransaction((transaction) => persistence.settleAttempt(transaction, {
    attemptId,
    workflowRunId,
    status: 'failed',
    failure: {
      code: 'SCRIPT_REVIEW_SANDBOX_UNAVAILABLE',
      stage: 'original_scan',
      retryable: true,
      safeMessage: 'The Sandbox was unavailable',
    },
    report: null,
  }));

  await expect(recovery().settleAbandonedRun(run!)).resolves.toBe(false);

  const settled = await inTransaction((transaction) => persistence.readAttempt(transaction, attemptId));
  expect(settled).toMatchObject({ ok: true, value: { failure: { code: 'SCRIPT_REVIEW_SANDBOX_UNAVAILABLE' } } });
});
