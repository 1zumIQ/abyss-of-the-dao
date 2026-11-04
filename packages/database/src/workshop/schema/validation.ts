import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  type PgTableExtraConfigValue,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  workshopAuthoringDrafts,
  workshopPackageVersionWorkflows,
} from './authoring';
import { workshopPrivateImageObjects } from './blobs';
import {
  workshopPrivateResourceKind,
  workshopValidationRunStatus,
} from './enums';
import {
  workshopPackageAssetIdentities,
  workshopPackageEntryIdentities,
  workshopPackages,
} from './packages';
import { workshopPublisherProfiles } from './profiles';
import { registerWorkshopSubmissionLineageReference } from './references';
import {
  jsSafeNonnegativeIntegerCheck,
  jsSafePositiveIntegerCheck,
  sha256Check,
  uuidV7Check,
  versionedObjectEnvelopeCheck,
} from './shared';
import {
  WORKSHOP_VALIDATION_ADMISSION_REQUESTS_PER_WINDOW,
  WORKSHOP_VALIDATION_AGGREGATE_DEADLINE_SECONDS,
  WORKSHOP_VALIDATION_MAX_ATTEMPTS,
  WORKSHOP_VALIDATION_MAX_RECOVERY_RESTARTS,
} from './validation-limits';
import {
  WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS,
} from './workflow-dispatch-lease';

export const workshopValidationAdmissionWindows = pgTable(
  'workshop_validation_admission_windows',
  {
    profileId: uuid('profile_id').primaryKey(),
    windowStartedAt: timestamp('window_started_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull().defaultNow(),
    acceptedCount: integer('accepted_count').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'workshop_validation_admission_windows_count',
      sql`${table.acceptedCount} between 0 and ${
        sql.raw(String(WORKSHOP_VALIDATION_ADMISSION_REQUESTS_PER_WINDOW))
      }`,
    ),
    check(
      'workshop_validation_admission_windows_timestamps',
      sql`${table.updatedAt} >= ${table.windowStartedAt}`,
    ),
    foreignKey({
      name: 'workshop_validation_admission_windows_profile_fk',
      columns: [table.profileId],
      foreignColumns: [workshopPublisherProfiles.profileId],
    }).onDelete('cascade'),
  ],
);

export const workshopValidationSnapshots = pgTable('workshop_validation_snapshots', {
  snapshotId: uuid('snapshot_id').primaryKey(),
  packageRecordId: uuid('package_record_id').notNull(),
  workItemId: uuid('work_item_id').notNull(),
  draftId: uuid('draft_id').notNull(),
  revision: bigint('revision', { mode: 'number' }).notNull(),
  sourceDraftHash: text('source_draft_hash').notNull(),
  snapshotHash: text('snapshot_hash').notNull(),
  contentEnvelope: jsonb('content_envelope').notNull().$type<unknown>(),
  payloadBytes: bigint('payload_bytes', { mode: 'number' }).notNull(),
  createdByProfileId: uuid('created_by_profile_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table): PgTableExtraConfigValue[] => [
  check('workshop_validation_snapshots_id_v7', uuidV7Check(table.snapshotId)),
  check(
    'workshop_validation_snapshots_revision',
    jsSafeNonnegativeIntegerCheck(table.revision),
  ),
  check(
    'workshop_validation_snapshots_source_hash_format',
    sql`${table.sourceDraftHash} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'workshop_validation_snapshots_hash_format',
    sql`${table.snapshotHash} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'workshop_validation_snapshots_content_envelope',
    sql`(
      ${versionedObjectEnvelopeCheck(table.contentEnvelope)}
      and ${table.contentEnvelope} ->> 'schemaVersion' in ('1', '2', '3', '4')
    ) is true`,
  ),
  check(
    'workshop_validation_snapshots_payload_bytes',
    jsSafePositiveIntegerCheck(table.payloadBytes),
  ),
  foreignKey({
    name: 'workshop_validation_snapshots_package_fk',
    columns: [table.packageRecordId],
    foreignColumns: [workshopPackages.packageRecordId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_validation_snapshots_workflow_fk',
    columns: [table.packageRecordId, table.workItemId],
    foreignColumns: [
      workshopPackageVersionWorkflows.packageRecordId,
      workshopPackageVersionWorkflows.workItemId,
    ],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_validation_snapshots_draft_fk',
    columns: [table.draftId, table.workItemId],
    foreignColumns: [workshopAuthoringDrafts.draftId, workshopAuthoringDrafts.workItemId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_validation_snapshots_actor_fk',
    columns: [table.createdByProfileId],
    foreignColumns: [workshopPublisherProfiles.profileId],
  }).onDelete('restrict'),
  unique('workshop_validation_snapshots_draft_revision_hash_unique')
    .on(table.draftId, table.revision, table.snapshotHash),
  unique('workshop_validation_snapshots_package_snapshot_unique')
    .on(table.snapshotId, table.packageRecordId),
  unique('workshop_validation_snapshots_lineage_unique').on(
    table.snapshotId,
    table.packageRecordId,
    table.workItemId,
    table.draftId,
    table.revision,
    table.snapshotHash,
  ),
  index('workshop_validation_snapshots_package_created_idx')
    .on(table.packageRecordId, table.createdAt),
  index('workshop_validation_snapshots_profile_created_idx')
    .on(table.createdByProfileId, table.createdAt),
]);

export const workshopValidationRuns = pgTable('workshop_validation_runs', {
  validationRunId: uuid('validation_run_id').primaryKey(),
  snapshotId: uuid('snapshot_id').notNull(),
  rulesetVersion: text('ruleset_version').notNull(),
  status: workshopValidationRunStatus('status').notNull().default('queued'),
  workflowRunId: text('workflow_run_id'),
  dispatchAttemptCount: integer('dispatch_attempt_count').notNull().default(0),
  dispatchLeaseToken: uuid('dispatch_lease_token'),
  dispatchLeaseExpiresAt: timestamp('dispatch_lease_expires_at', {
    withTimezone: true,
    mode: 'date',
  }),
  dispatchAcknowledgedAt: timestamp('dispatch_acknowledged_at', {
    withTimezone: true,
    mode: 'date',
  }),
  dispatchUpdatedAt: timestamp('dispatch_updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  claimToken: uuid('claim_token'),
  claimGeneration: integer('claim_generation').notNull().default(0),
  attemptCount: integer('attempt_count').notNull().default(0),
  claimAcquiredAt: timestamp('claim_acquired_at', { withTimezone: true, mode: 'date' }),
  claimExpiresAt: timestamp('claim_expires_at', { withTimezone: true, mode: 'date' }),
  recoveryAttemptCount: integer('recovery_attempt_count').notNull().default(0),
  recoveryObservedAt: timestamp('recovery_observed_at', { withTimezone: true, mode: 'date' }),
  reportEnvelope: jsonb('report_envelope').$type<unknown>(),
  reportHash: text('report_hash'),
  errorCount: integer('error_count'),
  warningCount: integer('warning_count'),
  infoCount: integer('info_count'),
  submissionCandidateEnvelope: jsonb('submission_candidate_envelope').$type<unknown>(),
  submissionContentHash: text('submission_content_hash'),
  submissionPayloadBytes: bigint('submission_payload_bytes', { mode: 'number' }),
  createdByProfileId: uuid('created_by_profile_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  deadlineAt: timestamp('deadline_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .default(sql`now() + interval '${
      sql.raw(String(WORKSHOP_VALIDATION_AGGREGATE_DEADLINE_SECONDS))
    } seconds'`),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check('workshop_validation_runs_id_v7', uuidV7Check(table.validationRunId)),
  check(
    'workshop_validation_runs_ruleset_version_format',
    sql`char_length(${table.rulesetVersion}) between 1 and 64
      and ${table.rulesetVersion} ~ '^[a-z0-9][a-z0-9._-]*$'`,
  ),
  check(
    'workshop_validation_runs_claim_token_v7',
    sql`${table.claimToken} is null or ${uuidV7Check(table.claimToken)}`,
  ),
  check(
    'workshop_validation_runs_dispatch_lease_token_v7',
    sql`${table.dispatchLeaseToken} is null or ${uuidV7Check(table.dispatchLeaseToken)}`,
  ),
  check(
    'workshop_validation_runs_dispatch_shape',
    sql`${table.dispatchAttemptCount} >= 0
      and (${table.dispatchLeaseToken} is null)
        = (${table.dispatchLeaseExpiresAt} is null)
      and (${table.dispatchLeaseExpiresAt} is null or (
        ${table.dispatchLeaseExpiresAt} > ${table.dispatchUpdatedAt}
        and ${table.dispatchLeaseExpiresAt}
          <= ${table.dispatchUpdatedAt} + interval '${
            sql.raw(String(WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS))
          } seconds'
      ))
      and ((${table.workflowRunId} is null)
        = (${table.dispatchAcknowledgedAt} is null))
      and (${table.workflowRunId} is null
        or ${table.dispatchLeaseToken} is null
        or (
          ${table.dispatchAcknowledgedAt} + interval '${
            sql.raw(String(WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS))
          } seconds' <= ${table.dispatchUpdatedAt}
          or ${table.deadlineAt} <= ${table.dispatchUpdatedAt}
        ))
      and (${table.dispatchLeaseToken} is null or (
        ${table.status} = 'queued'
      ))
      and ${table.dispatchUpdatedAt} >= ${table.createdAt}`,
  ),
  check(
    'workshop_validation_runs_claim_shape',
    sql`${table.claimGeneration} >= 0 and ${table.attemptCount} >= 0
      and ${table.attemptCount} = ${table.claimGeneration}
      and ${table.attemptCount} <= ${sql.raw(String(WORKSHOP_VALIDATION_MAX_ATTEMPTS))}
      and ((${table.claimGeneration} = 0) = (${table.claimToken} is null))
      and ((${table.claimGeneration} = 0) = (${table.claimAcquiredAt} is null))
      and (${table.status} <> 'queued' or ${table.claimGeneration} = 0)
      and (${table.status} <> 'completed' or ${table.claimGeneration} > 0)
      and (${table.status} <> 'running' or ${table.workflowRunId} is not null)
      and ((${table.status} = 'running') = (${table.claimExpiresAt} is not null))
      and (${table.claimExpiresAt} is null
        or (
          ${table.claimExpiresAt} > ${table.claimAcquiredAt}
          and ${table.claimExpiresAt}
            <= ${table.claimAcquiredAt} + interval '45 seconds'
        ))
      and (${table.status} <> 'running' or ${table.claimGeneration} > 0)`,
  ),
  check(
    'workshop_validation_runs_recovery_shape',
    sql`${table.recoveryAttemptCount} between 0 and ${sql.raw(String(WORKSHOP_VALIDATION_MAX_RECOVERY_RESTARTS))}
      and (${table.recoveryAttemptCount} = 0
        or ${table.recoveryObservedAt} is not null)`,
  ),
  check(
    'workshop_validation_runs_workflow_run_id',
    sql`${table.workflowRunId} is null or (
      char_length(${table.workflowRunId}) between 1 and 512
      and ${table.workflowRunId} = btrim(${table.workflowRunId})
    )`,
  ),
  check(
    'workshop_validation_runs_result_shape',
    sql`(${table.status} in ('completed', 'failed')) = (${table.reportEnvelope} is not null)
      and (${table.status} in ('completed', 'failed')) = (${table.reportHash} is not null)
      and (${table.status} = 'completed') = (${table.errorCount} is not null)
      and (${table.status} = 'completed') = (${table.warningCount} is not null)
      and (${table.status} = 'completed') = (${table.infoCount} is not null)
      and (${table.errorCount} is null or ${table.errorCount} >= 0)
      and (${table.warningCount} is null or ${table.warningCount} >= 0)
      and (${table.infoCount} is null or ${table.infoCount} >= 0)
      and (${table.reportHash} is null or ${table.reportHash} ~ '^[0-9a-f]{64}$')
      and (${table.reportEnvelope} is null or (
        ${versionedObjectEnvelopeCheck(table.reportEnvelope)}
        and ${table.reportEnvelope} ->> 'schemaVersion' = '1'
      ))
      and ((
        ${table.status} = 'completed' and ${table.errorCount} = 0
      ) = (${table.submissionCandidateEnvelope} is not null))
      and ((${table.submissionCandidateEnvelope} is not null)
        = (${table.submissionContentHash} is not null))
      and ((${table.submissionCandidateEnvelope} is not null)
        = (${table.submissionPayloadBytes} is not null))
      and (${table.submissionContentHash} is null
        or ${table.submissionContentHash} ~ '^[0-9a-f]{64}$')
      and (${table.submissionPayloadBytes} is null
        or ${jsSafePositiveIntegerCheck(table.submissionPayloadBytes)})
      and (${table.submissionCandidateEnvelope} is null or (
        ${versionedObjectEnvelopeCheck(table.submissionCandidateEnvelope)}
        and ${table.submissionCandidateEnvelope} ->> 'schemaVersion' in ('1', '2', '3', '4')
      ))`,
  ),
  check(
    'workshop_validation_runs_timestamp_shape',
    sql`${table.updatedAt} >= ${table.createdAt}
      and ${table.deadlineAt} > ${table.createdAt}
      and ${table.deadlineAt}
        <= ${table.createdAt} + interval '${
          sql.raw(String(WORKSHOP_VALIDATION_AGGREGATE_DEADLINE_SECONDS))
        } seconds'
      and (
        (${table.status} = 'queued' and ${table.startedAt} is null)
        or (${table.status} in ('running', 'completed') and ${table.startedAt} is not null)
        or ${table.status} = 'failed'
      )
      and ((${table.status} in ('completed', 'failed')) = (${table.completedAt} is not null))
      and (${table.startedAt} is null or ${table.startedAt} >= ${table.createdAt})
      and (${table.completedAt} is null or ${table.completedAt} >= ${table.createdAt})
      and (${table.startedAt} is null or ${table.completedAt} is null
        or ${table.completedAt} >= ${table.startedAt})`,
  ),
  foreignKey({
    name: 'workshop_validation_runs_snapshot_fk',
    columns: [table.snapshotId],
    foreignColumns: [workshopValidationSnapshots.snapshotId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_validation_runs_actor_fk',
    columns: [table.createdByProfileId],
    foreignColumns: [workshopPublisherProfiles.profileId],
  }).onDelete('restrict'),
  unique('workshop_validation_runs_submission_candidate_unique').on(
    table.validationRunId,
    table.submissionContentHash,
  ),
  uniqueIndex('workshop_validation_runs_reusable_unique')
    .on(table.snapshotId, table.rulesetVersion)
    .where(sql`${table.status} in ('queued', 'running', 'completed')`),
  uniqueIndex('workshop_validation_runs_workflow_run_unique')
    .on(table.workflowRunId)
    .where(sql`${table.workflowRunId} is not null`),
  index('workshop_validation_runs_snapshot_created_idx')
    .on(table.snapshotId, table.createdAt),
  index('workshop_validation_runs_profile_status_created_idx')
    .on(table.createdByProfileId, table.status, table.createdAt),
  index('workshop_validation_runs_claim_expiry_idx')
    .on(table.claimExpiresAt)
    .where(sql`${table.status} = 'running'`),
]);

export const workshopValidationSnapshotPrivateImageSources = pgTable(
  'workshop_validation_snapshot_private_image_sources',
  {
    snapshotId: uuid('snapshot_id').notNull(),
    packageRecordId: uuid('package_record_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    privateObjectId: uuid('private_object_id').notNull(),
    blobId: text('blob_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'workshop_validation_snapshot_private_images_pk',
      columns: [table.snapshotId, table.assetId],
    }),
    foreignKey({
      name: 'workshop_validation_snapshot_private_images_snapshot_fk',
      columns: [table.snapshotId, table.packageRecordId],
      foreignColumns: [
        workshopValidationSnapshots.snapshotId,
        workshopValidationSnapshots.packageRecordId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_validation_snapshot_private_images_asset_fk',
      columns: [table.packageRecordId, table.assetId],
      foreignColumns: [
        workshopPackageAssetIdentities.packageRecordId,
        workshopPackageAssetIdentities.assetId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_validation_snapshot_private_images_object_fk',
      columns: [table.packageRecordId, table.privateObjectId, table.blobId],
      foreignColumns: [
        workshopPrivateImageObjects.packageRecordId,
        workshopPrivateImageObjects.privateObjectId,
        workshopPrivateImageObjects.blobId,
      ],
    }).onDelete('restrict'),
    unique('workshop_validation_snapshot_private_images_object_unique')
      .on(table.snapshotId, table.privateObjectId),
    unique('workshop_validation_snapshot_private_images_lineage_unique').on(
      table.snapshotId,
      table.packageRecordId,
      table.assetId,
      table.privateObjectId,
      table.blobId,
    ),
    index('workshop_validation_snapshot_private_images_object_idx')
      .on(table.privateObjectId),
  ],
);

export const workshopSubmissions = pgTable('workshop_submissions', {
  submissionId: uuid('submission_id').primaryKey(),
  packageRecordId: uuid('package_record_id').notNull(),
  packageId: text('package_id').notNull(),
  workItemId: uuid('work_item_id').notNull(),
  validationRunId: uuid('validation_run_id').notNull(),
  contentHash: text('content_hash').notNull(),
  reviewQueueSummaryEnvelope: jsonb('review_queue_summary_envelope')
    .notNull()
    .$type<unknown>(),
  version: text('version').notNull(),
  submittedByProfileId: uuid('submitted_by_profile_id').notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table): PgTableExtraConfigValue[] => [
  check('workshop_submissions_id_v7', uuidV7Check(table.submissionId)),
  check(
    'workshop_submissions_content_hash_format',
    sha256Check(table.contentHash),
  ),
  check(
    'workshop_submissions_review_queue_summary',
    sql`(
      ${versionedObjectEnvelopeCheck(table.reviewQueueSummaryEnvelope)}
      and ${table.reviewQueueSummaryEnvelope} ->> 'schemaVersion' = '1'
      and jsonb_typeof(
        ${table.reviewQueueSummaryEnvelope} #> '{data,packageId}'
      ) = 'string'
      and ${table.reviewQueueSummaryEnvelope} #>> '{data,packageId}'
        = ${table.packageId}
      and jsonb_typeof(
        ${table.reviewQueueSummaryEnvelope} #> '{data,packageType}'
      ) = 'string'
      and ${table.reviewQueueSummaryEnvelope} #>> '{data,packageType}'
        in ('dlc', 'mod')
      and jsonb_typeof(
        ${table.reviewQueueSummaryEnvelope} #> '{data,version}'
      ) = 'string'
      and ${table.reviewQueueSummaryEnvelope} #>> '{data,version}'
        = ${table.version}
      and jsonb_typeof(
        ${table.reviewQueueSummaryEnvelope} #> '{data,displayName}'
      ) = 'string'
      and char_length(btrim(
        ${table.reviewQueueSummaryEnvelope} #>> '{data,displayName}'
      )) > 0
      and workshop_utf16_length(
        ${table.reviewQueueSummaryEnvelope} #>> '{data,displayName}'
      ) <= 120
      and octet_length(${table.reviewQueueSummaryEnvelope}::text) <= 1024
    ) is true`,
  ),
  check(
    'workshop_submissions_version_format',
    sql`${table.version} ~ '^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$'`,
  ),
  foreignKey({
    name: 'workshop_submissions_package_fk',
    columns: [table.packageRecordId, table.packageId],
    foreignColumns: [workshopPackages.packageRecordId, workshopPackages.packageId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_submissions_workflow_fk',
    columns: [table.packageRecordId, table.workItemId],
    foreignColumns: [
      workshopPackageVersionWorkflows.packageRecordId,
      workshopPackageVersionWorkflows.workItemId,
    ],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_submissions_run_fk',
    columns: [table.validationRunId, table.contentHash],
    foreignColumns: [
      workshopValidationRuns.validationRunId,
      workshopValidationRuns.submissionContentHash,
    ],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_submissions_actor_fk',
    columns: [table.submittedByProfileId],
    foreignColumns: [workshopPublisherProfiles.profileId],
  }).onDelete('restrict'),
  unique('workshop_submissions_work_item_unique').on(table.workItemId),
  unique('workshop_submissions_run_unique').on(table.validationRunId),
  unique('workshop_submissions_package_submission_unique')
    .on(table.packageRecordId, table.submissionId),
  unique('workshop_submissions_submission_package_unique')
    .on(table.submissionId, table.packageRecordId),
  unique('workshop_submissions_content_identity_unique')
    .on(table.submissionId, table.contentHash),
  unique('workshop_submissions_review_identity_unique')
    .on(table.submissionId, table.packageRecordId, table.version),
  index('workshop_submissions_package_submitted_idx')
    .on(table.packageRecordId, table.submittedAt),
  index('workshop_submissions_review_queue_keyset_idx')
    .on(table.submittedAt.desc(), table.submissionId.desc()),
]);

registerWorkshopSubmissionLineageReference(workshopSubmissions);

export const workshopSubmissionPrivateImageReferences = pgTable(
  'workshop_submission_private_image_references',
  {
    submissionId: uuid('submission_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    privateObjectId: uuid('private_object_id').notNull(),
    blobId: text('blob_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'workshop_submission_private_images_pk',
      columns: [table.submissionId, table.assetId],
    }),
    foreignKey({
      name: 'workshop_submission_private_images_submission_fk',
      columns: [table.submissionId],
      foreignColumns: [workshopSubmissions.submissionId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_submission_private_images_asset_fk',
      columns: [table.assetId],
      foreignColumns: [workshopPackageAssetIdentities.assetId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_submission_private_images_object_fk',
      columns: [table.privateObjectId, table.blobId],
      foreignColumns: [
        workshopPrivateImageObjects.privateObjectId,
        workshopPrivateImageObjects.blobId,
      ],
    }).onDelete('restrict'),
    unique('workshop_submission_private_images_submission_object_unique')
      .on(table.submissionId, table.privateObjectId),
    index('workshop_submission_private_images_object_idx').on(table.privateObjectId),
  ],
);

/**
 * Regex/script resources frozen by a validation snapshot. They retain their
 * objects for as long as the snapshot is retained.
 */
export const workshopValidationSnapshotEntryContentReferences = pgTable(
  'workshop_validation_snapshot_entry_content_references',
  {
    snapshotId: uuid('snapshot_id').notNull(),
    entryId: uuid('entry_id').notNull(),
    packageRecordId: uuid('package_record_id').notNull(),
    privateObjectId: uuid('private_object_id').notNull(),
    blobId: text('blob_id').notNull(),
    resourceKind: workshopPrivateResourceKind('resource_kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'workshop_validation_snapshot_entry_content_references_pk',
      columns: [table.snapshotId, table.entryId],
    }),
    check(
      'workshop_validation_snapshot_entry_content_kind',
      sql`${table.resourceKind} in ('regex_entry', 'script_entry')`,
    ),
    foreignKey({
      name: 'workshop_validation_snapshot_entry_content_snapshot_fk',
      columns: [table.snapshotId, table.packageRecordId],
      foreignColumns: [
        workshopValidationSnapshots.snapshotId,
        workshopValidationSnapshots.packageRecordId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_validation_snapshot_entry_content_entry_fk',
      columns: [table.packageRecordId, table.entryId],
      foreignColumns: [
        workshopPackageEntryIdentities.packageRecordId,
        workshopPackageEntryIdentities.entryId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_validation_snapshot_entry_content_object_fk',
      columns: [table.privateObjectId, table.blobId, table.resourceKind],
      foreignColumns: [
        workshopPrivateImageObjects.privateObjectId,
        workshopPrivateImageObjects.blobId,
        workshopPrivateImageObjects.resourceKind,
      ],
    }).onDelete('restrict'),
    index('workshop_validation_snapshot_entry_content_object_idx')
      .on(table.privateObjectId),
  ],
);

/** Regex/script resources retained by an immutable Submission. */
export const workshopSubmissionEntryContentReferences = pgTable(
  'workshop_submission_entry_content_references',
  {
    submissionId: uuid('submission_id').notNull(),
    entryId: uuid('entry_id').notNull(),
    packageRecordId: uuid('package_record_id').notNull(),
    privateObjectId: uuid('private_object_id').notNull(),
    blobId: text('blob_id').notNull(),
    resourceKind: workshopPrivateResourceKind('resource_kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'workshop_submission_entry_content_references_pk',
      columns: [table.submissionId, table.entryId],
    }),
    check(
      'workshop_submission_entry_content_kind',
      sql`${table.resourceKind} in ('regex_entry', 'script_entry')`,
    ),
    foreignKey({
      name: 'workshop_submission_entry_content_submission_fk',
      columns: [table.submissionId, table.packageRecordId],
      foreignColumns: [
        workshopSubmissions.submissionId,
        workshopSubmissions.packageRecordId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_submission_entry_content_entry_fk',
      columns: [table.packageRecordId, table.entryId],
      foreignColumns: [
        workshopPackageEntryIdentities.packageRecordId,
        workshopPackageEntryIdentities.entryId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_submission_entry_content_object_fk',
      columns: [table.privateObjectId, table.blobId, table.resourceKind],
      foreignColumns: [
        workshopPrivateImageObjects.privateObjectId,
        workshopPrivateImageObjects.blobId,
        workshopPrivateImageObjects.resourceKind,
      ],
    }).onDelete('restrict'),
    index('workshop_submission_entry_content_object_idx').on(table.privateObjectId),
  ],
);
