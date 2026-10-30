import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  workshopScriptReviewAttemptReason,
  workshopScriptReviewAttemptStatus,
  workshopScriptReviewEvidenceKind,
  workshopScriptReviewReportCleanupState,
  workshopScriptReviewReportShown,
} from './enums';
import { workshopPublisherProfiles } from './profiles';
import { workshopReviewDecisions } from './review';
import {
  jsSafePositiveIntegerCheck,
  sha256Check,
  uuidV7Check,
  versionedObjectEnvelopeCheck,
} from './shared';
import { workshopSubmissions } from './validation';

/**
 * Advisory Script Review analysis of one committed frozen Submission. Each
 * retry is a new row, recording the administrator who started it and the
 * tool stages they chose to bypass; a settled row and its private R2 report
 * descriptor are immutable history. A pending row also carries its Workflow
 * dispatch lease and the run it acknowledged. The Script Review capability
 * owns the repositories.
 */
export const workshopScriptReviewAttempts = pgTable('workshop_script_review_attempts', {
  attemptId: uuid('attempt_id').primaryKey(),
  submissionId: uuid('submission_id').notNull(),
  packageRecordId: uuid('package_record_id').notNull(),
  snapshotHash: text('snapshot_hash').notNull(),
  reason: workshopScriptReviewAttemptReason('reason').notNull(),
  status: workshopScriptReviewAttemptStatus('status').notNull().default('pending'),
  reviewConfigurationId: text('review_configuration_id').notNull(),
  agentBypassThreshold: doublePrecision('agent_bypass_threshold').notNull(),
  reportPathname: text('report_pathname'),
  reportSha256: text('report_sha256'),
  reportByteLength: bigint('report_byte_length', { mode: 'number' }),
  reportEtag: text('report_etag'),
  failureEnvelope: jsonb('failure_envelope').$type<unknown>(),
  failureHash: text('failure_hash'),
  // Retries admitted before administrators started them record neither.
  initiatedByProfileId: uuid('initiated_by_profile_id'),
  bypassedToolStages: text('bypassed_tool_stages').array(),
  workflowRunId: text('workflow_run_id'),
  dispatchAttemptCount: integer('dispatch_attempt_count').notNull().default(0),
  dispatchLeaseToken: uuid('dispatch_lease_token'),
  dispatchLeaseExpiresAt: timestamp('dispatch_lease_expires_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
  settledAt: timestamp('settled_at', { withTimezone: true, mode: 'date' }),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  foreignKey({
    name: 'workshop_script_review_attempts_submission_fk',
    columns: [table.submissionId, table.packageRecordId],
    foreignColumns: [workshopSubmissions.submissionId, workshopSubmissions.packageRecordId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_script_review_attempts_initiator_fk',
    columns: [table.initiatedByProfileId],
    foreignColumns: [workshopPublisherProfiles.profileId],
  }).onDelete('restrict'),
  check('workshop_script_review_attempts_id_v7', uuidV7Check(table.attemptId)),
  check('workshop_script_review_attempts_snapshot_hash', sha256Check(table.snapshotHash)),
  check(
    'workshop_script_review_attempts_review_configuration_id',
    sql`char_length(${table.reviewConfigurationId}) between 1 and 128
      and ${table.reviewConfigurationId} ~ '^[a-z0-9][a-z0-9._-]*$'`,
  ),
  check(
    'workshop_script_review_attempts_agent_bypass_threshold',
    sql`${table.agentBypassThreshold} between 0 and 1`,
  ),
  check(
    'workshop_script_review_attempts_report_shape',
    sql`((${table.reportPathname} is null) = (${table.reportSha256} is null)
      and (${table.reportPathname} is null) = (${table.reportByteLength} is null)
      and (${table.reportPathname} is null) = (${table.reportEtag} is null)
      and (${table.reportPathname} is null or (
        ${table.reportPathname} = 'packages/' || ${table.packageRecordId}::text
          || '/submissions/' || ${table.submissionId}::text
          || '/script-review/' || ${table.attemptId}::text || '/report.json'
        and ${sha256Check(table.reportSha256)}
        and ${jsSafePositiveIntegerCheck(table.reportByteLength)}
        and char_length(${table.reportEtag}) between 1 and 1024
      ))) is true`,
  ),
  check(
    'workshop_script_review_attempts_failure_shape',
    sql`((${table.failureEnvelope} is null) = (${table.failureHash} is null)
      and (${table.failureHash} is null or ${sha256Check(table.failureHash)})
      and (${table.failureEnvelope} is null or (
        ${versionedObjectEnvelopeCheck(table.failureEnvelope)}
        and ${table.failureEnvelope} ->> 'schemaVersion' = '1'
      ))) is true`,
  ),
  check(
    'workshop_script_review_attempts_status_shape',
    sql`((${table.status} = 'pending'
        and ${table.startedAt} is null and ${table.settledAt} is null
        and ${table.reportPathname} is null and ${table.failureEnvelope} is null)
      or (${table.status} = 'running'
        and ${table.startedAt} is not null and ${table.settledAt} is null
        and ${table.reportPathname} is null and ${table.failureEnvelope} is null)
      or (${table.status} = 'completed'
        and ${table.startedAt} is not null and ${table.settledAt} is not null
        and ${table.reportPathname} is not null and ${table.failureEnvelope} is null)
      or (${table.status} = 'failed'
        and ${table.settledAt} is not null and ${table.failureEnvelope} is not null)
    ) is true`,
  ),
  check(
    'workshop_script_review_attempts_dispatch_shape',
    sql`(${table.dispatchAttemptCount} >= 0
      and (${table.dispatchLeaseToken} is null) = (${table.dispatchLeaseExpiresAt} is null)
      and (${table.dispatchLeaseToken} is null or ${uuidV7Check(table.dispatchLeaseToken)})
      and (${table.workflowRunId} is null or (
        char_length(${table.workflowRunId}) between 1 and 512
        and ${table.workflowRunId} = btrim(${table.workflowRunId})
      ))
      and (${table.dispatchLeaseToken} is null
        or (${table.status} = 'pending' and ${table.workflowRunId} is null))) is true`,
  ),
  check(
    'workshop_script_review_attempts_initiation_shape',
    sql`((${table.reason} = 'initial'
        and ${table.initiatedByProfileId} is null and ${table.bypassedToolStages} is null)
      or (${table.reason} = 'retry'
        and (${table.initiatedByProfileId} is null) = (${table.bypassedToolStages} is null))
    ) is true`,
  ),
  check(
    'workshop_script_review_attempts_bypassed_tool_stages',
    sql`(${table.bypassedToolStages} is null or (
      ${table.bypassedToolStages} <@ array['original_scan', 'deobfuscation', 'derived_scan']::text[]
      and cardinality(${table.bypassedToolStages}) <= 3
    )) is true`,
  ),
  check(
    'workshop_script_review_attempts_timestamps',
    sql`(${table.updatedAt} >= ${table.createdAt}
      and (${table.startedAt} is null or ${table.startedAt} >= ${table.createdAt})
      and (${table.settledAt} is null
        or ${table.settledAt} >= coalesce(${table.startedAt}, ${table.createdAt}))) is true`,
  ),
  uniqueIndex('workshop_script_review_attempts_initial_unique')
    .on(table.submissionId)
    .where(sql`${table.reason} = 'initial'`),
  uniqueIndex('workshop_script_review_attempts_workflow_run_unique')
    .on(table.workflowRunId)
    .where(sql`${table.workflowRunId} is not null`),
  uniqueIndex('workshop_script_review_attempts_active_unique')
    .on(table.submissionId)
    .where(sql`${table.status} in ('pending', 'running')`),
  index('workshop_script_review_attempts_submission_created_idx')
    .on(table.submissionId, table.createdAt, table.attemptId),
  // The target of decision evidence, which names attempts of its own submission.
  unique('workshop_script_review_attempts_attempt_submission_unique')
    .on(table.attemptId, table.submissionId),
]);

/**
 * What the human reviewer was shown of a submission's advisory analysis when
 * they decided it, and its latest attempt at that moment, recorded in the
 * decision's transaction. Each row is immutable history that leaves with its
 * submission; the Script Review capability owns the repositories.
 */
export const workshopScriptReviewDecisionEvidence = pgTable('workshop_script_review_decision_evidence', {
  decisionId: uuid('decision_id').primaryKey(),
  submissionId: uuid('submission_id').notNull(),
  packageRecordId: uuid('package_record_id').notNull(),
  shownKind: workshopScriptReviewEvidenceKind('shown_kind').notNull(),
  shownAttemptId: uuid('shown_attempt_id'),
  shownStatus: workshopScriptReviewAttemptStatus('shown_status'),
  shownReport: workshopScriptReviewReportShown('shown_report'),
  atDecisionKind: workshopScriptReviewEvidenceKind('at_decision_kind').notNull(),
  atDecisionAttemptId: uuid('at_decision_attempt_id'),
  atDecisionStatus: workshopScriptReviewAttemptStatus('at_decision_status'),
  recordedAt: timestamp('recorded_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  foreignKey({
    name: 'workshop_script_review_decision_evidence_decision_fk',
    columns: [table.decisionId],
    foreignColumns: [workshopReviewDecisions.decisionId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_script_review_decision_evidence_submission_fk',
    columns: [table.submissionId, table.packageRecordId],
    foreignColumns: [workshopSubmissions.submissionId, workshopSubmissions.packageRecordId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_script_review_decision_evidence_shown_attempt_fk',
    columns: [table.shownAttemptId, table.submissionId],
    foreignColumns: [workshopScriptReviewAttempts.attemptId, workshopScriptReviewAttempts.submissionId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_script_review_decision_evidence_at_decision_fk',
    columns: [table.atDecisionAttemptId, table.submissionId],
    foreignColumns: [workshopScriptReviewAttempts.attemptId, workshopScriptReviewAttempts.submissionId],
  }).onDelete('cascade'),
  check('workshop_script_review_decision_evidence_id_v7', uuidV7Check(table.decisionId)),
  check(
    'workshop_script_review_decision_evidence_shown_shape',
    sql`((${table.shownKind} = 'attempt') = (${table.shownAttemptId} is not null)
      and (${table.shownKind} = 'attempt') = (${table.shownStatus} is not null)
      and (${table.shownKind} = 'attempt') = (${table.shownReport} is not null)) is true`,
  ),
  check(
    'workshop_script_review_decision_evidence_shown_report',
    sql`(${table.shownStatus} is null
      or (${table.shownStatus} in ('pending', 'running') and ${table.shownReport} = 'none')
      or (${table.shownStatus} = 'completed' and ${table.shownReport} in ('present', 'unavailable'))
      or ${table.shownStatus} = 'failed') is true`,
  ),
  check(
    'workshop_script_review_decision_evidence_at_decision_shape',
    sql`(${table.atDecisionKind} <> 'not_shown'
      and (${table.atDecisionKind} = 'attempt') = (${table.atDecisionAttemptId} is not null)
      and (${table.atDecisionKind} = 'attempt') = (${table.atDecisionStatus} is not null)) is true`,
  ),
  uniqueIndex('workshop_script_review_decision_evidence_submission_unique')
    .on(table.submissionId),
]);

/**
 * Report objects whose attempts left with an unpublished package's deletion.
 * The deletion copies each recorded report descriptor here in its own
 * transaction, before the cascade, and the report cleanup lane deletes exactly
 * that object. Rows keep no foreign key so they outlive the cascade, and
 * settled rows are retained evidence. The Script Review capability owns the
 * repositories.
 */
export const workshopScriptReviewReportCleanups = pgTable('workshop_script_review_report_cleanups', {
  attemptId: uuid('attempt_id').primaryKey(),
  submissionId: uuid('submission_id').notNull(),
  packageRecordId: uuid('package_record_id').notNull(),
  reportPathname: text('report_pathname').notNull(),
  reportSha256: text('report_sha256').notNull(),
  reportByteLength: bigint('report_byte_length', { mode: 'number' }).notNull(),
  reportEtag: text('report_etag').notNull(),
  state: workshopScriptReviewReportCleanupState('state').notNull().default('pending'),
  failureCount: integer('failure_count').notNull().default(0),
  failureCode: text('failure_code'),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }),
  settledAt: timestamp('settled_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check('workshop_script_review_report_cleanups_attempt_id_v7', uuidV7Check(table.attemptId)),
  check('workshop_script_review_report_cleanups_submission_id_v7', uuidV7Check(table.submissionId)),
  check('workshop_script_review_report_cleanups_package_record_id_v7', uuidV7Check(table.packageRecordId)),
  check(
    'workshop_script_review_report_cleanups_report_shape',
    sql`(${table.reportPathname} = 'packages/' || ${table.packageRecordId}::text
        || '/submissions/' || ${table.submissionId}::text
        || '/script-review/' || ${table.attemptId}::text || '/report.json'
      and ${sha256Check(table.reportSha256)}
      and ${jsSafePositiveIntegerCheck(table.reportByteLength)}
      and char_length(${table.reportEtag}) between 1 and 1024) is true`,
  ),
  check(
    'workshop_script_review_report_cleanups_failure_shape',
    sql`(${table.failureCount} >= 0
      and (${table.failureCode} is null or ${table.failureCode} ~ '^[A-Z][A-Z0-9_]{0,63}$')) is true`,
  ),
  check(
    'workshop_script_review_report_cleanups_state_shape',
    sql`((${table.state} = 'pending'
        and ${table.nextAttemptAt} is not null and ${table.settledAt} is null
        and (${table.failureCode} is null) = (${table.failureCount} = 0))
      or (${table.state} = 'deleted'
        and ${table.nextAttemptAt} is null and ${table.settledAt} is not null
        and ${table.failureCode} is null)
      or (${table.state} = 'blocked'
        and ${table.nextAttemptAt} is null and ${table.settledAt} is not null
        and ${table.failureCode} is not null)) is true`,
  ),
  check(
    'workshop_script_review_report_cleanups_timestamps',
    sql`(${table.updatedAt} >= ${table.createdAt}
      and (${table.settledAt} is null or ${table.settledAt} >= ${table.createdAt})) is true`,
  ),
  index('workshop_script_review_report_cleanups_package_idx')
    .on(table.packageRecordId, table.attemptId),
  index('workshop_script_review_report_cleanups_pending_idx')
    .on(table.nextAttemptAt, table.attemptId)
    .where(sql`${table.state} = 'pending'`),
]);
