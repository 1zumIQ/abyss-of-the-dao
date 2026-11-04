import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { MaterializedAuthoringDraftData } from '@daoyuan/domain/mod-content';
import {
  createValidScriptValidationDraft,
  createValidValidationDraft,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import {
  createWorkshopWorkflowDispatchService,
  type WorkshopWorkflowDispatchProvider,
} from '@daoyuan/workflow-dispatch/server';

import { seedScriptReviewSubmission,
  createScriptReviewTestAttemptPersistence,
} from './__fixtures__/test-fixtures';
import { createScriptReviewAdmission } from './admission';
import { createDrizzleScriptReviewWorkflowDispatchPersistence } from './workflow-dispatch-persistence';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac31001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac31002',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac31003',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac31004',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac31005',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac31006',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac31007',
  claimToken: '019b1022-8a8e-7a86-96e8-3d458ac31008',
});
const snapshotHash = 'b'.repeat(64);
const submission = Object.freeze({ submissionId: ids.submission, snapshotHash });

const persistence = createScriptReviewTestAttemptPersistence();
let testDatabase: WorkshopPGliteTestDatabase;

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

function admissionWith(dispatch: (attemptId: string) => Promise<unknown>) {
  return createScriptReviewAdmission({ persistence, runTransaction: inTransaction, dispatch });
}

const scriptEntryIds = () => inTransaction((transaction) => persistence.readSubmissionScriptEntryIds(
  transaction,
  { submissionId: ids.submission, expectedSnapshotHash: snapshotHash },
));

async function attemptRows() {
  const { rows } = await testDatabase.database.query<{ attempt_id: string; status: string }>(`
    select attempt_id, status from workshop_script_review_attempts where submission_id = $1
  `, [ids.submission]);
  return rows;
}

function seedSubmission(draft: MaterializedAuthoringDraftData): Promise<void> {
  return seedScriptReviewSubmission(testDatabase, { ids, snapshotHash, draft });
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Script Review admission of committed submissions', () => {
  it('admits one pending attempt for a script submission and dispatches it after commit', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    let rowsAtDispatch: unknown;
    const dispatch = vi.fn(async () => {
      rowsAtDispatch = await attemptRows();
    });

    const attempt = await admissionWith(dispatch)(submission);
    expect(attempt).toMatchObject({
      submissionId: ids.submission,
      snapshotHash,
      reason: 'initial',
      status: 'pending',
      reviewConfigurationId: 'script-review-v1',
      agentBypassThreshold: 1,
    });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith(attempt!.attemptId);
    expect(rowsAtDispatch).toEqual([{ attempt_id: attempt!.attemptId, status: 'pending' }]);
    await expect(scriptEntryIds()).resolves.toEqual({ ok: true, value: [expect.any(String)] });
  });

  it('admits nothing and dispatches nothing for a scriptless submission', async () => {
    await seedSubmission(createValidValidationDraft());
    const dispatch = vi.fn(async () => undefined);

    await expect(scriptEntryIds()).resolves.toEqual({ ok: true, value: [] });
    await expect(admissionWith(dispatch)(submission)).resolves.toBeNull();
    expect(dispatch).not.toHaveBeenCalled();
    await expect(attemptRows()).resolves.toEqual([]);
  });

  it('replays the initial attempt and redrives dispatch only while it is pending', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    const dispatch = vi.fn(async () => undefined);
    const admit = admissionWith(dispatch);

    const first = await admit(submission);
    await expect(admit(submission)).resolves.toMatchObject({ attemptId: first!.attemptId });
    expect(dispatch).toHaveBeenCalledTimes(2);

    await inTransaction((transaction) => persistence.startAttempt(transaction, {
      attemptId: first!.attemptId,
      workflowRunId: 'script-review-run',
    }));
    await expect(admit(submission)).resolves.toMatchObject({ status: 'running' });
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('reads the authored code of each script from the verified frozen content', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    const read = async (expectedSnapshotHash: string) => {
      const opened = await inTransaction((transaction) => persistence.readSubmissionScripts(
        transaction,
        { submissionId: ids.submission, expectedSnapshotHash },
      ));
      return opened.ok ? opened.value() : opened;
    };

    await expect(read(snapshotHash)).resolves.toEqual({
      ok: true,
      value: [{
        entryId: validationTestIds.scriptEntryId,
        content: 'let rounds = 0;\neventOn("message_sent", () => { rounds += 1; });',
      }],
    });
    await expect(read('c'.repeat(64))).resolves.toMatchObject({ ok: false, code: 'snapshot_mismatch' });
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_validation_runs
      set submission_candidate_envelope = jsonb_set(
        submission_candidate_envelope,
        '{data,entries,${validationTestIds.scriptEntryId},name}',
        '"Tampered"'
      )
      where validation_run_id = $1
    `, [ids.validationRun]));
    await expect(read(snapshotHash)).resolves.toMatchObject({ ok: false, code: 'data_integrity' });
  });

  it('reads the review subject of each script and the package description from the verified frozen content', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    const read = async (expectedSnapshotHash: string) => {
      const opened = await inTransaction((transaction) => (
        persistence.readSubmissionReviewSubject(transaction, { submissionId: ids.submission, expectedSnapshotHash })
      ));
      return opened.ok ? opened.value() : opened;
    };

    await expect(read(snapshotHash)).resolves.toEqual({
      ok: true,
      value: {
        summary: 'A small Workshop test package.',
        readme: null,
        scripts: [{
          entryId: validationTestIds.scriptEntryId,
          name: 'Round counter',
          enabled: true,
          info: '',
          content: 'let rounds = 0;\neventOn("message_sent", () => { rounds += 1; });',
          buttons: { enabled: true, buttons: [] },
          data: {},
        }],
      },
    });
    await expect(read('c'.repeat(64))).resolves.toMatchObject({ ok: false, code: 'snapshot_mismatch' });
  });

  it('refuses a different snapshot or tampered frozen content', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    const dispatch = vi.fn(async () => undefined);
    const admit = admissionWith(dispatch);

    await expect(admit({ ...submission, snapshotHash: 'c'.repeat(64) }))
      .rejects.toMatchObject({ code: 'snapshot_mismatch' });
    await expect(admit({ ...submission, submissionId: ids.claimToken }))
      .rejects.toMatchObject({ code: 'not_found' });
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_validation_runs
      set submission_candidate_envelope = jsonb_set(submission_candidate_envelope, '{data,entries}', '{}')
      where validation_run_id = $1
    `, [ids.validationRun]));
    await expect(admit(submission)).rejects.toMatchObject({ code: 'data_integrity' });
    expect(dispatch).not.toHaveBeenCalled();
    await expect(attemptRows()).resolves.toEqual([]);
  });

  it('dispatches through the shared Workflow dispatch and never leaves a failed start pending', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    const start = vi.fn<WorkshopWorkflowDispatchProvider['start']>(async () => {
      throw new Error('Script Review analysis runtime is not configured');
    });
    const dispatchService = createWorkshopWorkflowDispatchService({
      environment: 'preview',
      persistence: {
        claimValidation: async () => null,
        acknowledgeValidation: async () => ({ status: 'lost' as const }),
        failValidation: async () => false,
        claimPublication: async () => null,
        acknowledgePublication: async () => ({ status: 'lost' as const }),
        failPublication: async () => false,
        ...createDrizzleScriptReviewWorkflowDispatchPersistence(),
      },
      provider: { start },
      runTransaction: inTransaction,
    });
    const admit = admissionWith((attemptId) => dispatchService.dispatch({
      kind: 'script_review',
      attemptId,
    }));

    const attempt = await admit(submission);
    expect(start).toHaveBeenCalledExactlyOnceWith({
      kind: 'script_review',
      submissionId: ids.submission,
      attemptId: attempt!.attemptId,
    });
    await expect(inTransaction((transaction) => persistence.readAttempt(transaction, attempt!.attemptId)))
      .resolves.toMatchObject({
        ok: true,
        value: { status: 'failed', failure: { stage: 'dispatch', retryable: true } },
      });

    start.mockResolvedValue({ workflowRunId: 'script-review-run' });
    await expect(admit(submission)).resolves.toMatchObject({ status: 'failed' });
    expect(start).toHaveBeenCalledOnce();
  });
});
