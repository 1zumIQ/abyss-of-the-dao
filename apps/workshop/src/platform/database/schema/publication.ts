import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';

import { workshopPackageVersionWorkflows } from './authoring';
import {
  workshopBlobCleanupItemStatus,
  workshopBlobCleanupObjectKind,
  workshopBlobCleanupRunStatus,
  workshopBlobCleanupStatus,
  workshopBlobEnvironment,
  workshopPackageReleaseEntryKind,
  workshopPackageReleaseEntryOrderGroup,
  workshopPackageReleaseRelationKind,
  workshopPackageReleaseRelationTargetKind,
  workshopPublicationAttemptReason,
  workshopPublicationAttemptStatus,
  workshopPublicationObjectKind,
  workshopPublicationObjectStatus,
  workshopReleasePublicationStatus,
  workshopReviewDecisionOutcome,
} from './enums';
import {
  workshopPackageAssetIdentities,
  workshopPackageEntryIdentities,
  workshopPackages,
} from './packages';
import { workshopPublisherProfiles } from './profiles';
import { registerWorkshopPackageReleaseReference } from './references';
import { workshopReviewDecisions } from './review';
import {
  jsSafeNonnegativeIntegerCheck,
  jsSafePositiveIntegerCheck,
  packageVersionCheck,
  sha256Check,
  uuidV7Check,
  versionedObjectEnvelopeCheck,
} from './shared';

const publicationStoreCheck = (environment: unknown, storeIdentity: unknown) => sql`(
  (${environment} = 'production' and ${storeIdentity} = 'workshop-blob-public')
  or (${environment} = 'preview' and ${storeIdentity} = 'workshop-preview-blob-public')
)`;

const publicationPrivateStoreCheck = (
  environment: unknown,
  storeIdentity: unknown,
) => sql`(
  (${environment} = 'production' and ${storeIdentity} = 'workshop-blob-private')
  or (${environment} = 'preview' and ${storeIdentity} = 'workshop-preview-blob-private')
)`;

export const workshopReleasePublications = pgTable('workshop_release_publications', {
  releasePublicationId: uuid('release_publication_id').primaryKey(),
  approvalDecisionId: uuid('approval_decision_id').notNull(),
  decisionOutcome: workshopReviewDecisionOutcome('decision_outcome')
    .notNull()
    .default('approved'),
  submissionId: uuid('submission_id').notNull(),
  packageRecordId: uuid('package_record_id').notNull(),
  workItemId: uuid('work_item_id').notNull(),
  snapshotId: uuid('snapshot_id').notNull(),
  snapshotHash: text('snapshot_hash').notNull(),
  validationRunId: uuid('validation_run_id').notNull(),
  rulesetVersion: text('ruleset_version').notNull(),
  rulesetManifestHash: text('ruleset_manifest_hash').notNull(),
  reportHash: text('report_hash').notNull(),
  contentHash: text('content_hash').notNull(),
  packageId: text('package_id').notNull(),
  version: text('version').notNull(),
  plannedReleaseId: uuid('planned_release_id'),
  status: workshopReleasePublicationStatus('status').notNull().default('pending'),
  executionSchemaVersion: integer('execution_schema_version'),
  /** Physical M10 column name retained for forward-compatible rollout. */
  inputEnvelope: jsonb('input_envelope').notNull().$type<unknown>(),
  inputHash: text('input_hash').notNull(),
  leaseGeneration: bigint('lease_generation', { mode: 'number' }).notNull().default(0),
  activeAttemptId: uuid('active_attempt_id'),
  activeWorkflowRunId: text('active_workflow_run_id'),
  leaseAcquiredAt: timestamp('lease_acquired_at', {
    withTimezone: true,
    mode: 'date',
  }),
  leaseRenewedAt: timestamp('lease_renewed_at', {
    withTimezone: true,
    mode: 'date',
  }),
  leaseExpiresAt: timestamp('lease_expires_at', {
    withTimezone: true,
    mode: 'date',
  }),
  objectPlanCount: integer('object_plan_count'),
  objectPlanHash: text('object_plan_hash'),
  objectPlanSealedAt: timestamp('object_plan_sealed_at', {
    withTimezone: true,
    mode: 'date',
  }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table): PgTableExtraConfigValue[] => [
  check('workshop_release_publications_id_v7', uuidV7Check(table.releasePublicationId)),
  check(
    'workshop_release_publications_approved_only',
    sql`${table.decisionOutcome} = 'approved'`,
  ),
  check(
    'workshop_release_publications_hashes_format',
    sql`${sha256Check(table.snapshotHash)}
      and ${sha256Check(table.rulesetManifestHash)}
      and ${sha256Check(table.reportHash)}
      and ${sha256Check(table.contentHash)}
      and ${sha256Check(table.inputHash)}`,
  ),
  check(
    'workshop_release_publications_execution_schema',
    sql`((
      ${table.executionSchemaVersion} is null
      and ${table.inputEnvelope} ->> 'schemaVersion' = '1'
      and ${table.plannedReleaseId} is null
    ) or (
      ${table.executionSchemaVersion} = 2
      and ${table.inputEnvelope} ->> 'schemaVersion' = '2'
      and ${table.inputEnvelope} #>> '{data,configuration}' = 'configured'
      and jsonb_typeof(${table.inputEnvelope} #> '{data,approvalCatalog}') = 'object'
      and jsonb_typeof(${table.inputEnvelope} #> '{data,approvalCatalog,schemaVersion}')
        = 'number'
      and jsonb_typeof(${table.inputEnvelope} #> '{data,approvalCatalog,data}') = 'object'
      and ${table.inputEnvelope} #>> '{data,approvalCatalog,schemaVersion}' in ('1', '2')
      and ${table.inputEnvelope} #>> '{data,approvalCatalogHash}' ~ '^[0-9a-f]{64}$'
      and ${table.plannedReleaseId} is not null
      and ${table.inputEnvelope} #>> '{data,plannedReleaseId}'
        = ${table.plannedReleaseId}::text
    )) is true`,
  ),
  check(
    'workshop_release_publications_planned_release_id_v7',
    sql`${table.plannedReleaseId} is null or ${uuidV7Check(table.plannedReleaseId)}`,
  ),
  check(
    'workshop_release_publications_lease_shape',
    sql`(${jsSafeNonnegativeIntegerCheck(table.leaseGeneration)}
      and (
        (${table.status} = 'running'
          and ${table.executionSchemaVersion} = 2
          and ${jsSafePositiveIntegerCheck(table.leaseGeneration)}
          and ${table.activeAttemptId} is not null
          and ${table.activeWorkflowRunId} is not null
          and char_length(${table.activeWorkflowRunId}) between 1 and 512
          and ${table.leaseAcquiredAt} is not null
          and ${table.leaseRenewedAt} is not null
          and ${table.leaseExpiresAt} is not null
          and ${table.leaseRenewedAt} >= ${table.leaseAcquiredAt}
          and ${table.leaseExpiresAt} > ${table.leaseRenewedAt}
          and ${table.leaseExpiresAt} <= ${table.leaseRenewedAt} + interval '15 minutes')
        or (${table.status} <> 'running'
          and ${table.activeAttemptId} is null
          and ${table.activeWorkflowRunId} is null
          and ${table.leaseAcquiredAt} is null
          and ${table.leaseRenewedAt} is null
          and ${table.leaseExpiresAt} is null)
      )) is true`,
  ),
  check(
    'workshop_release_publications_object_plan_shape',
    sql`(${table.objectPlanCount} is null) = (${table.objectPlanHash} is null)
      and (${table.objectPlanCount} is null) = (${table.objectPlanSealedAt} is null)
      and (${table.objectPlanCount} is null
        or ${table.objectPlanCount} between 1 and 101)
      and (${table.objectPlanHash} is null or ${sha256Check(table.objectPlanHash)})
      and (${table.objectPlanSealedAt} is null
        or ${table.objectPlanSealedAt} >= ${table.createdAt})
      and (${table.status} <> 'succeeded'
        or ${table.objectPlanSealedAt} is not null)`,
  ),
  check(
    'workshop_release_publications_timestamps',
    sql`${table.updatedAt} >= ${table.createdAt}`,
  ),
  check(
    'workshop_release_publications_input_envelope',
    sql`(
      ${versionedObjectEnvelopeCheck(table.inputEnvelope)}
      and (
        (${table.executionSchemaVersion} is null
          and ${table.inputEnvelope} #>> '{data,releasePublicationId}'
            = ${table.releasePublicationId}::text
          and ${table.inputEnvelope} #>> '{data,approvalDecisionId}'
            = ${table.approvalDecisionId}::text
          and ${table.inputEnvelope} #>> '{data,submissionId}' = ${table.submissionId}::text
          and ${table.inputEnvelope} #>> '{data,packageRecordId}'
            = ${table.packageRecordId}::text
          and ${table.inputEnvelope} #>> '{data,workItemId}' = ${table.workItemId}::text
          and ${table.inputEnvelope} #>> '{data,snapshotId}' = ${table.snapshotId}::text
          and ${table.inputEnvelope} #>> '{data,snapshotHash}' = ${table.snapshotHash}
          and ${table.inputEnvelope} #>> '{data,validationRunId}'
            = ${table.validationRunId}::text
          and ${table.inputEnvelope} #>> '{data,rulesetVersion}' = ${table.rulesetVersion}
          and ${table.inputEnvelope} #>> '{data,rulesetManifestHash}'
            = ${table.rulesetManifestHash}
          and ${table.inputEnvelope} #>> '{data,reportHash}' = ${table.reportHash}
          and ${table.inputEnvelope} #>> '{data,contentHash}' = ${table.contentHash}
          and ${table.inputEnvelope} #>> '{data,packageId}' = ${table.packageId}
          and ${table.inputEnvelope} #>> '{data,version}' = ${table.version})
        or (${table.executionSchemaVersion} = 2
          and ${table.inputEnvelope} #>> '{data,sourceLineage,releasePublicationId}'
            = ${table.releasePublicationId}::text
          and ${table.inputEnvelope} #>> '{data,sourceLineage,approvalDecisionId}'
            = ${table.approvalDecisionId}::text
          and ${table.inputEnvelope} #>> '{data,sourceLineage,submissionId}'
            = ${table.submissionId}::text
          and ${table.inputEnvelope} #>> '{data,sourceLineage,packageRecordId}'
            = ${table.packageRecordId}::text
          and ${table.inputEnvelope} #>> '{data,sourceLineage,workItemId}'
            = ${table.workItemId}::text
          and ${table.inputEnvelope} #>> '{data,sourceLineage,snapshotId}'
            = ${table.snapshotId}::text
          and ${table.inputEnvelope} #>> '{data,sourceLineage,snapshotHash}'
            = ${table.snapshotHash}
          and ${table.inputEnvelope} #>> '{data,sourceLineage,validationRunId}'
            = ${table.validationRunId}::text
          and ${table.inputEnvelope} #>> '{data,sourceLineage,rulesetVersion}'
            = ${table.rulesetVersion}
          and ${table.inputEnvelope} #>> '{data,sourceLineage,rulesetManifestHash}'
            = ${table.rulesetManifestHash}
          and ${table.inputEnvelope} #>> '{data,sourceLineage,reportHash}'
            = ${table.reportHash}
          and ${table.inputEnvelope} #>> '{data,sourceLineage,contentHash}'
            = ${table.contentHash}
          and ${table.inputEnvelope} #>> '{data,sourceLineage,packageId}' = ${table.packageId}
          and ${table.inputEnvelope} #>> '{data,sourceLineage,version}' = ${table.version})
      )
    ) is true`,
  ),
  check('workshop_release_publications_version_format', packageVersionCheck(table.version)),
  foreignKey({
    name: 'workshop_release_publications_approved_decision_fk',
    columns: [
      table.approvalDecisionId,
      table.decisionOutcome,
      table.submissionId,
      table.packageRecordId,
      table.workItemId,
      table.snapshotId,
      table.snapshotHash,
      table.validationRunId,
      table.rulesetVersion,
      table.rulesetManifestHash,
      table.reportHash,
      table.contentHash,
      table.packageId,
      table.version,
    ],
    foreignColumns: [
      workshopReviewDecisions.decisionId,
      workshopReviewDecisions.outcome,
      workshopReviewDecisions.submissionId,
      workshopReviewDecisions.packageRecordId,
      workshopReviewDecisions.workItemId,
      workshopReviewDecisions.snapshotId,
      workshopReviewDecisions.snapshotHash,
      workshopReviewDecisions.validationRunId,
      workshopReviewDecisions.rulesetVersion,
      workshopReviewDecisions.rulesetManifestHash,
      workshopReviewDecisions.reportHash,
      workshopReviewDecisions.contentHash,
      workshopReviewDecisions.packageId,
      workshopReviewDecisions.version,
    ],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_release_publications_package_fk',
    columns: [table.packageRecordId, table.packageId],
    foreignColumns: [workshopPackages.packageRecordId, workshopPackages.packageId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_release_publications_workflow_fk',
    columns: [table.packageRecordId, table.workItemId],
    foreignColumns: [
      workshopPackageVersionWorkflows.packageRecordId,
      workshopPackageVersionWorkflows.workItemId,
    ],
  }).onDelete('cascade'),
  unique('workshop_release_publications_decision_unique').on(table.approvalDecisionId),
  unique('workshop_release_publications_submission_unique').on(table.submissionId),
  unique('workshop_release_publications_work_item_unique').on(table.workItemId),
  unique('workshop_release_publications_package_version_unique')
    .on(table.packageRecordId, table.version),
  unique('workshop_release_publications_planned_release_unique')
    .on(table.plannedReleaseId),
  unique('workshop_release_publications_planned_release_lineage_unique')
    .on(table.releasePublicationId, table.plannedReleaseId),
  unique('workshop_release_publications_object_lineage_unique').on(
    table.releasePublicationId,
    table.packageRecordId,
    table.packageId,
    table.version,
  ),
  unique('workshop_release_publications_release_lineage_unique').on(
    table.releasePublicationId,
    table.approvalDecisionId,
    table.submissionId,
    table.packageRecordId,
    table.workItemId,
    table.snapshotId,
    table.snapshotHash,
    table.contentHash,
    table.packageId,
    table.version,
  ),
  index('workshop_release_publications_status_created_idx')
    .on(table.status, table.createdAt),
]);

export const workshopPublicationAttempts = pgTable('workshop_publication_attempts', {
  attemptId: uuid('attempt_id').primaryKey(),
  releasePublicationId: uuid('release_publication_id').notNull().references(
    () => workshopReleasePublications.releasePublicationId,
    { onDelete: 'cascade' },
  ),
  reason: workshopPublicationAttemptReason('reason').notNull(),
  initiatedByProfileId: uuid('initiated_by_profile_id').notNull().references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  status: workshopPublicationAttemptStatus('status').notNull().default('pending'),
  workflowRunId: text('workflow_run_id'),
  generation: bigint('generation', { mode: 'number' }),
  leaseAcquiredAt: timestamp('lease_acquired_at', { withTimezone: true, mode: 'date' }),
  leaseRenewedAt: timestamp('lease_renewed_at', { withTimezone: true, mode: 'date' }),
  leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true, mode: 'date' }),
  failureEnvelope: jsonb('failure_envelope').$type<unknown>(),
  failureHash: text('failure_hash'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
  finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check('workshop_publication_attempts_id_v7', uuidV7Check(table.attemptId)),
  check(
    'workshop_publication_attempts_failure_shape',
    sql`(${table.failureEnvelope} is null) = (${table.failureHash} is null)
      and (${table.failureHash} is null or ${sha256Check(table.failureHash)})
      and (${table.failureEnvelope} is null or ${versionedObjectEnvelopeCheck(table.failureEnvelope)})`,
  ),
  check(
    'workshop_publication_attempts_execution_shape',
    sql`((
      ${table.status} = 'pending'
      and (${table.workflowRunId} is null
        or char_length(${table.workflowRunId}) between 1 and 512)
      and ${table.generation} is null
      and ${table.leaseAcquiredAt} is null
      and ${table.leaseRenewedAt} is null
      and ${table.leaseExpiresAt} is null
      and ${table.startedAt} is null
      and ${table.finishedAt} is null
      and ${table.failureEnvelope} is null
    ) or (
      ${table.status} = 'running'
      and ${table.workflowRunId} is not null
      and char_length(${table.workflowRunId}) between 1 and 512
      and ${jsSafePositiveIntegerCheck(table.generation)}
      and ${table.leaseAcquiredAt} is not null
      and ${table.leaseRenewedAt} is not null
      and ${table.leaseExpiresAt} is not null
      and ${table.startedAt} is not null
      and ${table.finishedAt} is null
      and ${table.failureEnvelope} is null
    ) or (
      ${table.status} = 'failed'
      and ${table.finishedAt} is not null
      and ${table.failureEnvelope} is not null
      and (
        (${table.workflowRunId} is null
          and ${table.generation} is null
          and ${table.leaseAcquiredAt} is null
          and ${table.leaseRenewedAt} is null
          and ${table.leaseExpiresAt} is null
          and ${table.startedAt} is null)
        or (${table.workflowRunId} is not null
          and char_length(${table.workflowRunId}) between 1 and 512
          and ${table.generation} is null
          and ${table.leaseAcquiredAt} is null
          and ${table.leaseRenewedAt} is null
          and ${table.leaseExpiresAt} is null
          and ${table.startedAt} is null)
        or (${table.workflowRunId} is not null
          and char_length(${table.workflowRunId}) between 1 and 512
          and ${jsSafePositiveIntegerCheck(table.generation)}
          and ${table.leaseAcquiredAt} is not null
          and ${table.leaseRenewedAt} is not null
          and ${table.leaseExpiresAt} is not null
          and ${table.startedAt} is not null)
      )
    ) or (
      ${table.status} = 'succeeded'
      and ${table.workflowRunId} is not null
      and char_length(${table.workflowRunId}) between 1 and 512
      and ${jsSafePositiveIntegerCheck(table.generation)}
      and ${table.leaseAcquiredAt} is not null
      and ${table.leaseRenewedAt} is not null
      and ${table.leaseExpiresAt} is not null
      and ${table.startedAt} is not null
      and ${table.finishedAt} is not null
      and ${table.failureEnvelope} is null
    )) is true`,
  ),
  check(
    'workshop_publication_attempts_lease_window',
    sql`(${table.leaseRenewedAt} is null or (
      ${table.leaseRenewedAt} >= ${table.leaseAcquiredAt}
      and ${table.leaseExpiresAt} > ${table.leaseRenewedAt}
      and ${table.leaseExpiresAt} <= ${table.leaseRenewedAt} + interval '15 minutes'
    )) is true`,
  ),
  check(
    'workshop_publication_attempts_timestamps',
    sql`(${table.updatedAt} >= ${table.createdAt}
      and (${table.startedAt} is null or ${table.startedAt} >= ${table.createdAt})
      and (${table.finishedAt} is null
        or ${table.finishedAt} >= coalesce(${table.startedAt}, ${table.createdAt}))) is true`,
  ),
  unique('workshop_publication_attempts_publication_attempt_unique')
    .on(table.releasePublicationId, table.attemptId),
  unique('workshop_publication_attempts_fence_unique').on(
    table.releasePublicationId,
    table.attemptId,
    table.workflowRunId,
    table.generation,
  ),
  uniqueIndex('workshop_publication_attempts_initial_unique')
    .on(table.releasePublicationId)
    .where(sql`${table.reason} = 'initial'`),
  uniqueIndex('workshop_publication_attempts_generation_unique')
    .on(table.releasePublicationId, table.generation)
    .where(sql`${table.generation} is not null`),
  uniqueIndex('workshop_publication_attempts_workflow_run_unique')
    .on(table.workflowRunId)
    .where(sql`${table.workflowRunId} is not null`),
  uniqueIndex('workshop_publication_attempts_active_unique')
    .on(table.releasePublicationId)
    .where(sql`${table.status} in ('pending', 'running')`),
  index('workshop_publication_attempts_publication_created_idx')
    .on(table.releasePublicationId, table.createdAt),
]);

export const workshopReleasePublicationObjects = pgTable(
  'workshop_release_publication_objects',
  {
    objectId: uuid('object_id').primaryKey(),
    releasePublicationId: uuid('release_publication_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    buildPlanHash: text('build_plan_hash').notNull(),
    objectInventoryHash: text('object_inventory_hash').notNull(),
    packageRecordId: uuid('package_record_id').notNull(),
    packageId: text('package_id').notNull(),
    version: text('version').notNull(),
    kind: workshopPublicationObjectKind('kind').notNull(),
    assetId: uuid('asset_id'),
    environment: workshopBlobEnvironment('environment').notNull(),
    store: text('store', { enum: ['public', 'private'] }).notNull().default('public'),
    storeIdentity: text('store_identity').notNull(),
    publicOrigin: text('public_origin').notNull(),
    pathname: text('pathname').notNull(),
    blobId: text('blob_id'),
    sha256: text('sha256'),
    byteLength: bigint('byte_length', { mode: 'number' }),
    normalizerVersion: text('normalizer_version'),
    mimeType: text('mime_type').notNull(),
    width: integer('width'),
    height: integer('height'),
    blurDataUrl: text('blur_data_url'),
    status: workshopPublicationObjectStatus('status').notNull().default('planned'),
    url: text('url'),
    downloadUrl: text('download_url'),
    etag: text('etag'),
    contentType: text('content_type'),
    updatedByAttemptId: uuid('updated_by_attempt_id').notNull(),
    updatedByGeneration: bigint('updated_by_generation', { mode: 'number' }).notNull(),
    updatedByWorkflowRunId: text('updated_by_workflow_run_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    writtenAt: timestamp('written_at', { withTimezone: true, mode: 'date' }),
    verifiedAt: timestamp('verified_at', { withTimezone: true, mode: 'date' }),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('workshop_release_publication_objects_id_v7', uuidV7Check(table.objectId)),
    check(
      'workshop_release_publication_objects_inventory',
      sql`${table.ordinal} between 0 and 100
        and ${sha256Check(table.buildPlanHash)}
        and ${sha256Check(table.objectInventoryHash)}`,
    ),
    check('workshop_release_publication_objects_version_format', packageVersionCheck(table.version)),
    check(
      'workshop_release_publication_objects_store',
      sql`((
        ${table.kind} = 'asset'
        and ${table.store} = 'public'
        and ${publicationStoreCheck(table.environment, table.storeIdentity)}
      ) or (
        ${table.kind} = 'artifact'
        and (
          (${table.store} = 'public'
            and ${publicationStoreCheck(table.environment, table.storeIdentity)})
          or (${table.store} = 'private'
            and ${publicationPrivateStoreCheck(table.environment, table.storeIdentity)})
        )
      )) is true`,
    ),
    check(
      'workshop_release_publication_objects_pathname',
      sql`(octet_length(${table.pathname}) between 1 and 512
        and ${table.pathname} = 'packages/' || ${table.packageRecordId}::text
          || '/releases/' || ${table.version} || '/'
          || case when ${table.kind} = 'artifact'
            then 'artifact.dymod'
            else 'assets/' || ${table.sha256} || '.webp' end) is true`,
    ),
    check(
      'workshop_release_publication_objects_origin',
      sql`${table.publicOrigin} ~ '^https://[^/?#]+$'
        and char_length(${table.publicOrigin}) <= 2048`,
    ),
    check(
      'workshop_release_publication_objects_descriptor',
      sql`((
        ${table.kind} = 'asset'
        and ${table.assetId} is not null
        and ${table.blobId} is not null
        and ${table.blobId} = 'sha256:' || ${table.sha256}
        and ${sha256Check(table.sha256)}
        and ${jsSafePositiveIntegerCheck(table.byteLength)}
        and ${table.normalizerVersion} in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2',
          'sharp-static-cover-webp-v1'
        )
        and ${table.mimeType} = 'image/webp'
        and ${table.width} > 0
        and ${table.height} > 0
        and ${table.blurDataUrl}
          ~ ('^data:image/webp' || chr(59)
            || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')
        and char_length(${table.blurDataUrl}) <= 2048
      ) or (
        ${table.kind} = 'artifact'
        and ${table.assetId} is null
        and ${table.blobId} is null
        and ${table.normalizerVersion} is null
        and ${table.width} is null
        and ${table.height} is null
        and ${table.blurDataUrl} is null
        and (
          (${table.sha256} is null and ${table.byteLength} is null)
          or (${sha256Check(table.sha256)}
            and ${jsSafePositiveIntegerCheck(table.byteLength)})
        )
      )) is true`,
    ),
    check(
      'workshop_release_publication_objects_provider_identity',
      sql`((
        ${table.status} = 'planned'
        and ${table.url} is null
        and ${table.downloadUrl} is null
        and ${table.etag} is null
        and ${table.contentType} is null
        and ${table.writtenAt} is null
        and ${table.verifiedAt} is null
      ) or (
        ${table.status} = 'written'
        and ${table.url} is not null
        and ((${table.store} = 'public' and ${table.downloadUrl} is not null)
          or (${table.store} = 'private' and ${table.downloadUrl} is null))
        and ${table.etag} is not null
        and ${table.contentType} is not null
        and ${table.writtenAt} is not null
        and ${table.verifiedAt} is null
      ) or (
        ${table.status} = 'verified'
        and ${table.url} is not null
        and ((${table.store} = 'public' and ${table.downloadUrl} is not null)
          or (${table.store} = 'private' and ${table.downloadUrl} is null))
        and ${table.etag} is not null
        and ${table.contentType} is not null
        and ${table.writtenAt} is not null
        and ${table.verifiedAt} is not null
      )) is true`,
    ),
    check(
      'workshop_release_publication_objects_timestamps',
      sql`(${table.updatedAt} >= ${table.createdAt}
        and (${table.writtenAt} is null or ${table.writtenAt} >= ${table.createdAt})
        and (${table.verifiedAt} is null
          or ${table.verifiedAt} >= ${table.writtenAt})) is true`,
    ),
    check(
      'workshop_release_publication_objects_generation_range',
      jsSafePositiveIntegerCheck(table.updatedByGeneration),
    ),
    foreignKey({
      name: 'workshop_release_publication_objects_publication_fk',
      columns: [
        table.releasePublicationId,
        table.packageRecordId,
        table.packageId,
        table.version,
      ],
      foreignColumns: [
        workshopReleasePublications.releasePublicationId,
        workshopReleasePublications.packageRecordId,
        workshopReleasePublications.packageId,
        workshopReleasePublications.version,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_release_publication_objects_attempt_fence_fk',
      columns: [
        table.releasePublicationId,
        table.updatedByAttemptId,
        table.updatedByWorkflowRunId,
        table.updatedByGeneration,
      ],
      foreignColumns: [
        workshopPublicationAttempts.releasePublicationId,
        workshopPublicationAttempts.attemptId,
        workshopPublicationAttempts.workflowRunId,
        workshopPublicationAttempts.generation,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'workshop_release_publication_objects_asset_fk',
      columns: [table.packageRecordId, table.assetId],
      foreignColumns: [
        workshopPackageAssetIdentities.packageRecordId,
        workshopPackageAssetIdentities.assetId,
      ],
    }).onDelete('no action'),
    unique('workshop_release_publication_objects_publication_object_unique')
      .on(table.releasePublicationId, table.objectId),
    unique('workshop_release_publication_objects_ordinal_unique')
      .on(table.releasePublicationId, table.ordinal),
    uniqueIndex('workshop_release_publication_objects_destination_unique')
      .on(table.environment, table.storeIdentity, table.pathname),
    uniqueIndex('workshop_release_publication_objects_publication_path_unique')
      .on(table.releasePublicationId, table.pathname),
    uniqueIndex('workshop_release_publication_objects_asset_unique')
      .on(table.releasePublicationId, table.assetId)
      .where(sql`${table.kind} = 'asset'`),
    uniqueIndex('workshop_release_publication_objects_blob_unique')
      .on(table.releasePublicationId, table.blobId)
      .where(sql`${table.kind} = 'asset'`),
    uniqueIndex('workshop_release_publication_objects_asset_sha_unique')
      .on(table.releasePublicationId, table.sha256)
      .where(sql`${table.kind} = 'asset'`),
    index('workshop_release_publication_objects_status_idx')
      .on(table.releasePublicationId, table.status),
  ],
);

export const workshopPublicationBuilds = pgTable('workshop_publication_builds', {
  buildId: uuid('build_id').primaryKey(),
  releasePublicationId: uuid('release_publication_id').notNull(),
  plannedReleaseId: uuid('planned_release_id').notNull(),
  attemptId: uuid('attempt_id').notNull(),
  generation: bigint('generation', { mode: 'number' }).notNull(),
  workflowRunId: text('workflow_run_id').notNull(),
  artifactObjectId: uuid('artifact_object_id').notNull(),
  buildPlanHash: text('build_plan_hash').notNull(),
  buildProfileHash: text('build_profile_hash').notNull(),
  objectInventoryHash: text('object_inventory_hash').notNull(),
  buildEnvelope: jsonb('build_envelope').notNull().$type<unknown>(),
  buildHash: text('build_hash').notNull(),
  builtAt: timestamp('built_at', { withTimezone: true, mode: 'date' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check('workshop_publication_builds_id_v7', uuidV7Check(table.buildId)),
  check('workshop_publication_builds_release_id_v7', uuidV7Check(table.plannedReleaseId)),
  check(
    'workshop_publication_builds_hashes',
    sql`${jsSafePositiveIntegerCheck(table.generation)}
      and char_length(${table.workflowRunId}) between 1 and 512
      and ${sha256Check(table.buildPlanHash)}
      and ${sha256Check(table.buildProfileHash)}
      and ${sha256Check(table.objectInventoryHash)}
      and ${sha256Check(table.buildHash)}
      and ${versionedObjectEnvelopeCheck(table.buildEnvelope)}
      and ${table.buildEnvelope} ->> 'schemaVersion' = '1'
      and ${table.builtAt} >= ${table.createdAt}`,
  ),
  foreignKey({
    name: 'workshop_publication_builds_publication_fk',
    columns: [table.releasePublicationId, table.plannedReleaseId],
    foreignColumns: [
      workshopReleasePublications.releasePublicationId,
      workshopReleasePublications.plannedReleaseId,
    ],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_publication_builds_attempt_fence_fk',
    columns: [
      table.releasePublicationId,
      table.attemptId,
      table.workflowRunId,
      table.generation,
    ],
    foreignColumns: [
      workshopPublicationAttempts.releasePublicationId,
      workshopPublicationAttempts.attemptId,
      workshopPublicationAttempts.workflowRunId,
      workshopPublicationAttempts.generation,
    ],
  }).onDelete('restrict'),
  foreignKey({
    name: 'workshop_publication_builds_artifact_object_fk',
    columns: [table.releasePublicationId, table.artifactObjectId],
    foreignColumns: [
      workshopReleasePublicationObjects.releasePublicationId,
      workshopReleasePublicationObjects.objectId,
    ],
  }).onDelete('restrict'),
  unique('workshop_publication_builds_publication_unique').on(table.releasePublicationId),
  unique('workshop_publication_builds_planned_release_unique').on(table.plannedReleaseId),
  unique('workshop_publication_builds_publication_build_unique')
    .on(table.releasePublicationId, table.buildId),
]);

export const workshopPackageReleases = pgTable('workshop_package_releases', {
  releaseId: uuid('release_id').primaryKey(),
  releasePublicationId: uuid('release_publication_id').notNull(),
  buildId: uuid('build_id').notNull(),
  approvalDecisionId: uuid('approval_decision_id').notNull(),
  submissionId: uuid('submission_id').notNull(),
  packageRecordId: uuid('package_record_id').notNull(),
  workItemId: uuid('work_item_id').notNull(),
  snapshotId: uuid('snapshot_id').notNull(),
  snapshotHash: text('snapshot_hash').notNull(),
  validationRunId: uuid('validation_run_id').notNull(),
  rulesetVersion: text('ruleset_version').notNull(),
  rulesetManifestHash: text('ruleset_manifest_hash').notNull(),
  reportHash: text('report_hash').notNull(),
  contentHash: text('content_hash').notNull(),
  packageId: text('package_id').notNull(),
  version: text('version').notNull(),
  /** Immutable, bounded public summary projection; never re-read from the full snapshot. */
  displayName: text('display_name').notNull(),
  summary: text('summary').notNull(),
  baseReleaseId: uuid('base_release_id'),
  environment: workshopBlobEnvironment('environment').notNull(),
  buildPlanEnvelope: jsonb('build_plan_envelope').notNull().$type<unknown>(),
  buildPlanHash: text('build_plan_hash').notNull(),
  buildEnvelope: jsonb('build_envelope').notNull().$type<unknown>(),
  buildHash: text('build_hash').notNull(),
  buildProfileHash: text('build_profile_hash').notNull(),
  authoringSnapshotHash: text('authoring_snapshot_hash').notNull(),
  manifestEnvelope: jsonb('manifest_envelope').notNull().$type<unknown>(),
  manifestHash: text('manifest_hash').notNull(),
  manifestByteLength: bigint('manifest_byte_length', { mode: 'number' }).notNull(),
  signatureAlgorithm: text('signature_algorithm').notNull(),
  signingKeyId: text('signing_key_id').notNull(),
  trustDomain: text('trust_domain').notNull(),
  artifactObjectId: uuid('artifact_object_id').notNull(),
  artifactStore: text('artifact_store', {
    enum: ['public', 'private'],
  }).notNull().default('public'),
  artifactStoreIdentity: text('artifact_store_identity').notNull(),
  artifactPathname: text('artifact_pathname').notNull(),
  artifactUrl: text('artifact_url').notNull(),
  artifactDownloadUrl: text('artifact_download_url'),
  artifactEtag: text('artifact_etag').notNull(),
  artifactSha256: text('artifact_sha256').notNull(),
  artifactByteLength: bigint('artifact_byte_length', { mode: 'number' }).notNull(),
  artifactContentType: text('artifact_content_type').notNull(),
  publishedAt: timestamp('published_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  yankedAt: timestamp('yanked_at', { withTimezone: true, mode: 'date' }),
  yankedByProfileId: uuid('yanked_by_profile_id').references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  availabilityRevision: bigint('availability_revision', { mode: 'number' })
    .notNull()
    .default(0),
  availabilityUpdatedAt: timestamp('availability_updated_at', {
    withTimezone: true,
    mode: 'date',
  }).notNull().defaultNow(),
}, (table) => [
  check('workshop_package_releases_id_v7', uuidV7Check(table.releaseId)),
  check('workshop_package_releases_version_format', packageVersionCheck(table.version)),
  check(
    'workshop_package_releases_public_summary',
    sql`char_length(${table.displayName}) between 1 and 120
      and char_length(${table.summary}) between 1 and 120
      and btrim(${table.displayName}) = ${table.displayName}
      and btrim(${table.summary}) = ${table.summary}
      and position(chr(13) in ${table.displayName}) = 0
      and position(chr(13) in ${table.summary}) = 0`,
  ),
  check(
    'workshop_package_releases_hashes',
    sql`${sha256Check(table.snapshotHash)}
      and ${sha256Check(table.rulesetManifestHash)}
      and ${sha256Check(table.reportHash)}
      and ${sha256Check(table.contentHash)}
      and ${sha256Check(table.buildPlanHash)}
      and ${sha256Check(table.buildHash)}
      and ${sha256Check(table.buildProfileHash)}
      and ${sha256Check(table.authoringSnapshotHash)}
      and ${sha256Check(table.manifestHash)}
      and ${sha256Check(table.artifactSha256)}`,
  ),
  check(
    'workshop_package_releases_envelopes',
    sql`(${versionedObjectEnvelopeCheck(table.buildPlanEnvelope)}
      and ${table.buildPlanEnvelope} ->> 'schemaVersion' = '2'
      and ${table.buildPlanEnvelope} #>> '{data,configuration}' = 'configured'
      and ${versionedObjectEnvelopeCheck(table.buildEnvelope)}
      and jsonb_typeof(${table.manifestEnvelope}) = 'object'
      and jsonb_typeof(${table.manifestEnvelope} -> 'schemaVersion') = 'number'
      and jsonb_typeof(${table.manifestEnvelope} -> 'payload') = 'object'
      and jsonb_typeof(${table.manifestEnvelope} -> 'signature') = 'object') is true`,
  ),
  check(
    'workshop_package_releases_artifact',
    sql`${jsSafePositiveIntegerCheck(table.manifestByteLength)}
      and ${jsSafePositiveIntegerCheck(table.artifactByteLength)}
      and ${table.signatureAlgorithm} = 'Ed25519'
      and char_length(${table.signingKeyId}) between 1 and 64
      and ${table.trustDomain} = ${table.environment}::text
      and (
        (${table.artifactStore} = 'public'
          and ${publicationStoreCheck(table.environment, table.artifactStoreIdentity)}
          and ${table.artifactDownloadUrl} is not null)
        or (${table.artifactStore} = 'private'
          and ${publicationPrivateStoreCheck(table.environment, table.artifactStoreIdentity)}
          and ${table.artifactDownloadUrl} is null)
      )
      and ${table.artifactPathname} = 'packages/' || ${table.packageRecordId}::text
        || '/releases/' || ${table.version} || '/artifact.dymod'`,
  ),
  check(
    'workshop_package_releases_yank_pair',
    sql`(${table.yankedAt} is null) = (${table.yankedByProfileId} is null)`,
  ),
  check(
    'workshop_package_releases_availability_revision_range',
    jsSafeNonnegativeIntegerCheck(table.availabilityRevision),
  ),
  check(
    'workshop_package_releases_availability_time',
    sql`${table.yankedAt} is null or (
      ${table.availabilityUpdatedAt} >= ${table.publishedAt}
      and ${table.yankedAt} = ${table.availabilityUpdatedAt}
    )`,
  ),
  foreignKey({
    name: 'workshop_package_releases_package_fk',
    columns: [table.packageRecordId, table.packageId],
    foreignColumns: [workshopPackages.packageRecordId, workshopPackages.packageId],
  }).onDelete('restrict'),
  foreignKey({
    name: 'workshop_package_releases_publication_fk',
    columns: [
      table.releasePublicationId,
      table.approvalDecisionId,
      table.submissionId,
      table.packageRecordId,
      table.workItemId,
      table.snapshotId,
      table.snapshotHash,
      table.contentHash,
      table.packageId,
      table.version,
    ],
    foreignColumns: [
      workshopReleasePublications.releasePublicationId,
      workshopReleasePublications.approvalDecisionId,
      workshopReleasePublications.submissionId,
      workshopReleasePublications.packageRecordId,
      workshopReleasePublications.workItemId,
      workshopReleasePublications.snapshotId,
      workshopReleasePublications.snapshotHash,
      workshopReleasePublications.contentHash,
      workshopReleasePublications.packageId,
      workshopReleasePublications.version,
    ],
  }).onDelete('restrict'),
  foreignKey({
    name: 'workshop_package_releases_planned_identity_fk',
    columns: [table.releasePublicationId, table.releaseId],
    foreignColumns: [
      workshopReleasePublications.releasePublicationId,
      workshopReleasePublications.plannedReleaseId,
    ],
  }).onDelete('restrict'),
  foreignKey({
    name: 'workshop_package_releases_build_fk',
    columns: [table.releasePublicationId, table.buildId],
    foreignColumns: [
      workshopPublicationBuilds.releasePublicationId,
      workshopPublicationBuilds.buildId,
    ],
  }).onDelete('restrict'),
  foreignKey({
    name: 'workshop_package_releases_artifact_object_fk',
    columns: [table.releasePublicationId, table.artifactObjectId],
    foreignColumns: [
      workshopReleasePublicationObjects.releasePublicationId,
      workshopReleasePublicationObjects.objectId,
    ],
  }).onDelete('restrict'),
  unique('workshop_package_releases_package_release_unique')
    .on(table.packageRecordId, table.releaseId),
  unique('workshop_package_releases_publication_unique').on(table.releasePublicationId),
  unique('workshop_package_releases_package_version_unique')
    .on(table.packageRecordId, table.version),
  unique('workshop_package_releases_public_identity_unique')
    .on(table.packageId, table.version),
  unique('workshop_package_releases_artifact_object_unique').on(table.artifactObjectId),
  unique('workshop_package_releases_build_unique').on(table.buildId),
  index('workshop_package_releases_package_published_idx')
    .on(table.packageRecordId, table.publishedAt.desc(), table.releaseId.desc()),
  index('workshop_package_releases_catalog_idx')
    .on(table.publishedAt.desc(), table.packageId.asc()),
  index('workshop_package_releases_available_package_idx')
    .on(table.packageRecordId, table.publishedAt.desc(), table.releaseId.desc())
    .where(sql`${table.yankedAt} is null`),
  index('workshop_package_releases_yanked_idx')
    .on(table.yankedAt.desc(), table.releaseId)
    .where(sql`${table.yankedAt} is not null`),
]);

registerWorkshopPackageReleaseReference({
  packageRecordId: workshopPackageReleases.packageRecordId,
  releaseId: workshopPackageReleases.releaseId,
});

export const workshopPackageReleaseAuthoringSnapshots = pgTable(
  'workshop_package_release_authoring_snapshots',
  {
    releaseId: uuid('release_id').primaryKey(),
    packageRecordId: uuid('package_record_id').notNull(),
    sourceSubmissionId: uuid('source_submission_id').notNull(),
    sourceContentHash: text('source_content_hash').notNull(),
    snapshotEnvelope: jsonb('snapshot_envelope').notNull().$type<unknown>(),
    snapshotHash: text('snapshot_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'workshop_package_release_authoring_snapshots_hashes',
      sql`${sha256Check(table.sourceContentHash)} and ${sha256Check(table.snapshotHash)}`,
    ),
    check(
      'workshop_package_release_authoring_snapshots_envelope',
      sql`(${versionedObjectEnvelopeCheck(table.snapshotEnvelope)}
        and ${table.snapshotEnvelope} ->> 'schemaVersion' = '1'
        and ${table.snapshotEnvelope} #>> '{data,releaseId}' = ${table.releaseId}::text
        and ${table.snapshotEnvelope} #>> '{data,packageRecordId}'
          = ${table.packageRecordId}::text
        and ${table.snapshotEnvelope} #>> '{data,sourceSubmissionId}'
          = ${table.sourceSubmissionId}::text
        and ${table.snapshotEnvelope} #>> '{data,sourceContentHash}'
          = ${table.sourceContentHash}) is true`,
    ),
    foreignKey({
      name: 'workshop_package_release_authoring_snapshots_release_fk',
      columns: [table.packageRecordId, table.releaseId],
      foreignColumns: [
        workshopPackageReleases.packageRecordId,
        workshopPackageReleases.releaseId,
      ],
    }).onDelete('cascade'),
    unique('workshop_package_release_authoring_snapshots_submission_unique')
      .on(table.sourceSubmissionId),
  ],
);

export const workshopPackageReleaseRelations = pgTable(
  'workshop_package_release_relations',
  {
    releaseId: uuid('release_id').notNull(),
    packageRecordId: uuid('package_record_id').notNull(),
    relationKind: workshopPackageReleaseRelationKind('relation_kind').notNull(),
    targetKind: workshopPackageReleaseRelationTargetKind('target_kind').notNull(),
    targetId: text('target_id').notNull(),
    targetPackageRecordId: uuid('target_package_record_id'),
    versionRange: text('version_range').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'workshop_package_release_relations_pk',
      columns: [table.releaseId, table.relationKind, table.targetId],
    }),
    check(
      'workshop_package_release_relations_target_shape',
      sql`(${table.targetKind} = 'component' and ${table.targetPackageRecordId} is null)
        or (${table.targetKind} = 'package' and ${table.targetPackageRecordId} is not null)`,
    ),
    check(
      'workshop_package_release_relations_values',
      sql`char_length(${table.targetId}) between 1 and 255
        and char_length(${table.versionRange}) between 1 and 255`,
    ),
    foreignKey({
      name: 'workshop_package_release_relations_release_fk',
      columns: [table.packageRecordId, table.releaseId],
      foreignColumns: [
        workshopPackageReleases.packageRecordId,
        workshopPackageReleases.releaseId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_package_release_relations_target_package_fk',
      columns: [table.targetPackageRecordId, table.targetId],
      foreignColumns: [workshopPackages.packageRecordId, workshopPackages.packageId],
    }).onDelete('restrict'),
    index('workshop_package_release_relations_target_idx')
      .on(table.targetKind, table.targetId),
  ],
);

export const workshopPackageReleaseEntries = pgTable(
  'workshop_package_release_entries',
  {
    releaseId: uuid('release_id').notNull(),
    packageRecordId: uuid('package_record_id').notNull(),
    entryId: uuid('entry_id').notNull(),
    kind: workshopPackageReleaseEntryKind('kind').notNull(),
    orderGroup: workshopPackageReleaseEntryOrderGroup('order_group').notNull(),
    ordinal: integer('ordinal').notNull(),
    archivePath: text('archive_path').notNull(),
    defaultEnabled: boolean('default_enabled').notNull(),
    contentHash: text('content_hash').notNull(),
    byteLength: bigint('byte_length', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({
      name: 'workshop_package_release_entries_pk',
      columns: [table.releaseId, table.entryId],
    }),
    check(
      'workshop_package_release_entries_order_shape',
      sql`${table.ordinal} >= 0
        and ${jsSafePositiveIntegerCheck(table.byteLength)}
        and ${sha256Check(table.contentHash)}
        and (
          (${table.kind} in ('worldbook', 'character') and ${table.orderGroup} = 'worldbook')
          or (${table.kind} = 'regex' and ${table.orderGroup} = 'regex')
        )`,
    ),
    check(
      'workshop_package_release_entries_path',
      sql`${table.archivePath} ~ '^(worldbooks|characters|regex)/entry_[0-9a-f-]+\\.json$'
        and octet_length(${table.archivePath}) <= 240`,
    ),
    foreignKey({
      name: 'workshop_package_release_entries_release_fk',
      columns: [table.packageRecordId, table.releaseId],
      foreignColumns: [
        workshopPackageReleases.packageRecordId,
        workshopPackageReleases.releaseId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_package_release_entries_identity_fk',
      columns: [table.packageRecordId, table.entryId],
      foreignColumns: [
        workshopPackageEntryIdentities.packageRecordId,
        workshopPackageEntryIdentities.entryId,
      ],
    }).onDelete('restrict'),
    unique('workshop_package_release_entries_order_unique')
      .on(table.releaseId, table.orderGroup, table.ordinal),
    unique('workshop_package_release_entries_path_unique')
      .on(table.releaseId, table.archivePath),
  ],
);

export const workshopPackageReleaseAssets = pgTable(
  'workshop_package_release_assets',
  {
    releaseId: uuid('release_id').notNull(),
    packageRecordId: uuid('package_record_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    objectId: uuid('object_id').notNull(),
    label: text('label').notNull(),
    virtualPath: text('virtual_path').notNull(),
    blobId: text('blob_id').notNull(),
    sha256: text('sha256').notNull(),
    normalizerVersion: text('normalizer_version').notNull(),
    mimeType: text('mime_type').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    byteLength: bigint('byte_length', { mode: 'number' }).notNull(),
    blurDataUrl: text('blur_data_url').notNull(),
    storeIdentity: text('store_identity').notNull(),
    pathname: text('pathname').notNull(),
    url: text('url').notNull(),
    downloadUrl: text('download_url').notNull(),
    etag: text('etag').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'workshop_package_release_assets_pk',
      columns: [table.releaseId, table.assetId],
    }),
    check(
      'workshop_package_release_assets_identity',
      sql`${table.blobId} = 'sha256:' || ${table.sha256}
        and ${sha256Check(table.sha256)}
        and ${table.normalizerVersion} in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2',
          'sharp-static-cover-webp-v1'
        )
        and ${table.mimeType} = 'image/webp'
        and ${table.width} > 0
        and ${table.height} > 0
        and ${jsSafePositiveIntegerCheck(table.byteLength)}
        and ${table.blurDataUrl}
          ~ ('^data:image/webp' || chr(59)
            || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')
        and char_length(${table.blurDataUrl}) <= 2048
        and octet_length(${table.virtualPath}) between 1 and 240`,
    ),
    foreignKey({
      name: 'workshop_package_release_assets_release_fk',
      columns: [table.packageRecordId, table.releaseId],
      foreignColumns: [
        workshopPackageReleases.packageRecordId,
        workshopPackageReleases.releaseId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_package_release_assets_identity_fk',
      columns: [table.packageRecordId, table.assetId],
      foreignColumns: [
        workshopPackageAssetIdentities.packageRecordId,
        workshopPackageAssetIdentities.assetId,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'workshop_package_release_assets_object_fk',
      columns: [table.objectId],
      foreignColumns: [workshopReleasePublicationObjects.objectId],
    }).onDelete('restrict'),
    unique('workshop_package_release_assets_object_unique').on(table.objectId),
    unique('workshop_package_release_assets_path_unique')
      .on(table.releaseId, table.virtualPath),
    unique('workshop_package_release_assets_blob_unique')
      .on(table.releaseId, table.blobId),
    unique('workshop_package_release_assets_sha_unique')
      .on(table.releaseId, table.sha256),
  ],
);

export const workshopBlobCleanupBatches = pgTable('workshop_blob_cleanup_batches', {
  cleanupBatchId: uuid('cleanup_batch_id').primaryKey(),
  sourcePackageRecordId: uuid('source_package_record_id').notNull(),
  environment: workshopBlobEnvironment('environment').notNull(),
  store: text('store').notNull().default('public'),
  storeIdentity: text('store_identity').notNull(),
  status: workshopBlobCleanupStatus('status').notNull(),
  sourcePublicationCount: integer('source_publication_count').notNull(),
  itemCount: integer('item_count').notNull(),
  deletedItemCount: integer('deleted_item_count').notNull().default(0),
  runCount: integer('run_count').notNull(),
  terminatedRunCount: integer('terminated_run_count').notNull().default(0),
  failureEnvelope: jsonb('failure_envelope').$type<unknown>(),
  failureHash: text('failure_hash'),
  requestedAt: timestamp('requested_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
  finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check('workshop_blob_cleanup_batches_id_v7', uuidV7Check(table.cleanupBatchId)),
  check(
    'workshop_blob_cleanup_batches_store',
    sql`((${table.store} = 'public'
        and ${publicationStoreCheck(table.environment, table.storeIdentity)})
      or (${table.store} = 'mixed'
        and ${table.storeIdentity} = 'workshop-publication-mixed-v1'))`,
  ),
  check(
    'workshop_blob_cleanup_batches_counts',
    sql`${table.sourcePublicationCount} > 0
      and ${table.itemCount} between 0 and 102
      and ${table.deletedItemCount} between 0 and ${table.itemCount}
      and ${table.runCount} >= 0
      and ${table.terminatedRunCount} between 0 and ${table.runCount}`,
  ),
  check(
    'workshop_blob_cleanup_batches_failure',
    sql`(((${table.failureEnvelope} is null) = (${table.failureHash} is null))
      and (${table.failureHash} is null or ${sha256Check(table.failureHash)})
      and (${table.failureEnvelope} is null or ${versionedObjectEnvelopeCheck(table.failureEnvelope)})
      and ((${table.status} = 'failed') = (${table.failureEnvelope} is not null))) is true`,
  ),
  check(
    'workshop_blob_cleanup_batches_state',
    sql`((${table.status} = 'waiting_for_workflows'
        and ${table.terminatedRunCount} < ${table.runCount}
        and ${table.startedAt} is null
        and ${table.finishedAt} is null)
      or (${table.status} = 'pending'
        and ${table.terminatedRunCount} = ${table.runCount}
        and ${table.startedAt} is null
        and ${table.finishedAt} is null)
      or (${table.status} in ('running', 'failed')
        and ${table.terminatedRunCount} = ${table.runCount}
        and ${table.startedAt} is not null
        and ((${table.status} = 'running' and ${table.finishedAt} is null)
          or (${table.status} = 'failed' and ${table.finishedAt} is not null)))
      or (${table.status} = 'succeeded'
        and ${table.terminatedRunCount} = ${table.runCount}
        and ${table.deletedItemCount} = ${table.itemCount}
        and ${table.startedAt} is not null
        and ${table.finishedAt} is not null)) is true`,
  ),
  unique('workshop_blob_cleanup_batches_package_unique').on(table.sourcePackageRecordId),
  index('workshop_blob_cleanup_batches_status_idx').on(table.status, table.updatedAt),
]);

export const workshopBlobCleanupSources = pgTable('workshop_blob_cleanup_sources', {
  cleanupBatchId: uuid('cleanup_batch_id').notNull().references(
    () => workshopBlobCleanupBatches.cleanupBatchId,
    { onDelete: 'cascade' },
  ),
  sourceReleasePublicationId: uuid('source_release_publication_id').notNull(),
}, (table) => [
  primaryKey({
    name: 'workshop_blob_cleanup_sources_pk',
    columns: [table.cleanupBatchId, table.sourceReleasePublicationId],
  }),
]);

export const workshopBlobCleanupItems = pgTable('workshop_blob_cleanup_items', {
  cleanupItemId: uuid('cleanup_item_id').primaryKey(),
  cleanupBatchId: uuid('cleanup_batch_id').notNull().references(
    () => workshopBlobCleanupBatches.cleanupBatchId,
    { onDelete: 'cascade' },
  ),
  sourceReleasePublicationId: uuid('source_release_publication_id').notNull(),
  sourceObjectId: uuid('source_object_id').notNull(),
  sourceObjectStatus: workshopPublicationObjectStatus('source_object_status').notNull(),
  ordinal: integer('ordinal').notNull(),
  buildPlanHash: text('build_plan_hash'),
  objectInventoryHash: text('object_inventory_hash'),
  ownerPackageRecordId: uuid('owner_package_record_id').notNull(),
  ownerPackageId: text('owner_package_id').notNull(),
  ownerVersion: text('owner_version').notNull(),
  kind: workshopBlobCleanupObjectKind('kind').notNull(),
  assetId: uuid('asset_id'),
  environment: workshopBlobEnvironment('environment').notNull(),
  store: text('store').notNull(),
  storeIdentity: text('store_identity').notNull(),
  publicOrigin: text('public_origin').notNull(),
  pathname: text('pathname').notNull(),
  url: text('url'),
  downloadUrl: text('download_url'),
  etag: text('etag'),
  blobId: text('blob_id'),
  sha256: text('sha256'),
  byteLength: bigint('byte_length', { mode: 'number' }),
  normalizerVersion: text('normalizer_version'),
  mimeType: text('mime_type').notNull(),
  contentType: text('content_type'),
  width: integer('width'),
  height: integer('height'),
  status: workshopBlobCleanupItemStatus('status').notNull().default('pending'),
  attemptCount: integer('attempt_count').notNull().default(0),
  failureEnvelope: jsonb('failure_envelope').$type<unknown>(),
  failureHash: text('failure_hash'),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check('workshop_blob_cleanup_items_id_v7', uuidV7Check(table.cleanupItemId)),
  check(
    'workshop_blob_cleanup_items_store',
    sql`((${table.kind} in ('asset', 'registry_release_document')
        and ${table.store} = 'public'
        and ${publicationStoreCheck(table.environment, table.storeIdentity)})
      or (${table.kind} = 'artifact'
        and (
          (${table.store} = 'public'
            and ${publicationStoreCheck(table.environment, table.storeIdentity)})
          or (${table.store} = 'private'
            and ${publicationPrivateStoreCheck(table.environment, table.storeIdentity)})
        )))`,
  ),
    check(
      'workshop_blob_cleanup_items_source_identity',
    sql`(${table.ordinal} between 0 and 101
      and ${packageVersionCheck(table.ownerVersion)}
      and (${table.sha256} is null) = (${table.byteLength} is null)
      and (${table.byteLength} is null
        or ${jsSafePositiveIntegerCheck(table.byteLength)})
      and (${table.sha256} is null or ${sha256Check(table.sha256)})
      and (${table.kind} = 'asset'
        and ${sha256Check(table.buildPlanHash)}
        and ${sha256Check(table.objectInventoryHash)}
        and ${table.assetId} is not null
        and ${table.blobId} = 'sha256:' || ${table.sha256}
        and ${table.sha256} is not null
        and ${table.normalizerVersion} in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2',
          'sharp-static-cover-webp-v1'
        )
        and ${table.width} > 0
        and ${table.height} > 0
        and ${table.mimeType} = 'image/webp'
        or ${table.kind} = 'artifact'
        and ${sha256Check(table.buildPlanHash)}
        and ${sha256Check(table.objectInventoryHash)}
        and ${table.assetId} is null
        and ${table.blobId} is null
        and ${table.normalizerVersion} is null
        and ${table.width} is null
        and ${table.height} is null
        or ${table.kind} = 'registry_release_document'
        and ${table.buildPlanHash} is null
        and ${table.objectInventoryHash} is null
        and ${table.assetId} is null
        and ${table.blobId} is null
        and ${table.sha256} is not null
        and ${table.normalizerVersion} is null
        and ${table.width} is null
        and ${table.height} is null
        and ${table.mimeType} = 'application/json'
        and ${table.pathname} = 'packages/' || ${table.ownerPackageRecordId}::text
          || '/releases/' || ${table.ownerVersion} || '/release-document.json')
      and (
        (${table.url} is null
          and ${table.downloadUrl} is null
          and ${table.etag} is null
          and ${table.contentType} is null)
        or (${table.url} ~ '^https://[^/?#]+/'
          and right(${table.url}, octet_length(${table.pathname}) + 1)
            = '/' || ${table.pathname}
          and (
            (${table.store} = 'public'
              and split_part(${table.downloadUrl}, '?', 1) = ${table.url}
              and position('?' in ${table.downloadUrl}) > 0)
            or (${table.store} = 'private' and ${table.downloadUrl} is null)
          )
          and ${table.etag} is not null
          and ${table.contentType} = case
            when ${table.kind} = 'asset' then 'image/webp'
            when ${table.kind} = 'artifact' then 'application/octet-stream'
            else 'application/json'
          end)
      )
      and (${table.sourceObjectStatus} = 'planned' or ${table.url} is not null)) is true`,
  ),
  check(
    'workshop_blob_cleanup_items_state',
    sql`(${table.attemptCount} >= 0
      and (${table.status} = 'pending' or ${table.attemptCount} > 0)
      and ((${table.status} = 'failed') = (${table.failureEnvelope} is not null))
      and (${table.status} in ('deleting', 'deleted') or ${table.nextAttemptAt} is null
        or ${table.nextAttemptAt} >= ${table.updatedAt})
      and ((${table.status} = 'deleted') = (${table.deletedAt} is not null))
      and (${table.failureEnvelope} is null
        or ${versionedObjectEnvelopeCheck(table.failureEnvelope)})
      and (${table.failureHash} is null or ${sha256Check(table.failureHash)})
      and ((${table.failureEnvelope} is null) = (${table.failureHash} is null))) is true`,
  ),
  foreignKey({
    name: 'workshop_blob_cleanup_items_source_fk',
    columns: [table.cleanupBatchId, table.sourceReleasePublicationId],
    foreignColumns: [
      workshopBlobCleanupSources.cleanupBatchId,
      workshopBlobCleanupSources.sourceReleasePublicationId,
    ],
  }).onDelete('cascade'),
  unique('workshop_blob_cleanup_items_source_object_unique').on(table.sourceObjectId),
  unique('workshop_blob_cleanup_items_destination_unique')
    .on(table.environment, table.storeIdentity, table.pathname),
  index('workshop_blob_cleanup_items_retry_idx').on(table.status, table.nextAttemptAt),
]);

export const workshopBlobCleanupRuns = pgTable('workshop_blob_cleanup_runs', {
  cleanupRunId: uuid('cleanup_run_id').primaryKey(),
  cleanupBatchId: uuid('cleanup_batch_id').notNull().references(
    () => workshopBlobCleanupBatches.cleanupBatchId,
    { onDelete: 'cascade' },
  ),
  sourceReleasePublicationId: uuid('source_release_publication_id').notNull(),
  sourceAttemptId: uuid('source_attempt_id').notNull(),
  workflowRunId: text('workflow_run_id').notNull(),
  status: workshopBlobCleanupRunStatus('status').notNull().default('active'),
  registeredAt: timestamp('registered_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  terminalAt: timestamp('terminal_at', { withTimezone: true, mode: 'date' }),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check('workshop_blob_cleanup_runs_id_v7', uuidV7Check(table.cleanupRunId)),
  check(
    'workshop_blob_cleanup_runs_identity',
    sql`(char_length(${table.workflowRunId}) between 1 and 512
      and ((${table.status} = 'terminal') = (${table.terminalAt} is not null))
      and (${table.terminalAt} is null
        or ${table.terminalAt} >= ${table.registeredAt})) is true`,
  ),
  foreignKey({
    name: 'workshop_blob_cleanup_runs_source_fk',
    columns: [table.cleanupBatchId, table.sourceReleasePublicationId],
    foreignColumns: [
      workshopBlobCleanupSources.cleanupBatchId,
      workshopBlobCleanupSources.sourceReleasePublicationId,
    ],
  }).onDelete('cascade'),
  unique('workshop_blob_cleanup_runs_workflow_unique').on(table.workflowRunId),
  unique('workshop_blob_cleanup_runs_source_attempt_unique').on(table.sourceAttemptId),
  index('workshop_blob_cleanup_runs_waiting_idx').on(table.status, table.updatedAt),
]);
