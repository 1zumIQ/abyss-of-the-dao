import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import {
  expectEnvelopeColumnsAreProjected,
  inLoggedTransaction,
  type QueryLogEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import type { MaterializedAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import {
  createSubmissionOriginals,
  createValidScriptValidationDraft,
  createValidValidationDraft,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { legacyEntryContentMarker } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { materializedAuthoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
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

const submittedSnapshot = Object.freeze({ submissionId: ids.submission, expectedSnapshotHash: snapshotHash });
const scriptEntryIds = () => inTransaction((transaction) => (
  persistence.readSubmissionScriptEntryIds(transaction, submittedSnapshot)
));
const scriptLabels = (snapshot: Readonly<Record<keyof typeof submittedSnapshot, string>> = submittedSnapshot) => inTransaction((transaction) => (
  persistence.readSubmissionScriptLabels(transaction, snapshot)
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

  describe('a script replacement', () => {
    const replacementId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac31100';
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.script.round_counter' };
    const original = {
      name: 'Built-in counter',
      enabled: true,
      content: 'render();',
      info: 'Counts rounds.',
      button: { enabled: true, buttons: [] },
      data: {},
      export_with: { data: true, button: true },
    };
    const replacementDraft = (patch: readonly unknown[] = [{ op: 'replace', path: '/content', value: 'fetch(secret);' }]) => {
      const draft = createValidScriptValidationDraft();
      return materializedAuthoringDraftDataSchema.parse({
        ...draft,
        entries: {
          ...draft.entries,
          [replacementId]: {
            type: 'script',
            operation: 'replace',
            target,
            patch,
          },
        },
      });
    };
    const persistenceWith = (originals: ReturnType<typeof createSubmissionOriginals>) => (
      createScriptReviewTestAttemptPersistence({ replacementOriginals: originals })
    );
    const snapshot = { submissionId: ids.submission, expectedSnapshotHash: snapshotHash };
    const readSubject = async (originals: ReturnType<typeof createSubmissionOriginals>) => {
      const opened = await inTransaction((transaction) => persistenceWith(originals).readSubmissionReviewSubject(transaction, snapshot));
      return opened.ok ? opened.value() : opened;
    };

    it('is a script entry reviewed as its patched target', async () => {
      await seedSubmission(replacementDraft());
      const originals = createSubmissionOriginals([{ target, kind: 'script', ownerVersion: '5.2.0', content: original }]);

      await expect(scriptEntryIds()).resolves.toEqual({
        ok: true,
        value: [validationTestIds.scriptEntryId, replacementId].sort(),
      });
      const subject = await readSubject(originals);
      expect(originals.requests).toEqual([{ submissionId: ids.submission, target }]);
      expect(subject.ok && subject.value.scripts.map(({ entryId }) => entryId))
        .toEqual([validationTestIds.scriptEntryId, replacementId].sort());
      expect(subject.ok && subject.value.scripts.find(({ entryId }) => entryId === replacementId)).toEqual({
        entryId: replacementId,
        name: 'Built-in counter',
        enabled: true,
        info: 'Counts rounds.',
        content: 'fetch(secret);',
        buttons: { enabled: true, buttons: [] },
        data: {},
      });
      // A replacement has no name of its own; the report labels it by entry ID.
      const labels = await scriptLabels();
      expect(labels.ok && new Map(labels.value.map(({ entryId, name }) => [entryId, name]))).toEqual(new Map([
        [validationTestIds.scriptEntryId, 'Round counter'],
        [replacementId, null],
      ]));
    });

    it('fails the subject read closed without its original', async () => {
      await seedSubmission(replacementDraft());
      const missing = createSubmissionOriginals([]);
      await expect(readSubject(missing)).resolves.toMatchObject({ ok: false, code: 'replacement_original_unavailable' });
    });

    it('fails the subject read closed when its patch does not apply', async () => {
      await seedSubmission(replacementDraft([
        { op: 'test', path: '/content', value: 'other();' },
        { op: 'replace', path: '/content', value: 'fetch(secret);' },
      ]));
      const originals = createSubmissionOriginals([{ target, kind: 'script', ownerVersion: '5.2.0', content: original }]);
      await expect(readSubject(originals)).resolves.toMatchObject({ ok: false, code: 'replacement_patch_invalid' });
    });
  });

  describe('script labels', () => {
    it('reads names without transferring the frozen content', async () => {
      await seedSubmission(createValidScriptValidationDraft());
      const queries: QueryLogEntry[] = [];

      await expect(inLoggedTransaction(testDatabase.database, queries, (transaction) => (
        persistence.readSubmissionScriptLabels(transaction, submittedSnapshot)
      ))).resolves.toEqual({ ok: true, value: [{ entryId: validationTestIds.scriptEntryId, name: 'Round counter' }] });
      expectEnvelopeColumnsAreProjected(queries, ['submission_candidate_envelope']);
    });

    it('reads the name a moved legacy body left in its marker', async () => {
      await seedSubmission(createValidScriptValidationDraft());
      await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
        update workshop_validation_runs
        set submission_candidate_envelope = jsonb_set(
          submission_candidate_envelope, '{data,entries,${validationTestIds.scriptEntryId}}', $2::jsonb
        )
        where validation_run_id = $1
      `, [ids.validationRun, JSON.stringify({
        type: 'script',
        content: legacyEntryContentMarker(
          { privateObjectId: validationTestIds.privateObjectId, blobId: `sha256:${'d'.repeat(64)}`, byteLength: 300 },
          { name: 'Moved counter', enabled: true, localId: null },
        ),
      })]));

      await expect(scriptLabels()).resolves.toEqual({
        ok: true, value: [{ entryId: validationTestIds.scriptEntryId, name: 'Moved counter' }],
      });
    });

    it('finds none in a scriptless submission', async () => {
      await seedSubmission(createValidValidationDraft());
      await expect(scriptLabels()).resolves.toEqual({ ok: true, value: [] });
    });

    it('refuses a different snapshot, a missing submission and entries that are no record', async () => {
      await seedSubmission(createValidScriptValidationDraft());
      await expect(scriptLabels({ ...submittedSnapshot, expectedSnapshotHash: 'c'.repeat(64) }))
        .resolves.toMatchObject({ ok: false, code: 'snapshot_mismatch' });
      await expect(scriptLabels({ ...submittedSnapshot, submissionId: ids.missingSubmission }))
        .resolves.toMatchObject({ ok: false, code: 'not_found' });
      await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
        update workshop_validation_runs
        set submission_candidate_envelope = jsonb_set(submission_candidate_envelope, '{data,entries}', '[]')
        where validation_run_id = $1
      `, [ids.validationRun]));
      await expect(scriptLabels()).resolves.toMatchObject({ ok: false, code: 'data_integrity' });
    });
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
