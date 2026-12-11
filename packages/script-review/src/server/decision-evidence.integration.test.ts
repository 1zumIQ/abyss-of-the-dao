import { beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { seedWorkshopReviewDecision } from '@daoyuan/database/testing/workshop/fixtures';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import type { MaterializedAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import {
  createValidScriptValidationDraft,
  createValidValidationDraft,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

import { seedScriptReviewSubmission,
  createScriptReviewTestAttemptPersistence,
} from './__fixtures__/test-fixtures';
import { createDrizzleScriptReviewDecisionParticipant } from './decision-participant';
import { createDrizzleScriptReviewDecisionEvidencePersistence } from './drizzle-evidence-persistence';
import { mintScriptReviewViewToken } from './view-token';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac35001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac35002',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac35003',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac35004',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac35005',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac35006',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac35007',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac35009',
  auditEvent: '019b1022-8a8e-7a86-96e8-3d458ac3500a',
  initialAttempt: '019b1022-8a8e-7a86-96e8-3d458ac35101',
});
const snapshotHash = 'b'.repeat(64);
const run = Object.freeze({ attemptId: ids.initialAttempt, workflowRunId: `script-review-${ids.initialAttempt}` });

const attempts = createScriptReviewTestAttemptPersistence();
const evidence = createDrizzleScriptReviewDecisionEvidencePersistence();
let testDatabase: WorkshopPGliteTestDatabase;

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

const admit = (attemptId: string = ids.initialAttempt) => inTransaction((transaction) => attempts.admitInitialAttempt(
  transaction,
  {
    attemptId,
    submissionId: ids.submission,
    expectedSnapshotHash: snapshotHash,
    reviewConfigurationId: 'script-review-v1',
    agentBypassThreshold: 1,
  },
));
const start = () => inTransaction((transaction) => attempts.startAttempt(transaction, run));

/** Seeds a committed submission whose passing run froze the given Draft's content, and its reviewer. */
function seedSubmission(draft: MaterializedAuthoringDraftData): Promise<void> {
  return seedScriptReviewSubmission(testDatabase, { ids, snapshotHash, draft, publisherProfileIds: [ids.profile] });
}

/** Seeds the Review decision evidence records; Review's own commit checks are outside this capability. */
async function seedDecision(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, () => seedWorkshopReviewDecision(testDatabase, {
    decisionId: ids.decision,
    submissionId: ids.submission,
    packageRecordId: ids.packageRecord,
    outcome: 'rejected',
    reviewerProfileId: ids.profile,
    reviewerEffectiveRole: 'admin',
    detailsEnvelope: { schemaVersion: 1, data: { outcome: 'rejected', reason: 'Unsafe', feedback: [] } },
    detailsHash: 'e'.repeat(64),
    auditEventId: ids.auditEvent,
  }));
}

type EvidenceRow = Readonly<{
  decisionId?: string;
  shown: readonly [kind: string, attemptId?: string | null, status?: string | null, report?: string | null];
  atDecision: readonly [kind: string, attemptId?: string | null, status?: string | null];
}>;

const INSERT_EVIDENCE = `
  insert into workshop_script_review_decision_evidence (
    decision_id, submission_id, package_record_id,
    shown_kind, shown_attempt_id, shown_status, shown_report,
    at_decision_kind, at_decision_attempt_id, at_decision_status
  ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
`;

function evidenceParameters({ decisionId = ids.decision, shown, atDecision }: EvidenceRow): unknown[] {
  return [
    decisionId, ids.submission, ids.packageRecord,
    shown[0], shown[1] ?? null, shown[2] ?? null, shown[3] ?? null,
    atDecision[0], atDecision[1] ?? null, atDecision[2] ?? null,
  ];
}

/** Inserts the row and rolls it back, so each case starts from the same history. */
async function evidenceOutcome(row: EvidenceRow): Promise<string> {
  const { database } = testDatabase;
  await database.exec('begin');
  try {
    await database.query(INSERT_EVIDENCE, evidenceParameters(row));
    return 'accepted';
  } catch (error) {
    return String(error);
  } finally {
    await database.exec('rollback');
  }
}

async function rejection(statement: string, parameters: unknown[] = []): Promise<string> {
  return testDatabase.database.query(statement, parameters).then(
    () => { throw new Error('Expected the database to reject the statement'); },
    (error: unknown) => String(error),
  );
}

async function rowCounts() {
  const { rows } = await testDatabase.database.query<{ evidence: number; decisions: number; attempts: number }>(`
    select
      (select count(*)::integer from workshop_script_review_decision_evidence) as evidence,
      (select count(*)::integer from workshop_review_decisions) as decisions,
      (select count(*)::integer from workshop_script_review_attempts) as attempts
  `);
  return rows[0];
}

const readEvidence = () => inTransaction((transaction) => (
  evidence.readSubmissionDecisionEvidence(transaction, ids.submission)
));

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
});

describe('Script Review decision evidence persistence', () => {
  beforeEach(async () => {
    await seedSubmission(createValidScriptValidationDraft());
    await seedDecision();
  });

  it('records the shown view and the latest attempt, then reads them back', async () => {
    await admit();
    await expect(readEvidence()).resolves.toEqual({ ok: true, value: null });

    const inserted = await inTransaction((transaction) => evidence.insertDecisionEvidence(transaction, {
      decisionId: ids.decision,
      submissionId: ids.submission,
      packageRecordId: ids.packageRecord,
      shown: { kind: 'no_attempt' },
      atDecision: { kind: 'attempt', attemptId: ids.initialAttempt, status: 'pending' },
    }));
    const record = {
      shown: { kind: 'no_attempt' },
      atDecision: { kind: 'attempt', attemptId: ids.initialAttempt, status: 'pending' },
      recordedAt: expect.stringMatching(/Z$/u),
    };
    expect(inserted).toEqual({ ok: true, value: record });
    await expect(readEvidence()).resolves.toEqual({ ok: true, value: record });
  });

  it('keeps evidence immutable and removes it only with its submission', async () => {
    await admit();
    await testDatabase.database.query(INSERT_EVIDENCE, evidenceParameters({
      shown: ['attempt', ids.initialAttempt, 'pending', 'none'],
      atDecision: ['unavailable'],
    }));
    await expect(rejection(`
      update workshop_script_review_decision_evidence set at_decision_kind = 'no_attempt'
    `)).resolves.toContain('decision evidence is immutable history');
    await expect(rejection(`
      delete from workshop_script_review_decision_evidence
    `)).resolves.toContain('decision evidence is immutable history');

    // A submission leaves only with its package, taking its decision, attempts and evidence.
    await testDatabase.database.query('delete from workshop_submissions where submission_id = $1', [ids.submission]);
    await expect(rowCounts()).resolves.toEqual({ evidence: 0, decisions: 0, attempts: 0 });
  });

  it('checks the recorded shape independently of the guard', async () => {
    const shapeViolation = (row: EvidenceRow) => withReplicaFixtureWrites(testDatabase.database, () => (
      evidenceOutcome(row)
    ));
    await expect(shapeViolation({ shown: ['attempt', null, 'pending', 'none'], atDecision: ['no_attempt'] }))
      .resolves.toContain('workshop_script_review_decision_evidence_shown_shape');
    await expect(shapeViolation({ shown: ['no_attempt', null, 'failed'], atDecision: ['no_attempt'] }))
      .resolves.toContain('workshop_script_review_decision_evidence_shown_shape');
    await expect(shapeViolation({
      shown: ['attempt', ids.initialAttempt, 'pending', 'present'],
      atDecision: ['no_attempt'],
    })).resolves.toContain('workshop_script_review_decision_evidence_shown_report');
    await expect(shapeViolation({
      shown: ['attempt', ids.initialAttempt, 'completed', 'none'],
      atDecision: ['no_attempt'],
    })).resolves.toContain('workshop_script_review_decision_evidence_shown_report');
    await expect(shapeViolation({ shown: ['not_shown'], atDecision: ['not_shown'] }))
      .resolves.toContain('workshop_script_review_decision_evidence_at_decision_shape');
    await expect(shapeViolation({ shown: ['not_shown'], atDecision: ['attempt', ids.initialAttempt] }))
      .resolves.toContain('workshop_script_review_decision_evidence_at_decision_shape');
  });
});

describe('Script Review decision participant in the decision transaction', () => {
  const participant = createDrizzleScriptReviewDecisionParticipant();
  const subject = (viewToken: string | null, containsScript = true) => ({
    decisionId: ids.decision,
    submissionId: ids.submission,
    packageRecordId: ids.packageRecord,
    snapshotHash,
    containsScript,
    viewToken,
  });

  it('records the view a reviewer saw against the analysis at decision time', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    await admit();
    // The reviewer saw the attempt pending; it started before they decided.
    const viewToken = mintScriptReviewViewToken(ids.submission, {
      kind: 'attempt',
      attemptId: ids.initialAttempt,
      status: 'pending',
      report: 'none',
    });
    await start();
    await seedDecision();

    await expect(inTransaction((transaction) => participant(transaction, subject(viewToken))))
      .resolves.toBe('accepted');
    await expect(readEvidence()).resolves.toMatchObject({
      ok: true,
      value: {
        shown: { kind: 'attempt', attemptId: ids.initialAttempt, status: 'pending', report: 'none' },
        atDecision: { kind: 'attempt', attemptId: ids.initialAttempt, status: 'running' },
      },
    });
  });

  it('records a decision made before any analysis was admitted', async () => {
    await seedSubmission(createValidScriptValidationDraft());
    await seedDecision();
    await expect(inTransaction((transaction) => participant(transaction, subject(null)))).resolves.toBe('accepted');
    await expect(readEvidence()).resolves.toMatchObject({
      ok: true,
      value: { shown: { kind: 'not_shown' }, atDecision: { kind: 'no_attempt' } },
    });
  });

  it('records nothing for an unmatched token or a scriptless submission', async () => {
    await seedSubmission(createValidValidationDraft());
    await seedDecision();
    await expect(inTransaction((transaction) => participant(transaction, subject(null, false))))
      .resolves.toBe('accepted');
    await expect(inTransaction((transaction) => participant(
      transaction,
      subject(mintScriptReviewViewToken(ids.submission, { kind: 'no_attempt' }), false),
    ))).resolves.toBe('rejected');
    await expect(rowCounts()).resolves.toMatchObject({ evidence: 0 });
  });
});
