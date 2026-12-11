import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import type { MaterializedAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import {
  createValidScriptValidationDraft,
  createValidValidationDraft,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { seedScriptReviewSubmission,
  createScriptReviewTestAttemptPersistence,
} from './__fixtures__/test-fixtures';
import { createScriptReviewAdmission } from './admission';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac31001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac31002',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac31003',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac31004',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac31005',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac31006',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac31007',
  missingSubmission: '019b1022-8a8e-7a86-96e8-3d458ac31008',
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

function admissionWith(start: (attemptId: string) => Promise<void>) {
  return createScriptReviewAdmission({ persistence, runTransaction: inTransaction, start });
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

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
});

describe('Script Review admission of committed submissions', () => {
  it('admits one pending attempt for a script submission and starts it after commit', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    let rowsAtStart: unknown;
    const start = vi.fn(async () => {
      rowsAtStart = await attemptRows();
    });

    const attempt = await admissionWith(start)(submission);
    expect(attempt).toMatchObject({
      submissionId: ids.submission,
      snapshotHash,
      reason: 'initial',
      status: 'pending',
      reviewConfigurationId: 'script-review-v1',
      agentBypassThreshold: 1,
    });
    expect(start).toHaveBeenCalledExactlyOnceWith(attempt!.attemptId);
    expect(rowsAtStart).toEqual([{ attempt_id: attempt!.attemptId, status: 'pending' }]);
    await expect(scriptEntryIds()).resolves.toEqual({ ok: true, value: [expect.any(String)] });
  });

  it('admits and starts nothing for a scriptless submission', async () => {
    await seedSubmission(createValidValidationDraft());
    const start = vi.fn(async () => undefined);

    await expect(scriptEntryIds()).resolves.toEqual({ ok: true, value: [] });
    await expect(admissionWith(start)(submission)).resolves.toBeNull();
    expect(start).not.toHaveBeenCalled();
    await expect(attemptRows()).resolves.toEqual([]);
  });

  it('replays the initial attempt and retries startup only while it is pending', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    const start = vi.fn(async () => undefined);
    const admit = admissionWith(start);

    const first = await admit(submission);
    await expect(admit(submission)).resolves.toMatchObject({ attemptId: first!.attemptId });
    expect(start).toHaveBeenCalledTimes(2);

    await inTransaction((transaction) => persistence.startAttempt(transaction, {
      attemptId: first!.attemptId,
      workflowRunId: `script-review-${first!.attemptId}`,
    }));
    await expect(admit(submission)).resolves.toMatchObject({ status: 'running' });
    expect(start).toHaveBeenCalledTimes(2);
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
    const start = vi.fn(async () => undefined);
    const admit = admissionWith(start);

    await expect(admit({ ...submission, snapshotHash: 'c'.repeat(64) }))
      .rejects.toMatchObject({ code: 'snapshot_mismatch' });
    await expect(admit({ ...submission, submissionId: ids.missingSubmission }))
      .rejects.toMatchObject({ code: 'not_found' });
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_validation_runs
      set submission_candidate_envelope = jsonb_set(submission_candidate_envelope, '{data,entries}', '{}')
      where validation_run_id = $1
    `, [ids.validationRun]));
    await expect(admit(submission)).rejects.toMatchObject({ code: 'data_integrity' });
    expect(start).not.toHaveBeenCalled();
    await expect(attemptRows()).resolves.toEqual([]);
  });

  it('keeps a committed attempt pending when startup fails and reuses it on replay', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    const failure = new Error('Script Review Workflow startup unavailable');
    const start = vi.fn<(attemptId: string) => Promise<void>>().mockResolvedValue(undefined)
      .mockRejectedValueOnce(failure);
    const admit = admissionWith(start);

    await expect(admit(submission)).rejects.toBe(failure);
    const [pending] = await attemptRows();
    expect(pending?.status).toBe('pending');
    await expect(admit(submission)).resolves.toMatchObject({ attemptId: pending!.attempt_id, status: 'pending' });
    expect(start.mock.calls).toEqual([[pending!.attempt_id], [pending!.attempt_id]]);
  });
});
