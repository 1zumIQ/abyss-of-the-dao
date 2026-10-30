import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import type { WorkshopWorkflowDispatchClaim } from '@daoyuan/workflow-dispatch/server';

import { seedScriptReviewSubmission } from './__fixtures__/test-fixtures';
import { createDrizzleScriptReviewAttemptPersistence } from './drizzle-persistence';
import { createDrizzleScriptReviewWorkflowDispatchPersistence } from './workflow-dispatch-persistence';
import type {
  AdmitScriptReviewAttemptRecord,
  AdmitScriptReviewRetryRecord,
  ScriptReviewReportDescriptor,
  SettleScriptReviewAttemptRecord,
} from './persistence';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac30001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac30002',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac30003',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac30004',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac30005',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac30006',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac30007',
  claimToken: '019b1022-8a8e-7a86-96e8-3d458ac3000a',
  admin: '019b1022-8a8e-7a86-96e8-3d458ac30008',
  otherAdmin: '019b1022-8a8e-7a86-96e8-3d458ac30009',
  initialAttempt: '019b1022-8a8e-7a86-96e8-3d458ac30101',
  otherAttempt: '019b1022-8a8e-7a86-96e8-3d458ac30102',
  retryAttempt: '019b1022-8a8e-7a86-96e8-3d458ac30103',
  secondRetryAttempt: '019b1022-8a8e-7a86-96e8-3d458ac30104',
  missingSubmission: '019b1022-8a8e-7a86-96e8-3d458ac30999',
});
const snapshotHash = 'b'.repeat(64);

const persistence = createDrizzleScriptReviewAttemptPersistence();
const dispatch = createDrizzleScriptReviewWorkflowDispatchPersistence();
let testDatabase: WorkshopPGliteTestDatabase;

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

function admission(
  overrides: Partial<AdmitScriptReviewAttemptRecord> = {},
): AdmitScriptReviewAttemptRecord {
  return {
    attemptId: ids.initialAttempt,
    submissionId: ids.submission,
    expectedSnapshotHash: snapshotHash,
    reviewConfigurationId: 'script-review-v1',
    agentBypassThreshold: 1,
    ...overrides,
  };
}

const admit = (overrides: Partial<AdmitScriptReviewAttemptRecord> = {}) =>
  inTransaction((transaction) => persistence.admitInitialAttempt(transaction, admission(overrides)));
// An administrator's plain retry of the failed initial attempt, unless overridden.
const retry = (overrides: Partial<AdmitScriptReviewRetryRecord>) =>
  inTransaction((transaction) => persistence.admitRetryAttempt(transaction, {
    ...admission(),
    afterAttemptId: ids.initialAttempt,
    initiatedByProfileId: ids.admin,
    bypassedToolStages: [],
    ...overrides,
  }));
const run = Object.freeze({ attemptId: ids.initialAttempt, workflowRunId: 'script-review-run' });
const start = (workflowRunId: string = run.workflowRunId) =>
  inTransaction((transaction) => persistence.startAttempt(transaction, { ...run, workflowRunId }));
const settle = (record: SettleScriptReviewAttemptRecord) =>
  inTransaction((transaction) => persistence.settleAttempt(transaction, record));

function reportFor(attemptId: string): ScriptReviewReportDescriptor {
  return {
    pathname: `packages/${ids.packageRecord}/submissions/${ids.submission}/script-review/${attemptId}/report.json`,
    sha256: 'c'.repeat(64),
    byteLength: 512,
    etag: '"report-etag"',
  };
}

const dispatchFailure = Object.freeze({
  code: 'SCRIPT_REVIEW_DISPATCH_EXHAUSTED',
  stage: 'dispatch',
  retryable: true,
  safeMessage: 'Analysis could not be started',
} as const);

async function completeInitial(): Promise<void> {
  await admit();
  await start();
  await settle({ ...run, status: 'completed', report: reportFor(ids.initialAttempt) });
}

async function failInitial(): Promise<void> {
  await admit();
  await start();
  await settle({ ...run, status: 'failed', failure: dispatchFailure, report: null });
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  // The administrators who start retries, and the submission the attempts bind to.
  await seedScriptReviewSubmission(testDatabase, { ids, snapshotHash, publisherProfileIds: [ids.admin, ids.otherAdmin] });
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Script Review attempt admission', () => {
  it('admits one pending initial attempt per submission', async () => {
    await expect(admit()).resolves.toMatchObject({
      ok: true,
      value: {
        changed: true,
        attempt: {
          attemptId: ids.initialAttempt,
          packageRecordId: ids.packageRecord,
          snapshotHash,
          reason: 'initial',
          status: 'pending',
          report: null,
          failure: null,
          startedAt: null,
          settledAt: null,
        },
      },
    });
    await expect(admit({ attemptId: ids.otherAttempt })).resolves.toMatchObject({
      ok: true,
      value: { changed: false, attempt: { attemptId: ids.initialAttempt } },
    });
    await expect(admit({ agentBypassThreshold: 0.5 }))
      .resolves.toMatchObject({ ok: false, code: 'state_conflict' });
  });

  it('binds admission to the submitted snapshot', async () => {
    await expect(admit({ expectedSnapshotHash: 'f'.repeat(64) }))
      .resolves.toMatchObject({ ok: false, code: 'snapshot_mismatch' });
    await expect(admit({ submissionId: ids.missingSubmission }))
      .resolves.toMatchObject({ ok: false, code: 'not_found' });
  });

  it('admits a retry only after every earlier attempt failed', async () => {
    await admit();
    await expect(retry({ attemptId: ids.retryAttempt }))
      .resolves.toMatchObject({ ok: false, code: 'state_conflict' });

    await start();
    await settle({ ...run, status: 'failed', failure: dispatchFailure, report: null });
    const reconfigured = { attemptId: ids.retryAttempt, reviewConfigurationId: 'script-review-v2' };
    await expect(retry(reconfigured)).resolves.toMatchObject({
      ok: true,
      value: {
        changed: true,
        attempt: { reason: 'retry', status: 'pending', reviewConfigurationId: 'script-review-v2' },
      },
    });
    await expect(retry(reconfigured)).resolves.toMatchObject({ ok: true, value: { changed: false } });
    await expect(retry({ attemptId: ids.secondRetryAttempt, afterAttemptId: ids.retryAttempt }))
      .resolves.toMatchObject({ ok: false, code: 'state_conflict' });

    const attempts = await inTransaction((transaction) =>
      persistence.listSubmissionAttempts(transaction, ids.submission));
    expect(attempts.ok && attempts.value.map(({ attemptId, status }) => [attemptId, status]))
      .toEqual([[ids.initialAttempt, 'failed'], [ids.retryAttempt, 'pending']]);
  });

  it('never reruns a completed analysis', async () => {
    await completeInitial();
    await expect(retry({ attemptId: ids.retryAttempt }))
      .resolves.toMatchObject({ ok: false, code: 'state_conflict' });
  });

  it('records who started a retry and the tool stages it bypasses', async () => {
    await expect(admit()).resolves.toMatchObject({
      ok: true,
      value: { attempt: { initiatedByProfileId: null, bypassedToolStages: [] } },
    });
    await start();
    await settle({ ...run, status: 'failed', failure: dispatchFailure, report: null });

    const bypass = { attemptId: ids.retryAttempt, bypassedToolStages: ['original_scan', 'derived_scan'] } as const;
    await expect(retry(bypass)).resolves.toMatchObject({
      ok: true,
      value: {
        changed: true,
        attempt: { reason: 'retry', initiatedByProfileId: ids.admin, bypassedToolStages: ['original_scan', 'derived_scan'] },
      },
    });
    await expect(inTransaction((transaction) => persistence.readAttempt(transaction, ids.retryAttempt)))
      .resolves.toMatchObject({
        ok: true,
        value: { initiatedByProfileId: ids.admin, bypassedToolStages: ['original_scan', 'derived_scan'] },
      });
  });

  it('replays a retry only with the same administrator and bypassed stages', async () => {
    await failInitial();
    await retry({ attemptId: ids.retryAttempt, bypassedToolStages: ['deobfuscation'] });

    await expect(retry({ attemptId: ids.retryAttempt, bypassedToolStages: ['deobfuscation'] }))
      .resolves.toMatchObject({ ok: true, value: { changed: false, attempt: { attemptId: ids.retryAttempt } } });
    await expect(retry({ attemptId: ids.retryAttempt, bypassedToolStages: [] }))
      .resolves.toMatchObject({ ok: false, code: 'state_conflict' });
    await expect(retry({
      attemptId: ids.retryAttempt,
      initiatedByProfileId: ids.otherAdmin,
      bypassedToolStages: ['deobfuscation'],
    })).resolves.toMatchObject({ ok: false, code: 'state_conflict' });
    // An initial attempt is never a retry replay.
    await expect(retry({ attemptId: ids.initialAttempt }))
      .resolves.toMatchObject({ ok: false, code: 'state_conflict' });
  });

  it('retries only the latest attempt the administrator saw fail', async () => {
    await failInitial();
    await retry({ attemptId: ids.retryAttempt });
    await inTransaction((transaction) => persistence.startAttempt(transaction, {
      attemptId: ids.retryAttempt,
      workflowRunId: 'retry-run',
    }));
    await inTransaction((transaction) => persistence.settleAttempt(transaction, {
      attemptId: ids.retryAttempt,
      workflowRunId: 'retry-run',
      status: 'failed',
      failure: dispatchFailure,
      report: null,
    }));

    // The initial failure is no longer the latest, so a page that showed it is stale.
    await expect(retry({ attemptId: ids.secondRetryAttempt }))
      .resolves.toMatchObject({ ok: false, code: 'state_conflict' });
    await expect(retry({ attemptId: ids.secondRetryAttempt, afterAttemptId: ids.retryAttempt }))
      .resolves.toMatchObject({ ok: true, value: { changed: true } });
  });

  it('reads a retry admitted before retries recorded their administrator', async () => {
    await failInitial();
    await testDatabase.database.query(`
      insert into workshop_script_review_attempts (
        attempt_id, submission_id, package_record_id, snapshot_hash, reason,
        review_configuration_id, agent_bypass_threshold
      ) values ($1, $2, $3, $4, 'retry', 'script-review-v1', 1)
    `, [ids.retryAttempt, ids.submission, ids.packageRecord, snapshotHash]);
    await expect(inTransaction((transaction) => persistence.readAttempt(transaction, ids.retryAttempt)))
      .resolves.toMatchObject({
        ok: true,
        value: { reason: 'retry', initiatedByProfileId: null, bypassedToolStages: [] },
      });
  });
});

describe('Script Review attempt settlement', () => {
  it('completes a running attempt with its report and replays exactly', async () => {
    await admit();
    const started = await start();
    expect(started).toMatchObject({ ok: true, value: { status: 'running' } });
    expect(started.ok && started.value.startedAt).not.toBeNull();
    await expect(start()).resolves.toMatchObject({ ok: true, value: { status: 'running' } });

    const report = reportFor(ids.initialAttempt);
    const completed = await settle({ ...run, status: 'completed', report });
    expect(completed).toMatchObject({ ok: true, value: { status: 'completed', report } });
    expect(completed.ok && completed.value.settledAt).not.toBeNull();

    await expect(settle({ ...run, status: 'completed', report }))
      .resolves.toMatchObject({ ok: true, value: { status: 'completed' } });
    await expect(settle({
      ...run,
      status: 'completed',
      report: { ...report, etag: '"other"' },
    })).resolves.toMatchObject({ ok: false, code: 'state_conflict' });
  });

  it('requires a running attempt before completion', async () => {
    await admit();
    // Acknowledged by dispatch, so the run owns the attempt, but not started.
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_script_review_attempts set workflow_run_id = $2 where attempt_id = $1
    `, [ids.initialAttempt, run.workflowRunId]));
    await expect(settle({
      ...run,
      status: 'completed',
      report: reportFor(ids.initialAttempt),
    })).resolves.toMatchObject({ ok: false, code: 'state_conflict' });
  });

  it('lets only the Workflow run that started an attempt replay or settle it', async () => {
    await admit();
    await expect(start('other-run')).resolves.toMatchObject({ ok: true, value: { status: 'running' } });
    await expect(start()).resolves.toMatchObject({ ok: false, code: 'state_conflict' });
    await expect(settle({ ...run, status: 'failed', failure: dispatchFailure, report: null }))
      .resolves.toMatchObject({ ok: false, code: 'state_conflict' });
    const report = reportFor(ids.initialAttempt);
    await expect(settle({ ...run, workflowRunId: 'other-run', status: 'completed', report }))
      .resolves.toMatchObject({ ok: true, value: { status: 'completed' } });
    await expect(start('other-run')).resolves.toMatchObject({ ok: false, code: 'state_conflict' });
  });

  it('records partial evidence with a failure', async () => {
    await admit();
    await start();
    await expect(settle({
      ...run,
      status: 'failed',
      failure: { ...dispatchFailure, code: 'SCRIPT_REVIEW_AGENT_TIMEOUT', stage: 'agent_review' },
      report: reportFor(ids.initialAttempt),
    })).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        failure: { code: 'SCRIPT_REVIEW_AGENT_TIMEOUT' },
        report: reportFor(ids.initialAttempt),
      },
    });
  });

  it('reports a tampered failure envelope as a data integrity failure', async () => {
    await admit();
    await start();
    await settle({ ...run, status: 'failed', failure: dispatchFailure, report: null });
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_script_review_attempts
      set failure_envelope = jsonb_set(failure_envelope, '{data,retryable}', 'false')
      where attempt_id = $1
    `, [ids.initialAttempt]));
    await expect(inTransaction((transaction) =>
      persistence.readAttempt(transaction, ids.initialAttempt)))
      .resolves.toMatchObject({ ok: false, code: 'data_integrity' });
  });
});

async function rejection(statement: string, parameters: unknown[]): Promise<string> {
  return testDatabase.database.query(statement, parameters).then(
    () => { throw new Error('Expected the database to reject the statement'); },
    (error: unknown) => String(error),
  );
}

describe('Script Review Workflow dispatch', () => {
  const transientFailure = Object.freeze({
    code: 'provider_temporarily_unavailable',
    classification: 'transient_provider',
    retryable: true,
  } as const);
  const claim = () => inTransaction((transaction) =>
    dispatch.claimScriptReview(transaction, ids.initialAttempt));
  const acknowledge = (claimed: WorkshopWorkflowDispatchClaim, workflowRunId = 'script-review-run') =>
    inTransaction((transaction) => dispatch.acknowledgeScriptReview(transaction, claimed, workflowRunId));
  const fail = (claimed: WorkshopWorkflowDispatchClaim) =>
    inTransaction((transaction) => dispatch.failScriptReview(transaction, claimed, transientFailure));
  const expireLease = () => withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
    update workshop_script_review_attempts
    set dispatch_lease_expires_at = statement_timestamp() - interval '1 second'
    where attempt_id = $1
  `, [ids.initialAttempt]));
  async function dispatchRow() {
    const { rows } = await testDatabase.database.query<{
      workflow_run_id: string | null;
      dispatch_attempt_count: number;
      dispatch_lease_token: string | null;
    }>(`
      select workflow_run_id, dispatch_attempt_count, dispatch_lease_token
      from workshop_script_review_attempts where attempt_id = $1
    `, [ids.initialAttempt]);
    return rows[0];
  }

  it('leases one dispatch at a time and reclaims an expired lease', async () => {
    await admit();
    const first = await claim();
    expect(first).toMatchObject({
      work: { kind: 'script_review', submissionId: ids.submission, attemptId: ids.initialAttempt },
      dispatchAttemptCount: 1,
      expectedWorkflowRunId: null,
      deadlineAt: null,
    });
    await expect(claim()).resolves.toBeNull();

    await expireLease();
    const second = await claim();
    expect(second).toMatchObject({ dispatchAttemptCount: 2 });
    await expect(acknowledge(first!)).resolves.toEqual({ status: 'lost' });
    await expect(fail(first!)).resolves.toBe(false);
  });

  it('registers the started run once and never redispatches it', async () => {
    await admit();
    const claimed = (await claim())!;
    await expect(acknowledge(claimed)).resolves.toEqual({ status: 'acknowledged' });
    await expect(dispatchRow()).resolves.toEqual({
      workflow_run_id: 'script-review-run',
      dispatch_attempt_count: 1,
      dispatch_lease_token: null,
    });
    await expect(claim()).resolves.toBeNull();
    await expect(fail(claimed)).resolves.toBe(false);
    await expect(start('other-run')).resolves.toMatchObject({ ok: false, code: 'state_conflict' });
    await expect(start()).resolves.toMatchObject({ ok: true, value: { status: 'running' } });
  });

  it('fails an attempt whose Workflow could not start, freeing a retry', async () => {
    await admit();
    const claimed = (await claim())!;
    await expect(fail(claimed)).resolves.toBe(true);
    await expect(inTransaction((transaction) => persistence.readAttempt(transaction, ids.initialAttempt)))
      .resolves.toMatchObject({
        ok: true,
        value: {
          status: 'failed',
          failure: { code: 'SCRIPT_REVIEW_DISPATCH_FAILED', stage: 'dispatch', retryable: true },
        },
      });
    await expect(dispatchRow()).resolves.toMatchObject({ dispatch_lease_token: null });
    await expect(acknowledge(claimed)).resolves.toEqual({ status: 'lost' });
    // No Workflow run owns an attempt that failed to dispatch.
    await expect(settle({ ...run, status: 'failed', failure: dispatchFailure, report: null }))
      .resolves.toMatchObject({ ok: false, code: 'state_conflict' });
    await expect(retry({ attemptId: ids.retryAttempt }))
      .resolves.toMatchObject({ ok: true, value: { changed: true } });
  });

  it('records the run and releases a live lease when the Workflow starts first', async () => {
    await admit();
    const claimed = (await claim())!;
    await expect(start()).resolves.toMatchObject({ ok: true, value: { status: 'running' } });
    await expect(dispatchRow()).resolves.toMatchObject({
      workflow_run_id: run.workflowRunId,
      dispatch_lease_token: null,
    });
    await expect(acknowledge(claimed)).resolves.toEqual({ status: 'lost' });
    await expect(fail(claimed)).resolves.toBe(false);
  });

  it('rejects dispatch facts that bypass the lease protocol', async () => {
    await expect(rejection(`
      insert into workshop_script_review_attempts (
        attempt_id, submission_id, package_record_id, snapshot_hash, reason,
        review_configuration_id, agent_bypass_threshold, dispatch_attempt_count
      ) values ($1, $2, $3, $4, 'initial', 'script-review-v1', 1, 1)
    `, [ids.initialAttempt, ids.submission, ids.packageRecord, snapshotHash]))
      .resolves.toContain('start undispatched');
    await admit();
    await expect(rejection(`
      update workshop_script_review_attempts set workflow_run_id = 'unleased-run'
      where attempt_id = $1
    `, [ids.initialAttempt])).resolves.toContain('dispatch acknowledgement is invalid');
    await expect(rejection(`
      update workshop_script_review_attempts set dispatch_attempt_count = 2,
        dispatch_lease_token = $2, dispatch_lease_expires_at = statement_timestamp() + interval '10 seconds'
      where attempt_id = $1
    `, [ids.initialAttempt, ids.retryAttempt])).resolves.toContain('dispatch lease is invalid');
    await expect(rejection(`
      update workshop_script_review_attempts set dispatch_attempt_count = 1,
        dispatch_lease_token = $2, dispatch_lease_expires_at = statement_timestamp() + interval '1 hour'
      where attempt_id = $1
    `, [ids.initialAttempt, ids.retryAttempt])).resolves.toContain('dispatch lease is invalid');

    await acknowledge((await claim())!);
    await expect(rejection(`
      update workshop_script_review_attempts set workflow_run_id = 'other-run'
      where attempt_id = $1
    `, [ids.initialAttempt])).resolves.toContain('dispatch history is immutable');
  });
});

describe('Script Review attempt database guard', () => {
  it('rejects attempts that do not bind the submitted snapshot', async () => {
    await expect(rejection(`
      insert into workshop_script_review_attempts (
        attempt_id, submission_id, package_record_id, snapshot_hash, reason,
        review_configuration_id, agent_bypass_threshold
      ) values ($1, $2, $3, $4, 'initial', 'script-review-v1', 1)
    `, [ids.initialAttempt, ids.submission, ids.packageRecord, 'f'.repeat(64)]))
      .resolves.toContain('must bind its submitted snapshot');
  });

  it('keeps settled attempts and their reports immutable history', async () => {
    await completeInitial();
    await expect(rejection(`
      update workshop_script_review_attempts set report_etag = '"rewritten"'
      where attempt_id = $1
    `, [ids.initialAttempt])).resolves.toContain('Invalid Workshop script review attempt state transition');
    await expect(rejection(`
      update workshop_script_review_attempts set status = 'running',
        report_pathname = null, report_sha256 = null, report_byte_length = null,
        report_etag = null, settled_at = null
      where attempt_id = $1
    `, [ids.initialAttempt])).resolves.toContain('Invalid Workshop script review attempt state transition');
    await expect(rejection(`
      delete from workshop_script_review_attempts where attempt_id = $1
    `, [ids.initialAttempt])).resolves.toContain('immutable history');
  });

  it('rejects a completed attempt without a report owned by that attempt', async () => {
    await admit();
    await start();
    await expect(rejection(`
      update workshop_script_review_attempts set status = 'completed' where attempt_id = $1
    `, [ids.initialAttempt])).resolves.toContain('workshop_script_review_attempts_status_shape');
    const foreign = reportFor(ids.otherAttempt);
    await expect(rejection(`
      update workshop_script_review_attempts set status = 'completed',
        report_pathname = $2, report_sha256 = $3, report_byte_length = $4, report_etag = $5
      where attempt_id = $1
    `, [ids.initialAttempt, foreign.pathname, foreign.sha256, foreign.byteLength, foreign.etag]))
      .resolves.toContain('workshop_script_review_attempts_report_shape');
  });

  it('rejects identity changes', async () => {
    await admit();
    await expect(rejection(`
      update workshop_script_review_attempts set agent_bypass_threshold = 0.5
      where attempt_id = $1
    `, [ids.initialAttempt])).resolves.toContain('identity is immutable');
  });

  const insertRetry = (initiator: string | null, stages: string | null, attemptId: string = ids.retryAttempt) => rejection(`
    insert into workshop_script_review_attempts (
      attempt_id, submission_id, package_record_id, snapshot_hash, reason,
      review_configuration_id, agent_bypass_threshold, initiated_by_profile_id, bypassed_tool_stages
    ) values ($1, $2, $3, $4, 'retry', 'script-review-v1', 1, $5, $6::text[])
  `, [attemptId, ids.submission, ids.packageRecord, snapshotHash, initiator, stages]);

  it('records an initiator and bypassed stages together, and only for retries', async () => {
    await expect(rejection(`
      insert into workshop_script_review_attempts (
        attempt_id, submission_id, package_record_id, snapshot_hash, reason,
        review_configuration_id, agent_bypass_threshold, initiated_by_profile_id, bypassed_tool_stages
      ) values ($1, $2, $3, $4, 'initial', 'script-review-v1', 1, $5, '{}')
    `, [ids.initialAttempt, ids.submission, ids.packageRecord, snapshotHash, ids.admin]))
      .resolves.toContain('workshop_script_review_attempts_initiation_shape');
    await failInitial();
    await expect(insertRetry(ids.admin, null)).resolves.toContain('workshop_script_review_attempts_initiation_shape');
    await expect(insertRetry(null, '{}')).resolves.toContain('workshop_script_review_attempts_initiation_shape');
  });

  it('bypasses only distinct tool stages', async () => {
    await failInitial();
    await expect(insertRetry(ids.admin, '{original_scan,agent_review}'))
      .resolves.toContain('workshop_script_review_attempts_bypassed_tool_stages');
    await expect(insertRetry(ids.admin, '{original_scan,deobfuscation,derived_scan,original_scan}'))
      .resolves.toContain('bypassed tool stages must be distinct');
    await expect(insertRetry(ids.admin, '{deobfuscation,deobfuscation}'))
      .resolves.toContain('bypassed tool stages must be distinct');
  });

  it('keeps a retry\'s initiator and bypassed stages immutable', async () => {
    await failInitial();
    await retry({ attemptId: ids.retryAttempt, bypassedToolStages: ['deobfuscation'] });
    await expect(rejection(`
      update workshop_script_review_attempts set bypassed_tool_stages = '{}' where attempt_id = $1
    `, [ids.retryAttempt])).resolves.toContain('identity is immutable');
    await expect(rejection(`
      update workshop_script_review_attempts set initiated_by_profile_id = $2 where attempt_id = $1
    `, [ids.retryAttempt, ids.otherAdmin])).resolves.toContain('identity is immutable');
  });
});
