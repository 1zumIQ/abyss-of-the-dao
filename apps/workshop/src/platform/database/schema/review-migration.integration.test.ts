import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

const ownerProfileId = '01890d57-02d8-7cc1-98a1-123456789a01';
const reviewerProfileId = '01890d57-02d8-7cc1-98a1-123456789a02';
const alternateReviewerProfileId = '01890d57-02d8-7cc1-98a1-123456789a03';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789a04';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789a05';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789a06';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789a07';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789a08';
const decisionId = '01890d57-02d8-7cc1-98a1-123456789a09';
const auditEventId = '01890d57-02d8-7cc1-98a1-123456789a10';
const releasePublicationId = '01890d57-02d8-7cc1-98a1-123456789a11';
const feedbackId = '01890d57-02d8-7cc1-98a1-123456789a12';
const secondFeedbackId = '01890d57-02d8-7cc1-98a1-123456789a22';
const extraFeedbackId = '01890d57-02d8-7cc1-98a1-123456789a23';
const claimId = '01890d57-02d8-7cc1-98a1-123456789a13';
const nextClaimId = '01890d57-02d8-7cc1-98a1-123456789a14';
const takeoverClaimId = '01890d57-02d8-7cc1-98a1-123456789a20';
const appendedFeedbackId = '01890d57-02d8-7cc1-98a1-123456789a21';
const revisedWorkItemId = '01890d57-02d8-7cc1-98a1-123456789a15';
const secondRevisedWorkItemId = '01890d57-02d8-7cc1-98a1-123456789a16';
const secondPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789a24';
const mismatchedBaseReleaseId = '01890d57-02d8-7cc1-98a1-123456789a25';
const revisedDraftId = '01890d57-02d8-7cc1-98a1-123456789a26';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const snapshotHash = 'b'.repeat(64);
const rulesetManifestHash = 'c'.repeat(64);
const reportHash = 'd'.repeat(64);
const contentHash = 'e'.repeat(64);
const detailsHash = 'f'.repeat(64);
const inputHash = '1'.repeat(64);
const rulesetVersion = 'workshop-v1';
const version = '1.0.0';

let database: PGlite;
let testDatabase: WorkshopPGliteTestDatabase;

const approvedDetails = {
  schemaVersion: 1,
  data: { outcome: 'approved', note: null },
} as const;

const feedback = {
  feedbackId,
  source: 'review',
  code: 'manual_review',
  message: 'Clarify this package description.',
  locator: { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
  relatedLocators: [],
} as const;

const secondFeedback = {
  feedbackId: secondFeedbackId,
  source: 'review',
  code: 'manual_review',
  message: 'Document the dependency rationale.',
  locator: {
    area: 'relations',
    target: { kind: 'relation', relation: 'dependency', targetId: 'daoyuan.core' },
  },
  relatedLocators: [],
} as const;

const rejectedDetails = {
  schemaVersion: 1,
  data: {
    outcome: 'rejected',
    reason: 'The package needs a clearer description.',
    feedback: [feedback, secondFeedback],
  },
} as const;

const emptyRejectedDetails = {
  schemaVersion: 1,
  data: {
    outcome: 'rejected',
    reason: 'The package needs a clearer description.',
    feedback: [],
  },
} as const;

function publicationInput() {
  return {
    schemaVersion: 1,
    data: {
      releasePublicationId,
      approvalDecisionId: decisionId,
      submissionId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      validationRunId,
      rulesetVersion,
      rulesetManifestHash,
      reportHash,
      contentHash,
      packageId,
      version,
    },
  } as const;
}

async function seedAwaitingSubmission(): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    await database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values
        (
          '${ownerProfileId}', 'dsk_v1_${'a'.repeat(64)}', '${publisherId}',
          'owner', 'Owner'
        ),
        (
          '${reviewerProfileId}', 'dsk_v1_${'b'.repeat(64)}',
          'pub_v1_${'b'.repeat(32)}', 'reviewer', 'Reviewer'
        ),
        (
          '${alternateReviewerProfileId}', 'dsk_v1_${'c'.repeat(64)}',
          'pub_v1_${'c'.repeat(32)}', 'alternate', 'Alternate'
        );
      insert into workshop_profile_usage (profile_id)
      values ('${ownerProfileId}'), ('${reviewerProfileId}'), ('${alternateReviewerProfileId}');
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
      ) values (
        '${packageRecordId}', 'mod', 'snow', '${ownerProfileId}',
        '${publisherId}', '${ownerProfileId}'
      );
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, status, created_by_profile_id
      ) values (
        '${workItemId}', '${packageRecordId}', 'awaiting_review', '${ownerProfileId}'
      );
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id, draft_id, revision,
        snapshot_id, snapshot_hash, validation_run_id, ruleset_version,
        ruleset_manifest_hash, report_hash, content_envelope, content_hash,
        payload_bytes, review_queue_summary_envelope, version, submitted_by_profile_id
      ) values (
        '${submissionId}', '${packageRecordId}', '${packageId}', '${workItemId}',
        '01890d57-02d8-7cc1-98a1-123456789a17', 0,
        '${snapshotId}', '${snapshotHash}', '${validationRunId}', '${rulesetVersion}',
        '${rulesetManifestHash}', '${reportHash}', '{"schemaVersion":1,"data":{}}',
        '${contentHash}', 29,
        '{"schemaVersion":1,"data":{"packageId":"${packageId}","packageType":"mod","version":"${version}","displayName":"Snow"}}',
        '${version}', '${ownerProfileId}'
      );
    `);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

async function forceSourceWorkflowRejected(): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    await database.query(`
      update workshop_package_version_workflows
      set status = 'rejected', completed_at = statement_timestamp()
      where work_item_id = $1
    `, [workItemId]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

async function insertDecision(
  outcome: 'approved' | 'rejected',
  details: unknown,
): Promise<void> {
  await database.query(`
    insert into workshop_review_decisions (
      decision_id, submission_id, package_record_id, work_item_id,
      snapshot_id, snapshot_hash, validation_run_id, ruleset_version,
      ruleset_manifest_hash, report_hash, content_hash, package_id, version,
      outcome, reviewer_profile_id, reviewer_effective_role,
      details_envelope, details_hash, audit_event_id
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
      $14::workshop_review_decision_outcome, $15, 'admin', $16::jsonb, $17, $18
    )
  `, [
    decisionId,
    submissionId,
    packageRecordId,
    workItemId,
    snapshotId,
    snapshotHash,
    validationRunId,
    rulesetVersion,
    rulesetManifestHash,
    reportHash,
    contentHash,
    packageId,
    version,
    outcome,
    reviewerProfileId,
    JSON.stringify(details),
    detailsHash,
    auditEventId,
  ]);
}

async function insertAudit(
  outcome: 'approved' | 'rejected',
  details: unknown,
): Promise<void> {
  await database.query(`
    insert into workshop_package_audit_events (
      event_id, package_record_id, event_type, actor_profile_id, details_envelope
    ) values ($1, $2, $3, $4, $5::jsonb)
  `, [
    auditEventId,
    packageRecordId,
    `submission_review_${outcome}`,
    reviewerProfileId,
    JSON.stringify(details),
  ]);
}

async function insertPublication(): Promise<void> {
  await database.query(`
    insert into workshop_release_publications (
      release_publication_id, approval_decision_id, submission_id,
      package_record_id, work_item_id, snapshot_id, snapshot_hash,
      validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
      content_hash, package_id, version, input_envelope, input_hash
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
      $15::jsonb, $16
    )
  `, [
    releasePublicationId,
    decisionId,
    submissionId,
    packageRecordId,
    workItemId,
    snapshotId,
    snapshotHash,
    validationRunId,
    rulesetVersion,
    rulesetManifestHash,
    reportHash,
    contentHash,
    packageId,
    version,
    JSON.stringify(publicationInput()),
    inputHash,
  ]);
}

async function approveSubmission(): Promise<void> {
  await database.exec('begin');
  await insertAudit('approved', approvedDetails);
  await insertDecision('approved', approvedDetails);
  await insertPublication();
  await database.query(`
    update workshop_package_version_workflows
    set status = 'approved', updated_at = statement_timestamp()
    where work_item_id = $1
  `, [workItemId]);
  await database.exec('commit');
}

async function rejectSubmission(): Promise<void> {
  await beginRejectionWithFeedbackRows([
    { ordinal: 0, value: feedback, hash: '2'.repeat(64) },
    { ordinal: 1, value: secondFeedback, hash: '3'.repeat(64) },
  ]);
  await database.exec('commit');
}

async function beginRejectionWithFeedbackRows(
  rows: ReadonlyArray<Readonly<{
    ordinal: number;
    value: typeof feedback | typeof secondFeedback;
    hash: string;
  }>>,
): Promise<void> {
  await database.exec('begin');
  await insertAudit('rejected', rejectedDetails);
  await insertDecision('rejected', rejectedDetails);
  for (const row of rows) {
    await database.query(`
      insert into workshop_review_feedback (
        feedback_id, review_decision_id, ordinal, feedback_envelope, feedback_hash
      ) values ($1, $2, $3, $4::jsonb, $5)
    `, [
      row.value.feedbackId,
      decisionId,
      row.ordinal,
      JSON.stringify({ schemaVersion: 1, data: row.value }),
      row.hash,
    ]);
  }
  await database.query(`
    update workshop_package_version_workflows
    set status = 'rejected', completed_at = statement_timestamp(),
        updated_at = statement_timestamp()
    where work_item_id = $1
  `, [workItemId]);
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await seedAwaitingSubmission();
});

afterEach(async () => {
  await testDatabase?.close();
});

describe('Workshop review decision migration', () => {
  it('commits an approval, audit, workflow state, and pending publication atomically', async () => {
    await approveSubmission();

    const facts = await database.query<{
      outcome: string;
      status: string;
      publication_status: string;
      event_type: string;
    }>(`
      select decision.outcome, workflow.status,
             publication.status as publication_status, audit.event_type
      from workshop_review_decisions as decision
      join workshop_package_version_workflows as workflow
        on workflow.work_item_id = decision.work_item_id
      join workshop_release_publications as publication
        on publication.approval_decision_id = decision.decision_id
      join workshop_package_audit_events as audit
        on audit.event_id = decision.audit_event_id
      where decision.decision_id = $1
    `, [decisionId]);
    expect(facts.rows).toEqual([{
      outcome: 'approved',
      status: 'approved',
      publication_status: 'pending',
      event_type: 'submission_review_approved',
    }]);
  });

  it('rolls back every incomplete approval or review workflow terminal state', async () => {
    await database.exec('begin');
    await insertAudit('approved', approvedDetails);
    await insertDecision('approved', approvedDetails);
    await expect(database.exec('commit')).rejects.toThrow();
    await database.exec('rollback');

    const decisions = await database.query<{ count: number }>(`
      select count(*)::int as count from workshop_review_decisions
    `);
    expect(decisions.rows).toEqual([{ count: 0 }]);

    await database.exec('begin');
    await database.query(`
      update workshop_package_version_workflows
      set status = 'approved', updated_at = statement_timestamp()
      where work_item_id = $1
    `, [workItemId]);
    await expect(database.exec('commit')).rejects.toThrow(
      'matching immutable decision',
    );
    await database.exec('rollback');
  });

  it('persists a rejection and its ordered feedback without a publication', async () => {
    await rejectSubmission();

    const result = await database.query<{
      outcome: string;
      status: string;
      completed: boolean;
      feedback_count: number;
      publication_count: number;
    }>(`
      select decision.outcome, workflow.status,
             workflow.completed_at is not null as completed,
             (select count(*)::int from workshop_review_feedback
               where review_decision_id = decision.decision_id) as feedback_count,
             (select count(*)::int from workshop_release_publications
               where approval_decision_id = decision.decision_id) as publication_count
      from workshop_review_decisions as decision
      join workshop_package_version_workflows as workflow
        on workflow.work_item_id = decision.work_item_id
      where decision.decision_id = $1
    `, [decisionId]);
    expect(result.rows).toEqual([{
      outcome: 'rejected',
      status: 'rejected',
      completed: true,
      feedback_count: 2,
      publication_count: 0,
    }]);
    const orderedFeedback = await database.query<{
      ordinal: number;
      feedback_id: string;
    }>(`
      select ordinal, feedback_id
      from workshop_review_feedback
      where review_decision_id = $1
      order by ordinal
    `, [decisionId]);
    expect(orderedFeedback.rows).toEqual([
      { ordinal: 0, feedback_id: feedbackId },
      { ordinal: 1, feedback_id: secondFeedbackId },
    ]);
    await expect(database.query(`
      update workshop_review_feedback set ordinal = 1 where feedback_id = $1
    `, [feedbackId])).rejects.toThrow('review feedback is immutable');
    await expect(database.query(`
      delete from workshop_review_feedback where feedback_id = $1
    `, [feedbackId])).rejects.toThrow('review feedback is immutable');
  });

  it.each([
    {
      name: 'swapped',
      rows: [
        { ordinal: 0, value: secondFeedback, hash: '2'.repeat(64) },
        { ordinal: 1, value: feedback, hash: '3'.repeat(64) },
      ],
    },
    {
      name: 'gapped',
      rows: [
        { ordinal: 0, value: feedback, hash: '2'.repeat(64) },
        { ordinal: 2, value: secondFeedback, hash: '3'.repeat(64) },
      ],
    },
    {
      name: 'missing',
      rows: [{ ordinal: 0, value: feedback, hash: '2'.repeat(64) }],
    },
  ])('rejects a $name frozen feedback projection', async ({ rows }) => {
    await beginRejectionWithFeedbackRows(rows);
    await expect(database.exec('commit')).rejects.toThrow(/ordered feedback|cannot be appended/u);
    await database.exec('rollback');
  });

  it('rejects an extra frozen feedback row', async () => {
    const extraFeedback = { ...feedback, feedbackId: extraFeedbackId };
    await database.exec('begin');
    await insertAudit('rejected', rejectedDetails);
    await insertDecision('rejected', rejectedDetails);
    for (const [ordinal, value] of [feedback, secondFeedback, extraFeedback].entries()) {
      await database.query(`
        insert into workshop_review_feedback (
          feedback_id, review_decision_id, ordinal, feedback_envelope, feedback_hash
        ) values ($1, $2, $3, $4::jsonb, $5)
      `, [
        value.feedbackId,
        decisionId,
        ordinal,
        JSON.stringify({ schemaVersion: 1, data: value }),
        `${ordinal + 4}`.repeat(64),
      ]);
    }
    await database.query(`
      update workshop_package_version_workflows
      set status = 'rejected', completed_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where work_item_id = $1
    `, [workItemId]);
    await expect(database.exec('commit')).rejects.toThrow(/ordered feedback|cannot be appended/u);
    await database.exec('rollback');
  });

  it('rejects feedback appended after an immutable rejection has committed', async () => {
    await database.exec('begin');
    await insertAudit('rejected', emptyRejectedDetails);
    await insertDecision('rejected', emptyRejectedDetails);
    await database.query(`
      update workshop_package_version_workflows
      set status = 'rejected', completed_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where work_item_id = $1
    `, [workItemId]);
    await database.exec('commit');

    const appendedFeedback = { ...feedback, feedbackId: appendedFeedbackId };
    await expect(database.query(`
      insert into workshop_review_feedback (
        feedback_id, review_decision_id, ordinal, feedback_envelope, feedback_hash
      ) values ($1, $2, 0, $3::jsonb, $4)
    `, [
      appendedFeedbackId,
      decisionId,
      JSON.stringify({ schemaVersion: 1, data: appendedFeedback }),
      '3'.repeat(64),
    ])).rejects.toThrow('cannot be appended after its decision');
    const remaining = await database.query<{ count: number }>(`
      select count(*)::int as count
      from workshop_review_feedback
      where review_decision_id = $1
    `, [decisionId]);
    expect(remaining.rows).toEqual([{ count: 0 }]);
  });

  it('rejects mixed lineage and a publication for a rejected decision', async () => {
    await database.exec('begin');
    await insertAudit('approved', approvedDetails);
    await insertDecision('approved', approvedDetails);
    await expect(database.query(`
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, work_item_id, snapshot_id, snapshot_hash,
        validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, input_envelope, input_hash
      ) select
        $1, $2, submission_id, package_record_id, work_item_id, snapshot_id,
        $3, validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, $4::jsonb, $5
      from workshop_submissions where submission_id = $6
    `, [
      releasePublicationId,
      decisionId,
      '9'.repeat(64),
      JSON.stringify(publicationInput()),
      inputHash,
      submissionId,
    ])).rejects.toThrow();
    await database.exec('rollback');

    await rejectSubmission();
    await expect(database.query(`
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, work_item_id, snapshot_id, snapshot_hash,
        validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, input_envelope, input_hash
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
        $15::jsonb, $16
      )
    `, [
      releasePublicationId,
      decisionId,
      submissionId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      validationRunId,
      rulesetVersion,
      rulesetManifestHash,
      reportHash,
      contentHash,
      packageId,
      version,
      JSON.stringify(publicationInput()),
      inputHash,
    ])).rejects.toThrow();
  });

  it('fails closed on incomplete decision and publication envelopes', async () => {
    await expect(database.query(`
      insert into workshop_review_decisions (
        decision_id, submission_id, package_record_id, work_item_id,
        snapshot_id, snapshot_hash, validation_run_id, ruleset_version,
        ruleset_manifest_hash, report_hash, content_hash, package_id, version,
        outcome, reviewer_profile_id, reviewer_effective_role,
        details_envelope, details_hash, audit_event_id
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
        'rejected', $14, 'admin', '{}'::jsonb, $15, $16
      )
    `, [
      decisionId,
      submissionId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      validationRunId,
      rulesetVersion,
      rulesetManifestHash,
      reportHash,
      contentHash,
      packageId,
      version,
      reviewerProfileId,
      detailsHash,
      auditEventId,
    ])).rejects.toThrow('workshop_review_decisions_details_envelope');

    await expect(database.query(`
      insert into workshop_review_decisions (
        decision_id, submission_id, package_record_id, work_item_id,
        snapshot_id, snapshot_hash, validation_run_id, ruleset_version,
        ruleset_manifest_hash, report_hash, content_hash, package_id, version,
        outcome, reviewer_profile_id, reviewer_effective_role,
        details_envelope, details_hash, audit_event_id
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
        'approved', $14, 'admin',
        '{"schemaVersion":1,"data":{"outcome":"approved"}}'::jsonb,
        $15, $16
      )
    `, [
      decisionId,
      submissionId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      validationRunId,
      rulesetVersion,
      rulesetManifestHash,
      reportHash,
      contentHash,
      packageId,
      version,
      reviewerProfileId,
      detailsHash,
      auditEventId,
    ])).rejects.toThrow('workshop_review_decisions_details_envelope');

    await database.exec('begin');
    await insertAudit('approved', approvedDetails);
    await insertDecision('approved', approvedDetails);
    await expect(database.query(`
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, work_item_id, snapshot_id, snapshot_hash,
        validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, input_envelope, input_hash
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
        '{"schemaVersion":1,"data":{}}'::jsonb, $15
      )
    `, [
      releasePublicationId,
      decisionId,
      submissionId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      validationRunId,
      rulesetVersion,
      rulesetManifestHash,
      reportHash,
      contentHash,
      packageId,
      version,
      inputHash,
    ])).rejects.toThrow('workshop_release_publications_input_envelope');
    await database.exec('rollback');
  });

  it('keeps decisions, feedback, publications, and their audit immutable', async () => {
    await approveSubmission();
    await expect(database.query(`
      update workshop_review_decisions set details_hash = $2 where decision_id = $1
    `, [decisionId, '3'.repeat(64)])).rejects.toThrow('review decisions are immutable');
    await expect(database.query(`
      delete from workshop_review_decisions where decision_id = $1
    `, [decisionId])).rejects.toThrow('review decisions are immutable');
    await expect(database.query(`
      update workshop_release_publications set input_hash = $2
      where release_publication_id = $1
    `, [releasePublicationId, '4'.repeat(64)])).rejects.toThrow(
      'identity and frozen build plan are immutable',
    );
    await expect(database.query(`
      delete from workshop_release_publications where release_publication_id = $1
    `, [releasePublicationId])).rejects.toThrow(
      'release publications can only be deleted with an unpublished package root',
    );
    await expect(database.query(`
      update workshop_package_audit_events
      set event_type = 'rewritten'
      where event_id = $1
    `, [auditEventId])).rejects.toThrow(
      'Workshop package audit event history is immutable',
    );
    await expect(database.query(`
      delete from workshop_package_audit_events where event_id = $1
    `, [auditEventId])).rejects.toThrow(
      'Workshop package audit event history is immutable',
    );
  });

  it('enforces idempotency keys and keeps legacy publications non-executable', async () => {
    await approveSubmission();
    await expect(database.query(`
      insert into workshop_review_decisions
      select '01890d57-02d8-7cc1-98a1-123456789a18', submission_id,
        package_record_id, work_item_id, snapshot_id, snapshot_hash,
        validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, outcome, reviewer_profile_id,
        reviewer_effective_role, details_envelope, details_hash,
        '01890d57-02d8-7cc1-98a1-123456789a19', decided_at
      from workshop_review_decisions where decision_id = $1
    `, [decisionId])).rejects.toThrow('workshop_review_decisions_submission_unique');

    const legacyPublication = await database.query<{
      execution_schema_version: number | null;
      planned_release_id: string | null;
    }>(`
      select execution_schema_version, planned_release_id
      from workshop_release_publications
      where release_publication_id = $1
    `, [releasePublicationId]);
    expect(legacyPublication.rows).toEqual([{
      execution_schema_version: null,
      planned_release_id: null,
    }]);
    await expect(database.query(`
      update workshop_release_publications
      set status = 'running', updated_at = statement_timestamp() + interval '1 millisecond'
      where release_publication_id = $1
    `, [releasePublicationId])).rejects.toThrow(
      'Legacy unconfigured Workshop publications cannot execute',
    );
  });

  it('supports advisory claim renewal, expired takeover, and release', async () => {
    await database.query(`
      insert into workshop_submission_review_claims (
        submission_id, claim_id, package_record_id, work_item_id, snapshot_id,
        snapshot_hash, package_id, version, claimed_by_profile_id,
        claimed_at, expires_at, updated_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9,
        statement_timestamp(), statement_timestamp() + interval '5 minutes',
        statement_timestamp()
      )
    `, [
      submissionId,
      claimId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      packageId,
      version,
      reviewerProfileId,
    ]);
    await database.query(`
      update workshop_submission_review_claims
      set claim_id = $2, claim_generation = 2,
          claimed_at = statement_timestamp(),
          expires_at = statement_timestamp() + interval '5 minutes',
          updated_at = statement_timestamp()
      where submission_id = $1 and claim_id = $3 and claim_generation = 1
    `, [submissionId, nextClaimId, claimId]);
    const staleRelease = await database.query(`
      delete from workshop_submission_review_claims
      where submission_id = $1 and claim_id = $2 and claim_generation = 1
      returning submission_id
    `, [submissionId, claimId]);
    expect(staleRelease.rows).toEqual([]);
    await expect(database.query(`
      update workshop_submission_review_claims
      set claim_id = $2, claim_generation = 3, claimed_by_profile_id = $3,
          claimed_at = statement_timestamp(),
          expires_at = statement_timestamp() + interval '5 minutes',
          updated_at = statement_timestamp()
      where submission_id = $1
    `, [submissionId, takeoverClaimId, alternateReviewerProfileId])).rejects.toThrow(
      'only be renewed by their reviewer',
    );
    await database.query(`
      delete from workshop_submission_review_claims where submission_id = $1
    `, [submissionId]);

    await database.query(`
      insert into workshop_submission_review_claims (
        submission_id, claim_id, package_record_id, work_item_id, snapshot_id,
        snapshot_hash, package_id, version, claimed_by_profile_id,
        claimed_at, expires_at, updated_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9,
        statement_timestamp() - interval '500 milliseconds',
        statement_timestamp() - interval '100 milliseconds',
        statement_timestamp() - interval '500 milliseconds'
      )
    `, [
      submissionId,
      claimId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      packageId,
      version,
      reviewerProfileId,
    ]);
    await database.query(`
      update workshop_submission_review_claims
      set claim_id = $2, claim_generation = 2, claimed_by_profile_id = $3,
          claimed_at = statement_timestamp(),
          expires_at = statement_timestamp() + interval '5 minutes',
          updated_at = statement_timestamp()
      where submission_id = $1
    `, [submissionId, takeoverClaimId, alternateReviewerProfileId]);
    const claimed = await database.query<{
      claim_id: string;
      claim_generation: number;
      claimed_by_profile_id: string;
    }>(`
      select claim_id, claim_generation, claimed_by_profile_id
      from workshop_submission_review_claims where submission_id = $1
    `, [submissionId]);
    expect(claimed.rows).toEqual([{
      claim_id: takeoverClaimId,
      claim_generation: 2,
      claimed_by_profile_id: alternateReviewerProfileId,
    }]);
    await database.query(`
      delete from workshop_submission_review_claims
      where submission_id = $1 and claim_id = $2 and claim_generation = 2
    `, [submissionId, takeoverClaimId]);
    const released = await database.query<{ count: number }>(`
      select count(*)::int as count from workshop_submission_review_claims
    `);
    expect(released.rows).toEqual([{ count: 0 }]);
  });

  it('rejects advisory claims with mismatched submission lineage', async () => {
    const insertClaim = (mismatchedWorkItemId: string, mismatchedSnapshotId: string) => (
      database.query(`
        insert into workshop_submission_review_claims (
          submission_id, claim_id, package_record_id, work_item_id, snapshot_id,
          snapshot_hash, package_id, version, claimed_by_profile_id,
          claimed_at, expires_at, updated_at
        ) values (
          $1, $2, $3, $4, $5, $6, $7, $8, $9,
          statement_timestamp(), statement_timestamp() + interval '5 minutes',
          statement_timestamp()
        )
      `, [
        submissionId,
        claimId,
        packageRecordId,
        mismatchedWorkItemId,
        mismatchedSnapshotId,
        snapshotHash,
        packageId,
        version,
        reviewerProfileId,
      ])
    );

    await expect(insertClaim(revisedWorkItemId, snapshotId)).rejects.toThrow(
      'Workshop review claim does not bind an awaiting submission',
    );
    await expect(insertClaim(workItemId, revisedDraftId)).rejects.toThrow(
      'Workshop review claim does not bind an awaiting submission',
    );
  });

  it('allows exactly one revision from a rejected submission in the same package', async () => {
    await rejectSubmission();
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, revised_from_submission_id, created_by_profile_id
      ) values ($1, $2, $3, $4)
    `, [revisedWorkItemId, packageRecordId, submissionId, ownerProfileId]);
    await expect(database.query(`
      delete from workshop_package_version_workflows where work_item_id = $1
    `, [revisedWorkItemId])).rejects.toThrow(
      'can only be deleted with their package root',
    );
    await database.exec('set session_replication_role = replica');
    try {
      await database.query(`
        update workshop_package_version_workflows
        set status = 'rejected', completed_at = statement_timestamp()
        where work_item_id = $1
      `, [revisedWorkItemId]);
    } finally {
      await database.exec('set session_replication_role = origin');
    }
    await expect(database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, revised_from_submission_id, created_by_profile_id
      ) values ($1, $2, $3, $4)
    `, [
      secondRevisedWorkItemId,
      packageRecordId,
      submissionId,
      ownerProfileId,
    ])).rejects.toThrow('workshop_package_version_workflows_revised_submission_unique');
  });

  it('rejects a revised lineage that crosses package aggregates', async () => {
    await rejectSubmission();
    await database.exec(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
      ) values (
        '${secondPackageRecordId}', 'mod', 'other', '${ownerProfileId}',
        '${publisherId}', '${ownerProfileId}'
      )
    `);
    await expect(database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, revised_from_submission_id, created_by_profile_id
      ) values ($1, $2, $3, $4)
    `, [
      revisedWorkItemId,
      secondPackageRecordId,
      submissionId,
      ownerProfileId,
    ])).rejects.toThrow('workshop_package_version_workflows_revised_submission_fk');
  });

  it('rejects a revised lineage whose source has no review decision', async () => {
    await forceSourceWorkflowRejected();
    await expect(database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, revised_from_submission_id, created_by_profile_id
      ) values ($1, $2, $3, $4)
    `, [revisedWorkItemId, packageRecordId, submissionId, ownerProfileId])).rejects.toThrow(
      'must derive from one rejected submission',
    );
  });

  it('rejects a revised lineage whose decision is not rejected', async () => {
    await approveSubmission();
    await forceSourceWorkflowRejected();
    await expect(database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, revised_from_submission_id, created_by_profile_id
      ) values ($1, $2, $3, $4)
    `, [revisedWorkItemId, packageRecordId, submissionId, ownerProfileId])).rejects.toThrow(
      'must derive from one rejected submission',
    );
  });

  it('keeps revised lineage bases closed until release facts exist', async () => {
    await rejectSubmission();
    await expect(database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, base_release_id,
        revised_from_submission_id, created_by_profile_id
      ) values ($1, $2, $3, $4, $5)
    `, [
      revisedWorkItemId,
      packageRecordId,
      mismatchedBaseReleaseId,
      submissionId,
      ownerProfileId,
    ])).rejects.toThrow('workshop_package_version_workflows_base_release_fk');
  });

  it('preserves immutable review facts while allowing package-root cascade deletion', async () => {
    await database.query(`
      insert into workshop_submission_review_claims (
        submission_id, claim_id, package_record_id, work_item_id, snapshot_id,
        snapshot_hash, package_id, version, claimed_by_profile_id,
        claimed_at, expires_at, updated_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9,
        statement_timestamp(), statement_timestamp() + interval '5 minutes',
        statement_timestamp()
      )
    `, [
      submissionId,
      claimId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      packageId,
      version,
      reviewerProfileId,
    ]);
    await approveSubmission();
    await database.query('delete from workshop_packages where package_record_id = $1', [
      packageRecordId,
    ]);
    const counts = await database.query<{
      decisions: number;
      publications: number;
      audits: number;
      submissions: number;
      claims: number;
    }>(`
      select
        (select count(*)::int from workshop_review_decisions) as decisions,
        (select count(*)::int from workshop_release_publications) as publications,
        (select count(*)::int from workshop_package_audit_events) as audits,
        (select count(*)::int from workshop_submissions) as submissions,
        (select count(*)::int from workshop_submission_review_claims) as claims
    `);
    expect(counts.rows).toEqual([{
      decisions: 0,
      publications: 0,
      audits: 0,
      submissions: 0,
      claims: 0,
    }]);
  });

  it('cascades rejected feedback together with its revised workflow and draft', async () => {
    await rejectSubmission();
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, revised_from_submission_id, created_by_profile_id
      ) values ($1, $2, $3, $4)
    `, [revisedWorkItemId, packageRecordId, submissionId, ownerProfileId]);
    await database.query(`
      insert into workshop_authoring_drafts (
        draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
        created_by_profile_id, updated_by_profile_id
      ) values ($1, $2, $3::jsonb, $4, 29, $5, $5)
    `, [
      revisedDraftId,
      revisedWorkItemId,
      JSON.stringify({ schemaVersion: 1, data: {} }),
      '4'.repeat(64),
      ownerProfileId,
    ]);

    await database.query('delete from workshop_packages where package_record_id = $1', [
      packageRecordId,
    ]);
    const counts = await database.query<{
      decisions: number;
      feedback: number;
      workflows: number;
      drafts: number;
      submissions: number;
      audits: number;
    }>(`
      select
        (select count(*)::int from workshop_review_decisions) as decisions,
        (select count(*)::int from workshop_review_feedback) as feedback,
        (select count(*)::int from workshop_package_version_workflows) as workflows,
        (select count(*)::int from workshop_authoring_drafts) as drafts,
        (select count(*)::int from workshop_submissions) as submissions,
        (select count(*)::int from workshop_package_audit_events) as audits
    `);
    expect(counts.rows).toEqual([{
      decisions: 0,
      feedback: 0,
      workflows: 0,
      drafts: 0,
      submissions: 0,
      audits: 0,
    }]);
  });
});
