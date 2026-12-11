import { beforeEach, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import { SCRIPT_REVIEW_EXECUTION_DEADLINE_MS } from '@daoyuan/script-review/domain/attempt';
import { scriptReviewReportFixtureIds } from '@daoyuan/script-review/testing/report-fixtures';

import { seedScriptReviewSubmission,
  createScriptReviewTestAttemptPersistence,
} from './__fixtures__/test-fixtures';
import { createScriptReviewExecutionRecovery } from './execution-recovery';
import { isScriptReviewAttemptPending } from './drizzle-persistence';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac38001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac38002',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac38003',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac38004',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac38005',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac38006',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac38007',
});
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac38008';
const workflowRunId = `script-review-${attemptId}`;

let testDatabase: WorkshopPGliteTestDatabase;
const persistence = createScriptReviewTestAttemptPersistence();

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

/** Moves the attempt's recorded times back past its deadline, as the database clock reads them. */
async function backdatePastDeadline(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      update workshop_script_review_attempts
      set created_at = created_at - $2::double precision * interval '1 millisecond',
        started_at = started_at - $2::double precision * interval '1 millisecond'
      where attempt_id = $1
    `, [attemptId, SCRIPT_REVIEW_EXECUTION_DEADLINE_MS + 1_000]);
  });
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
});

it('lists a pending attempt before its Workflow starts and stops allowing startup once it runs', async () => {
  const execution = recovery();
  const isPending = () => testDatabase.execute((database) => isScriptReviewAttemptPending(database, attemptId));
  await expect(isPending()).resolves.toBe(false);

  await admit();
  await expect(execution.listUnsettledRuns()).resolves.toEqual([
    { attemptId, status: 'pending', startedAt: null, createdAt: expect.any(Date) },
  ]);
  await expect(isPending()).resolves.toBe(true);

  await inTransaction((transaction) => persistence.startAttempt(transaction, { attemptId, workflowRunId }));
  await expect(execution.listUnsettledRuns()).resolves.toEqual([
    { attemptId, status: 'running', startedAt: expect.any(Date), createdAt: expect.any(Date) },
  ]);
  await expect(isPending()).resolves.toBe(false);
});

it('counts a running attempt\'s deadline from its start time', async () => {
  await admit();
  await inTransaction((transaction) => persistence.startAttempt(transaction, { attemptId, workflowRunId }));
  const [run] = await recovery().listUnsettledRuns();
  const started = await testDatabase.database.query<{ started_at: Date }>(
    'select started_at from workshop_script_review_attempts where attempt_id = $1',
    [attemptId],
  );
  expect(run?.startedAt?.getTime()).toBe(new Date(started.rows[0]!.started_at).getTime());
  const beforeDeadline = { ...run!, createdAt: new Date(0) };
  await expect(recovery().settleExpired(beforeDeadline)).resolves.toBe(false);
  await expect(recovery().listUnsettledRuns()).resolves.toHaveLength(1);

  // A stale listing past its deadline does not settle a row that is not.
  const pastDeadline = {
    ...run!,
    startedAt: new Date(run!.startedAt!.getTime() - SCRIPT_REVIEW_EXECUTION_DEADLINE_MS),
  };
  await expect(recovery().settleExpired(pastDeadline)).resolves.toBe(false);
  await backdatePastDeadline();
  const [expired] = await recovery().listUnsettledRuns();
  await expect(recovery().settleExpired(expired!)).resolves.toEqual({ settled: true });
  const settled = await inTransaction((transaction) => persistence.readAttempt(transaction, attemptId));
  expect(settled).toMatchObject({
    ok: true,
    value: { status: 'failed', failure: { code: 'SCRIPT_REVIEW_EXECUTION_ABANDONED', retryable: true } },
  });
});

it('counts a pending attempt\'s deadline from its admission', async () => {
  await admit();
  const [run] = await recovery().listUnsettledRuns();
  await expect(recovery().settleExpired(run!)).resolves.toBe(false);

  await backdatePastDeadline();
  const [expired] = await recovery().listUnsettledRuns();
  await expect(recovery().settleExpired(expired!)).resolves.toEqual({ settled: true });
  const settled = await inTransaction((transaction) => persistence.readAttempt(transaction, attemptId));
  expect(settled).toMatchObject({ ok: true, value: { status: 'failed', failure: { stage: 'dispatch' } } });
  // Once settled, a repeated listing settles nothing.
  await expect(recovery().settleExpired(expired!)).resolves.toEqual({ settled: false });
});

it('keeps running an expired pending attempt that started after it was listed', async () => {
  await admit();
  await backdatePastDeadline();
  const [listed] = await recovery().listUnsettledRuns();
  expect(listed).toMatchObject({ status: 'pending', startedAt: null });

  // The Workflow starts the attempt between the listing and the recovery write.
  await inTransaction((transaction) => persistence.startAttempt(transaction, { attemptId, workflowRunId }));
  await expect(recovery().settleExpired(listed!)).resolves.toBe(false);

  await expect(inTransaction((transaction) => persistence.readAttempt(transaction, attemptId)))
    .resolves.toMatchObject({ ok: true, value: { status: 'running', failure: null } });
});

it('reaches every unsettled attempt across batches when more than one batch is waiting', async () => {
  const fixtureId = (kind: number, index: number) => (
    `019b1022-8a8e-7a86-96e8-3d458ac${kind.toString(16)}${index.toString(16).padStart(4, '0')}`
  );
  const attemptIds = Array.from({ length: 33 }, (_, index) => fixtureId(9, index));
  for (const [index, id] of attemptIds.entries()) {
    const submission = fixtureId(7, index);
    await seedScriptReviewSubmission(testDatabase, {
      ids: {
        profile: ids.profile,
        packageRecord: fixtureId(2, index),
        workItem: fixtureId(3, index),
        draft: fixtureId(4, index),
        snapshot: fixtureId(5, index),
        validationRun: fixtureId(6, index),
        submission,
      },
      snapshotHash: scriptReviewReportFixtureIds.snapshotHash,
      publisherProfileIds: index === 0 ? [ids.profile] : [],
    });
    await inTransaction((transaction) => persistence.admitInitialAttempt(transaction, {
      attemptId: id,
      submissionId: submission,
      expectedSnapshotHash: scriptReviewReportFixtureIds.snapshotHash,
      reviewConfigurationId: 'script-review-v1',
      agentBypassThreshold: 1,
    }));
    await inTransaction((transaction) => persistence.startAttempt(transaction, {
      attemptId: id,
      workflowRunId: `script-review-${id}`,
    }));
  }

  await testDatabase.database.query('select setseed(0.5)');
  const execution = recovery();
  const seen = new Set<string>();
  for (let batch = 0; batch < 20 && seen.size < attemptIds.length; batch += 1) {
    const runs = await execution.listUnsettledRuns();
    expect(runs).toHaveLength(32);
    for (const run of runs) seen.add(run.attemptId);
  }

  expect(seen.size).toBe(attemptIds.length);
});

it('fails an abandoned pending attempt retryably, then leaves it alone', async () => {
  await admit();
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
