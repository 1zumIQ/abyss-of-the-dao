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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  workshopScriptReviewAttemptReason,
  workshopScriptReviewAttemptStatus,
} from './enums';
import {
  jsSafePositiveIntegerCheck,
  sha256Check,
  uuidV7Check,
  versionedObjectEnvelopeCheck,
} from './shared';
import { workshopSubmissions } from './validation';

/**
 * Advisory Script Review analysis of one committed frozen Submission. Each
 * retry is a new row; a settled row and its private R2 report descriptor are
 * immutable history. A pending row also carries its Workflow dispatch lease
 * and the run it acknowledged. The Script Review capability owns the
 * repositories.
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
]);
