import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content';
import {
  createValidScriptValidationDraft,
  createValidValidationDraft,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

import { seedScriptReviewSubmission } from './__fixtures__/test-fixtures';
import { createDrizzleScriptReviewDecisionParticipant } from './decision-participant';
import { createDrizzleScriptReviewDecisionEvidencePersistence } from './drizzle-evidence-persistence';
import { createDrizzleScriptReviewAttemptPersistence } from './drizzle-persistence';
import type { ScriptReviewReportDescriptor } from './persistence';
import { mintScriptReviewViewToken } from './view-token';
import { createDrizzleScriptReviewWorkflowDispatchPersistence } from './workflow-dispatch-persistence';

const ids = Object.freeze({
  profile: '019b1022-8a8e-7a86-96e8-3d458ac35001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac35002',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac35003',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac35004',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac35005',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac35006',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac35007',
  claimToken: '019b1022-8a8e-7a86-96e8-3d458ac35008',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac35009',
  auditEvent: '019b1022-8a8e-7a86-96e8-3d458ac3500a',
  missingDecision: '019b1022-8a8e-7a86-96e8-3d458ac3500b',
  initialAttempt: '019b1022-8a8e-7a86-96e8-3d458ac35101',
  retryAttempt: '019b1022-8a8e-7a86-96e8-3d458ac35102',
  missingAttempt: '019b1022-8a8e-7a86-96e8-3d458ac35199',
});
const snapshotHash = 'b'.repeat(64);
const run = Object.freeze({ attemptId: ids.initialAttempt, workflowRunId: 'script-review-run' });
const dispatchFailure = Object.freeze({
  code: 'SCRIPT_REVIEW_AGENT_TIMEOUT',
  stage: 'agent_review',
  retryable: true,
  safeMessage: 'The Agent review timed out',
} as const);
const report: ScriptReviewReportDescriptor = Object.freeze({
  pathname: `packages/${ids.packageRecord}/submissions/${ids.submission}/script-review/${ids.initialAttempt}/report.json`,
  sha256: 'c'.repeat(64),
  byteLength: 512,
  etag: '"report"',
});

const attempts = createDrizzleScriptReviewAttemptPersistence();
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
const settle = (status: 'completed' | 'failed') => inTransaction((transaction) => attempts.settleAttempt(
  transaction,
  status === 'completed'
    ? { ...run, status, report }
    : { ...run, status, failure: dispatchFailure, report: null },
));

/** Seeds a committed submission whose passing run froze the given Draft's content, and its reviewer. */
function seedSubmission(draft: AuthoringDraftData): Promise<void> {
  return seedScriptReviewSubmission(testDatabase, { ids, snapshotHash, draft, publisherProfileIds: [ids.profile] });
}

/** Seeds the Review decision evidence records; Review's own commit checks are outside this capability. */
async function seedDecision(): Promise<void> {
  const { database } = testDatabase;
  await withReplicaFixtureWrites(database, () => database.query(`
    insert into workshop_review_decisions (
      decision_id, submission_id, package_record_id, outcome,
      reviewer_profile_id, reviewer_effective_role, details_envelope, details_hash, audit_event_id
    ) values (
      $1, $2, $3, 'rejected', $4, 'admin',
      '{"schemaVersion":1,"data":{"outcome":"rejected","reason":"Unsafe","feedback":[]}}'::jsonb, $5, $6
    )
  `, [ids.decision, ids.submission, ids.packageRecord, ids.profile, 'e'.repeat(64), ids.auditEvent]));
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

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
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

  it('records evidence only for the decision of the same submission', async () => {
    await expect(evidenceOutcome({ decisionId: ids.missingDecision, shown: ['not_shown'], atDecision: ['no_attempt'] }))
      .resolves.toContain('must bind its review decision');
    await expect(evidenceOutcome({ shown: ['not_shown'], atDecision: ['no_attempt'] })).resolves.toBe('accepted');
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

  it('records only a shown status and report the attempt reached', async () => {
    const shown = (status: string, report: string) => evidenceOutcome({
      shown: ['attempt', ids.initialAttempt, status, report],
      atDecision: ['unavailable'],
    });
    await admit();
    await expect(shown('pending', 'none')).resolves.toBe('accepted');
    await expect(shown('running', 'none')).resolves.toContain('shown analysis is unreachable');
    await expect(shown('failed', 'none')).resolves.toContain('shown analysis is unreachable');
    await expect(evidenceOutcome({
      shown: ['attempt', ids.missingAttempt, 'pending', 'none'],
      atDecision: ['unavailable'],
    })).resolves.toContain('shown analysis is unreachable');

    await start();
    await expect(shown('pending', 'none')).resolves.toBe('accepted');
    await expect(shown('running', 'none')).resolves.toBe('accepted');

    await settle('completed');
    await expect(shown('running', 'none')).resolves.toBe('accepted');
    await expect(shown('completed', 'present')).resolves.toBe('accepted');
    await expect(shown('completed', 'unavailable')).resolves.toBe('accepted');
    await expect(shown('failed', 'present')).resolves.toContain('shown analysis is unreachable');
    // A pending view saved no report, whatever the attempt saved later.
    await expect(shown('pending', 'present')).resolves.toContain('shown analysis is unreachable');
  });

  it('shows a failure without a report only when the attempt saved none', async () => {
    const shown = (status: string, report: string) => evidenceOutcome({
      shown: ['attempt', ids.initialAttempt, status, report],
      atDecision: ['unavailable'],
    });
    await admit();
    await start();
    await settle('failed');
    await expect(shown('failed', 'none')).resolves.toBe('accepted');
    await expect(shown('failed', 'present')).resolves.toContain('shown analysis is unreachable');
  });

  it('never shows a running status for an attempt that failed to dispatch', async () => {
    const dispatch = createDrizzleScriptReviewWorkflowDispatchPersistence();
    await admit();
    await inTransaction(async (transaction) => {
      const claim = await dispatch.claimScriptReview(transaction, ids.initialAttempt);
      await dispatch.failScriptReview(transaction, claim!, {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      });
    });
    const shown = (status: string, report: string) => evidenceOutcome({
      shown: ['attempt', ids.initialAttempt, status, report],
      atDecision: ['attempt', ids.initialAttempt, status],
    });
    await expect(shown('pending', 'none')).resolves.toBe('accepted');
    await expect(shown('running', 'none')).resolves.toContain('unreachable');
    await expect(shown('failed', 'none')).resolves.toBe('accepted');
  });

  it('records the latest attempt at decision time in a status it reached', async () => {
    const atDecision = (row: EvidenceRow['atDecision']) => evidenceOutcome({ shown: ['not_shown'], atDecision: row });
    await expect(atDecision(['no_attempt'])).resolves.toBe('accepted');
    await expect(atDecision(['attempt', ids.missingAttempt, 'pending']))
      .resolves.toContain('must record the latest attempt');

    await admit();
    await start();
    await settle('failed');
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
    await expect(atDecision(['no_attempt'])).resolves.toContain('must record the latest attempt');
    await expect(atDecision(['attempt', ids.initialAttempt, 'failed']))
      .resolves.toContain('must record the latest attempt');
    await expect(atDecision(['attempt', ids.retryAttempt, 'running']))
      .resolves.toContain('must record the latest attempt');
    await expect(atDecision(['attempt', ids.retryAttempt, 'pending'])).resolves.toBe('accepted');
    await expect(atDecision(['unavailable'])).resolves.toBe('accepted');
  });
});

describe('Script Review decision participant in the decision transaction', () => {
  const participant = createDrizzleScriptReviewDecisionParticipant();
  const subject = (viewToken: string | null) => ({
    decisionId: ids.decision,
    submissionId: ids.submission,
    packageRecordId: ids.packageRecord,
    snapshotHash,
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
    await expect(inTransaction((transaction) => participant(transaction, subject(null)))).resolves.toBe('accepted');
    await expect(inTransaction((transaction) => participant(
      transaction,
      subject(mintScriptReviewViewToken(ids.submission, { kind: 'no_attempt' })),
    ))).resolves.toBe('rejected');
    await expect(rowCounts()).resolves.toMatchObject({ evidence: 0 });
  });
});
