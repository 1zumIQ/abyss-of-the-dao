import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopAuthoringDrafts } from './authoring';
import {
  workshopBlobEnvironment,
  workshopImageUploadIntentState,
  workshopPrivateImageObjectState,
} from './enums';
import {
  workshopPackageAssetIdentities,
  workshopPackages,
} from './packages';
import { workshopPublisherProfiles } from './profiles';
import { jsSafePositiveIntegerCheck, uuidV7Check } from './shared';

// These are PostgreSQL invariants and intentionally stay local to the schema
// boundary. The generated migration freezes the same V1 literals permanently.
const WORKSHOP_RAW_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE = 4_096;
const WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY = 2;
const WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY = 1;
const LEGACY_UPLOAD_RETENTION_POLICY_VERSION = 1;
const CURRENT_UPLOAD_RETENTION_POLICY_VERSION = 2;
export const workshopImageUploadIntents = pgTable('workshop_image_upload_intents', {
  uploadIntentId: uuid('upload_intent_id').primaryKey(),
  clientRequestId: uuid('client_request_id').notNull(),
  ownerProfileId: uuid('owner_profile_id').notNull(),
  packageRecordId: uuid('package_record_id'),
  draftId: uuid('draft_id'),
  environment: workshopBlobEnvironment('environment').notNull(),
  state: workshopImageUploadIntentState('state').notNull().default('reserved'),
  quarantinePathname: text('quarantine_pathname').notNull(),
  purpose: text('purpose').notNull().default('asset'),
  retentionPolicyVersion: smallint('retention_policy_version')
    .notNull()
    .default(CURRENT_UPLOAD_RETENTION_POLICY_VERSION),
  declaredByteLength: bigint('declared_byte_length', { mode: 'number' }).notNull(),
  uploadedByteLength: bigint('uploaded_byte_length', { mode: 'number' }),
  reservedBytes: bigint('reserved_bytes', { mode: 'number' }).notNull(),
  uploadedContentType: text('uploaded_content_type'),
  uploadedEtag: text('uploaded_etag'),
  privateObjectId: uuid('private_object_id').notNull(),
  leaseId: uuid('lease_id'),
  leaseAcquiredAt: timestamp('lease_acquired_at', { withTimezone: true, mode: 'date' }),
  leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true, mode: 'date' }),
  attemptCount: integer('attempt_count').notNull().default(0),
  failureCode: text('failure_code'),
  cleanupLeaseId: uuid('cleanup_lease_id'),
  cleanupLeaseAcquiredAt: timestamp('cleanup_lease_acquired_at', {
    withTimezone: true,
    mode: 'date',
  }),
  cleanupLeaseExpiresAt: timestamp('cleanup_lease_expires_at', {
    withTimezone: true,
    mode: 'date',
  }),
  cleanupAttemptCount: integer('cleanup_attempt_count').notNull().default(0),
  cleanupFailureCode: text('cleanup_failure_code'),
  cleanupNextAttemptAt: timestamp('cleanup_next_attempt_at', {
    withTimezone: true,
    mode: 'date',
  }),
  uploadTokenExpiresAt: timestamp('upload_token_expires_at', {
    withTimezone: true,
    mode: 'date',
  }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true, mode: 'date' }),
  readyAt: timestamp('ready_at', { withTimezone: true, mode: 'date' }),
  attachmentFingerprint: text('attachment_fingerprint'),
  attachedAssetId: uuid('attached_asset_id'),
  attachedDraftRevision: bigint('attached_draft_revision', { mode: 'number' }),
  attachedAt: timestamp('attached_at', { withTimezone: true, mode: 'date' }),
  rawDeletedAt: timestamp('raw_deleted_at', { withTimezone: true, mode: 'date' }),
  rawReconcileUntilAt: timestamp('raw_reconcile_until_at', {
    withTimezone: true,
    mode: 'date',
  }).notNull(),
  rawReconciledAt: timestamp('raw_reconciled_at', {
    withTimezone: true,
    mode: 'date',
  }),
  quotaReleasedAt: timestamp('quota_released_at', { withTimezone: true, mode: 'date' }),
  failedAt: timestamp('failed_at', { withTimezone: true, mode: 'date' }),
  expiredAt: timestamp('expired_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  check('workshop_upload_intents_id_v7', uuidV7Check(table.uploadIntentId)),
  check('workshop_upload_intents_client_request_id_v7', uuidV7Check(table.clientRequestId)),
  check('workshop_upload_intents_private_object_id_v7', uuidV7Check(table.privateObjectId)),
  check(
    'workshop_upload_intents_lease_id_v7',
    sql`${table.leaseId} is null or ${uuidV7Check(table.leaseId)}`,
  ),
  check(
    'workshop_upload_intents_quarantine_path',
    sql`${table.quarantinePathname}
      = 'quarantine/' || ${table.uploadIntentId}::text || '/source'`,
  ),
  check(
    'workshop_upload_intents_purpose',
    sql`${table.purpose} in ('asset', 'cover')`,
  ),
  check(
    'workshop_upload_intents_retention_policy_version',
    sql`${table.retentionPolicyVersion} in (
      ${sql.raw(String(LEGACY_UPLOAD_RETENTION_POLICY_VERSION))},
      ${sql.raw(String(CURRENT_UPLOAD_RETENTION_POLICY_VERSION))}
    )`,
  ),
  check(
    'workshop_upload_intents_declared_bytes_range',
    sql`${table.declaredByteLength} between 1
      and ${sql.raw(String(WORKSHOP_RAW_IMAGE_MAX_BYTES))}`,
  ),
  check(
    'workshop_upload_intents_uploaded_bytes_range',
    sql`${table.uploadedByteLength} is null
      or ${table.uploadedByteLength} between 1
        and ${sql.raw(String(WORKSHOP_RAW_IMAGE_MAX_BYTES))}
      and (${table.uploadedByteLength} is null
        or ${table.uploadedByteLength} = ${table.declaredByteLength})`,
  ),
  check(
    'workshop_upload_intents_reserved_bytes_range',
    sql`(${table.state} = 'reserved'
        and ${table.reservedBytes}
          = ${table.declaredByteLength} + ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES))})
      or (${table.state} in ('uploaded', 'processing')
        and ${table.reservedBytes}
          = ${table.declaredByteLength} + ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES))})
      or (${table.state} in ('ready', 'attached') and (
        (${table.rawReconciledAt} is null
          and ${table.reservedBytes} = ${table.declaredByteLength})
        or (${table.rawReconciledAt} is not null and ${table.reservedBytes} = 0)
      ))
      or (${table.state} in ('failed', 'expired') and (
        ${table.reservedBytes} = 0
        or ${table.reservedBytes} = ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES))}
        or ${table.reservedBytes} = ${table.declaredByteLength}
        or ${table.reservedBytes}
          = ${table.declaredByteLength} + ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES))}
      ))`,
  ),
  check(
    'workshop_upload_intents_uploaded_mime',
    sql`${table.uploadedContentType} is null
      or ${table.uploadedContentType} in ('image/jpeg', 'image/png', 'image/webp')`,
  ),
  check(
    'workshop_upload_intents_uploaded_metadata_shape',
    sql`(${table.uploadedByteLength} is null)
      = (${table.uploadedContentType} is null)
      and (${table.uploadedByteLength} is null)
      = (${table.uploadedEtag} is null)
      and (${table.uploadedByteLength} is null)
      = (${table.uploadedAt} is null)`,
  ),
  check(
    'workshop_upload_intents_lease_shape',
    sql`(${table.leaseId} is null) = (${table.leaseAcquiredAt} is null)
      and (${table.leaseId} is null) = (${table.leaseExpiresAt} is null)
      and ((${table.state} = 'processing') = (${table.leaseId} is not null))
      and (${table.leaseExpiresAt} is null
        or ${table.leaseExpiresAt} > ${table.leaseAcquiredAt})`,
  ),
  check(
    'workshop_upload_intents_attempt_count',
    sql`${table.attemptCount} >= 0
      and (${table.state} <> 'processing' or ${table.attemptCount} > 0)`,
  ),
  check(
    'workshop_upload_intents_cleanup_lease_id_v7',
    sql`${table.cleanupLeaseId} is null or ${uuidV7Check(table.cleanupLeaseId)}`,
  ),
  check(
    'workshop_upload_intents_cleanup_shape',
    sql`(${table.cleanupLeaseId} is null) = (${table.cleanupLeaseAcquiredAt} is null)
      and (${table.cleanupLeaseId} is null) = (${table.cleanupLeaseExpiresAt} is null)
      and (${table.cleanupLeaseId} is null or (
        ${table.state} in ('ready', 'attached', 'failed', 'expired')
        and ${table.rawReconciledAt} is null
        and ${table.cleanupNextAttemptAt} is not null
      ))
      and (${table.cleanupLeaseExpiresAt} is null
        or ${table.cleanupLeaseExpiresAt} > ${table.cleanupLeaseAcquiredAt})
      and ${table.cleanupAttemptCount} >= 0
      and (${table.cleanupLeaseId} is null or ${table.cleanupAttemptCount} > 0)
      and (${table.cleanupFailureCode} is null or (
        ${table.state} in ('ready', 'attached', 'failed', 'expired')
        and ${table.rawReconciledAt} is null
        and ${table.cleanupFailureCode} ~ '^[A-Z][A-Z0-9_]{0,63}$'
      ))
      and ((${table.state} in ('ready', 'attached', 'failed', 'expired')
        and ${table.rawReconciledAt} is null)
        = (${table.cleanupNextAttemptAt} is not null))`,
  ),
  check(
    'workshop_upload_intents_failure_shape',
    sql`((${table.state} = 'failed') = (${table.failureCode} is not null))
      and ((${table.state} = 'failed') = (${table.failedAt} is not null))
      and (${table.failureCode} is null or ${table.failureCode} ~ '^[A-Z][A-Z0-9_]{0,63}$')`,
  ),
  check(
    'workshop_upload_intents_completion_shape',
    sql`(${table.state} not in ('ready', 'attached') or ${table.readyAt} is not null)
      and (${table.state} not in ('reserved', 'uploaded', 'processing')
        or ${table.readyAt} is null)
      and ((${table.state} = 'expired') = (${table.expiredAt} is not null))`,
  ),
  check(
    'workshop_upload_intents_attachment_shape',
    sql`((${table.state} = 'attached') = (${table.attachmentFingerprint} is not null))
      and ((${table.state} = 'attached') = (${table.attachedAssetId} is not null))
      and ((${table.state} = 'attached') = (${table.attachedDraftRevision} is not null))
      and ((${table.state} = 'attached') = (${table.attachedAt} is not null))
      and (${table.attachmentFingerprint} is null
        or ${table.attachmentFingerprint} ~ '^[0-9a-f]{64}$')
      and (${table.attachedAssetId} is null or ${uuidV7Check(table.attachedAssetId)})
      and (${table.attachedDraftRevision} is null
        or ${jsSafePositiveIntegerCheck(table.attachedDraftRevision)})`,
  ),
  check(
    'workshop_upload_intents_state_metadata',
    sql`(${table.state} <> 'reserved' or ${table.uploadedAt} is null)
      and (${table.state} not in ('uploaded', 'processing', 'ready', 'attached')
        or ${table.uploadedAt} is not null)`,
  ),
  check(
    'workshop_upload_intents_ttl',
    sql`${table.uploadTokenExpiresAt} > ${table.createdAt}
      and ${table.uploadTokenExpiresAt} <= ${table.createdAt} + interval '10 minutes'
      and ${table.expiresAt} >= ${table.uploadTokenExpiresAt}
      and (
        (${table.retentionPolicyVersion}
          = ${sql.raw(String(LEGACY_UPLOAD_RETENTION_POLICY_VERSION))}
          and ${table.expiresAt} <= ${table.createdAt} + interval '24 hours')
        or (${table.retentionPolicyVersion}
          = ${sql.raw(String(CURRENT_UPLOAD_RETENTION_POLICY_VERSION))}
          and ${table.expiresAt} <= ${table.createdAt} + interval '6 hours')
      )`,
  ),
  check(
    'workshop_upload_intents_quota_release_shape',
    sql`(${table.reservedBytes} = 0) = (${table.quotaReleasedAt} is not null)
      and (${table.quotaReleasedAt} is null or ${table.rawReconciledAt} is not null)
      and (${table.rawDeletedAt} is null or ${table.rawReconciledAt} is not null)
      and (${table.rawReconciledAt} is null or ${table.rawDeletedAt} is not null)
      and ${table.rawReconcileUntilAt} = ${table.expiresAt}`,
  ),
  check(
    'workshop_upload_intents_timestamp_order',
    sql`${table.updatedAt} >= ${table.createdAt}
      and (${table.uploadedAt} is null or ${table.uploadedAt} >= ${table.createdAt})
      and (${table.readyAt} is null or ${table.readyAt} >= ${table.uploadedAt})
      and (${table.readyAt} is null or ${table.readyAt} <= ${table.expiresAt})
      and (${table.attachedAt} is null or ${table.attachedAt} >= ${table.readyAt})
      and (${table.rawDeletedAt} is null
        or ${table.rawDeletedAt} >= ${table.rawReconcileUntilAt})
      and (${table.rawReconciledAt} is null
        or ${table.rawReconciledAt} >= ${table.rawDeletedAt})
      and (${table.quotaReleasedAt} is null
        or ${table.quotaReleasedAt} >= ${table.rawDeletedAt})
      and (${table.failedAt} is null or ${table.failedAt} >= ${table.createdAt})
      and (${table.expiredAt} is null or ${table.expiredAt} >= ${table.createdAt})
      and (${table.cleanupNextAttemptAt} is null
        or ${table.cleanupNextAttemptAt}
          >= ${table.uploadTokenExpiresAt} + interval '3 minutes')
      and (${table.cleanupLeaseAcquiredAt} is null
        or ${table.cleanupLeaseAcquiredAt} >= ${table.cleanupNextAttemptAt})`,
  ),
  foreignKey({
    name: 'workshop_upload_intents_owner_fk',
    columns: [table.ownerProfileId],
    foreignColumns: [workshopPublisherProfiles.profileId],
  }).onDelete('restrict'),
  foreignKey({
    name: 'workshop_upload_intents_package_fk',
    columns: [table.packageRecordId],
    foreignColumns: [workshopPackages.packageRecordId],
  }).onDelete('set null'),
  foreignKey({
    name: 'workshop_upload_intents_draft_fk',
    columns: [table.draftId],
    foreignColumns: [workshopAuthoringDrafts.draftId],
  }).onDelete('set null'),
  unique('workshop_upload_intents_environment_path_unique')
    .on(table.environment, table.quarantinePathname),
  unique('workshop_upload_intents_owner_request_unique')
    .on(table.ownerProfileId, table.clientRequestId),
  unique('workshop_upload_intents_private_object_unique').on(table.privateObjectId),
  unique('workshop_upload_intents_object_lineage_unique').on(
    table.uploadIntentId,
    table.privateObjectId,
    table.ownerProfileId,
    table.packageRecordId,
    table.environment,
  ),
  unique('workshop_upload_intents_stable_lineage_unique').on(
    table.uploadIntentId,
    table.privateObjectId,
    table.ownerProfileId,
    table.environment,
  ),
  index('workshop_upload_intents_owner_state_idx')
    .on(table.ownerProfileId, table.state, table.createdAt),
  index('workshop_upload_intents_draft_state_idx')
    .on(table.draftId, table.state),
  index('workshop_upload_intents_package_idx').on(table.packageRecordId),
  index('workshop_upload_intents_expiry_idx')
    .on(table.expiresAt)
    .where(sql`${table.state} not in ('attached', 'failed', 'expired')`),
  index('workshop_upload_intents_lease_idx')
    .on(table.leaseExpiresAt)
    .where(sql`${table.state} = 'processing'`),
  index('workshop_upload_intents_cleanup_retry_idx')
    .on(table.cleanupNextAttemptAt, table.cleanupLeaseExpiresAt)
    .where(sql`${table.state} in ('ready', 'attached', 'failed', 'expired')
      and ${table.rawReconciledAt} is null`),
]);

/**
 * Fixed database-backed permits bound one-to-one to normalization leases.
 *
 * Slot ordinals turn both limits into unique constraints, so independent
 * function instances cannot over-admit work after reading the same capacity
 * snapshot. Expired rows are safe to reap because every normalization write is
 * still fenced by the matching upload-intent lease.
 */
export const workshopImageNormalizationPermits = pgTable(
  'workshop_image_normalization_permits',
  {
    permitId: uuid('permit_id').primaryKey(),
    uploadIntentId: uuid('upload_intent_id').notNull(),
    ownerProfileId: uuid('owner_profile_id').notNull(),
    environment: workshopBlobEnvironment('environment').notNull(),
    globalSlot: smallint('global_slot').notNull(),
    ownerSlot: smallint('owner_slot').notNull(),
    acquiredAt: timestamp('acquired_at', { withTimezone: true, mode: 'date' }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [
    check('workshop_image_normalization_permits_id_v7', uuidV7Check(table.permitId)),
    check(
      'workshop_image_normalization_permits_global_slot',
      sql`${table.globalSlot} between 1
        and ${sql.raw(String(WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY))}`,
    ),
    check(
      'workshop_image_normalization_permits_owner_slot',
      sql`${table.ownerSlot} between 1
        and ${sql.raw(String(WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY))}`,
    ),
    check(
      'workshop_image_normalization_permits_ttl',
      sql`${table.expiresAt} > ${table.acquiredAt}
        and ${table.expiresAt} <= ${table.acquiredAt} + interval '2 minutes'`,
    ),
    foreignKey({
      name: 'workshop_image_normalization_permits_intent_fk',
      columns: [table.uploadIntentId],
      foreignColumns: [workshopImageUploadIntents.uploadIntentId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_image_normalization_permits_owner_fk',
      columns: [table.ownerProfileId],
      foreignColumns: [workshopPublisherProfiles.profileId],
    }).onDelete('restrict'),
    unique('workshop_image_normalization_permits_intent_unique')
      .on(table.uploadIntentId),
    unique('workshop_image_normalization_permits_global_slot_unique')
      .on(table.environment, table.globalSlot),
    unique('workshop_image_normalization_permits_owner_slot_unique')
      .on(table.environment, table.ownerProfileId, table.ownerSlot),
    index('workshop_image_normalization_permits_expiry_idx')
      .on(table.expiresAt),
  ],
);

export const workshopPrivateImageObjects = pgTable('workshop_private_image_objects', {
  privateObjectId: uuid('private_object_id').primaryKey(),
  sourceUploadIntentId: uuid('source_upload_intent_id').notNull(),
  ownerProfileId: uuid('owner_profile_id').notNull(),
  packageRecordId: uuid('package_record_id'),
  environment: workshopBlobEnvironment('environment').notNull(),
  state: workshopPrivateImageObjectState('state').notNull().default('planned'),
  pathname: text('pathname').notNull(),
  blobUrl: text('blob_url'),
  blobId: text('blob_id').notNull(),
  sha256: text('sha256').notNull(),
  mimeType: text('mime_type').notNull().default('image/webp'),
  normalizerVersion: text('normalizer_version').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  byteLength: bigint('byte_length', { mode: 'number' }).notNull(),
  blurDataUrl: text('blur_data_url').notNull(),
  etag: text('etag'),
  referenceCount: integer('reference_count').notNull().default(0),
  mutableReferenceCount: integer('mutable_reference_count').notNull().default(0),
  unreferencedAt: timestamp('unreferenced_at', { withTimezone: true, mode: 'date' }),
  pendingDeleteAt: timestamp('pending_delete_at', { withTimezone: true, mode: 'date' }),
  deleteLeaseId: uuid('delete_lease_id'),
  deleteLeaseAcquiredAt: timestamp('delete_lease_acquired_at', {
    withTimezone: true,
    mode: 'date',
  }),
  deleteLeaseExpiresAt: timestamp('delete_lease_expires_at', {
    withTimezone: true,
    mode: 'date',
  }),
  deleteAttemptCount: integer('delete_attempt_count').notNull().default(0),
  deleteFailureCode: text('delete_failure_code'),
  deleteNextAttemptAt: timestamp('delete_next_attempt_at', {
    withTimezone: true,
    mode: 'date',
  }),
  quotaReleasedAt: timestamp('quota_released_at', { withTimezone: true, mode: 'date' }),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  reconcileUntilAt: timestamp('reconcile_until_at', { withTimezone: true, mode: 'date' }),
  reconciledAt: timestamp('reconciled_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  check('workshop_private_images_id_v7', uuidV7Check(table.privateObjectId)),
  check(
    'workshop_private_images_delete_lease_id_v7',
    sql`${table.deleteLeaseId} is null or ${uuidV7Check(table.deleteLeaseId)}`,
  ),
  check(
    'workshop_private_images_pathname',
    sql`${table.packageRecordId} is null or (
      split_part(${table.pathname}, '/', 1) = 'packages'
      and split_part(${table.pathname}, '/', 2) = ${table.packageRecordId}::text
      and split_part(${table.pathname}, '/', 3) = 'drafts'
      and split_part(${table.pathname}, '/', 4)
        ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      and split_part(${table.pathname}, '/', 5) = 'assets'
      and split_part(${table.pathname}, '/', 6) = ${table.privateObjectId}::text
      and split_part(${table.pathname}, '/', 7) = ${table.sha256} || '.webp'
      and split_part(${table.pathname}, '/', 8) = ''
    )`,
  ),
  check(
    'workshop_private_images_blob_identity',
    sql`${table.sha256} ~ '^[0-9a-f]{64}$'
      and ${table.blobId} = 'sha256:' || ${table.sha256}`,
  ),
  check(
    'workshop_private_images_blob_url',
    sql`${table.blobUrl} is null or (
      char_length(${table.blobUrl}) between 1 and 2048
      and ${table.blobUrl} ~ '^https://'
    )`,
  ),
  check('workshop_private_images_mime', sql`${table.mimeType} = 'image/webp'`),
  check(
    'workshop_private_images_normalizer_version',
    sql`${table.normalizerVersion} in (
      'sharp-static-webp-v1',
      'sharp-static-lossless-webp-v2',
      'sharp-static-cover-webp-v1'
    )`,
  ),
  check(
    'workshop_private_images_dimensions',
    sql`${table.width} between 1 and ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE))}
      and ${table.height} between 1
        and ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE))}`,
  ),
  check(
    'workshop_private_images_byte_length',
    sql`${table.byteLength} between 1
      and ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES))}`,
  ),
  check(
    'workshop_private_images_blur_data_url',
    sql`char_length(${table.blurDataUrl}) between 1 and 2048
      and ${table.blurDataUrl}
        ~ ('^data:image/webp' || chr(59)
          || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')`,
  ),
  check(
    'workshop_private_images_etag',
    sql`${table.etag} is null or char_length(${table.etag}) between 1 and 1024`,
  ),
  check(
    'workshop_private_images_storage_shape',
    sql`((${table.state} in ('planned', 'abandoning', 'abandoned'))
        = (${table.blobUrl} is null))
      and ((${table.state} in ('planned', 'abandoning', 'abandoned'))
        = (${table.etag} is null))`,
  ),
  check(
    'workshop_private_images_reference_shape',
    sql`${table.referenceCount} >= 0
      and ${table.mutableReferenceCount} between 0 and ${table.referenceCount}
      and (${table.state} not in ('planned', 'abandoning', 'abandoned') or (
        ${table.referenceCount} = 0
        and ${table.mutableReferenceCount} = 0
        and ${table.unreferencedAt} is null
      ))
      and (${table.state} in ('planned', 'abandoning', 'abandoned') or (
        ((${table.referenceCount} = 0) = (${table.unreferencedAt} is not null))
      ))
      and (${table.state} = 'active' or ${table.referenceCount} = 0)
      and (${table.mutableReferenceCount} = 0 or ${table.quotaReleasedAt} is null)
      and (${table.referenceCount} = 0
        or ${table.mutableReferenceCount} > 0
        or ${table.quotaReleasedAt} is not null)`,
  ),
  check(
    'workshop_private_images_deletion_shape',
    sql`((${table.state} in ('pending_delete', 'deleted', 'abandoning', 'abandoned'))
        = (${table.pendingDeleteAt} is not null))
      and ((${table.state} in ('deleted', 'abandoned'))
        = (${table.deletedAt} is not null))
      and (${table.state} not in ('pending_delete', 'deleted')
        or ${table.pendingDeleteAt} >= ${table.unreferencedAt} + interval '24 hours')
      and (${table.state} <> 'abandoning' or ${table.deleteLeaseAcquiredAt} is null
        or ${table.deleteLeaseAcquiredAt}
          >= ${table.pendingDeleteAt} + interval '3 minutes')
      and (${table.state} <> 'abandoned'
        or ${table.deletedAt} >= ${table.pendingDeleteAt} + interval '3 minutes')
      and ((${table.state} = 'abandoned') = (${table.reconcileUntilAt} is not null))
      and (${table.reconciledAt} is null or ${table.state} = 'abandoned')
      and (${table.reconcileUntilAt} is null
        or ${table.reconcileUntilAt} = ${table.pendingDeleteAt} + interval '30 minutes')
      and (${table.reconciledAt} is null
        or ${table.reconciledAt} >= ${table.reconcileUntilAt})`,
  ),
  check(
    'workshop_private_images_delete_lease_shape',
    sql`(${table.deleteLeaseId} is null) = (${table.deleteLeaseAcquiredAt} is null)
      and (${table.deleteLeaseId} is null) = (${table.deleteLeaseExpiresAt} is null)
      and (${table.deleteLeaseId} is null
        or ${table.state} in ('pending_delete', 'abandoning')
        or (${table.state} = 'abandoned' and ${table.reconciledAt} is null))
      and (${table.deleteLeaseExpiresAt} is null
        or ${table.deleteLeaseExpiresAt} > ${table.deleteLeaseAcquiredAt})`,
  ),
  check(
    'workshop_private_images_delete_attempt_shape',
    sql`${table.deleteAttemptCount} >= 0
      and (${table.deleteLeaseId} is null or ${table.deleteAttemptCount} > 0)
      and (${table.state} in ('pending_delete', 'deleted', 'abandoning', 'abandoned')
        or ${table.deleteAttemptCount} = 0)
      and (${table.state} not in ('deleted', 'abandoned')
        or ${table.deleteAttemptCount} > 0)
      and (${table.deleteFailureCode} is null or (
        (${table.state} in ('pending_delete', 'abandoning')
          or (${table.state} = 'abandoned' and ${table.reconciledAt} is null))
        and ${table.deleteFailureCode} ~ '^[A-Z][A-Z0-9_]{0,63}$'
      ))
      and ((${table.state} in ('pending_delete', 'abandoning')
          or (${table.state} = 'abandoned' and ${table.reconciledAt} is null))
        = (${table.deleteNextAttemptAt} is not null))`,
  ),
  check(
    'workshop_private_images_quota_release_shape',
    sql`(${table.state} not in ('planned', 'abandoning', 'abandoned')
        or ${table.quotaReleasedAt} is null)
      and (${table.state} not in ('pending_delete', 'deleted')
        or ${table.quotaReleasedAt} is not null)`,
  ),
  check(
    'workshop_private_images_timestamp_order',
    sql`${table.updatedAt} >= ${table.createdAt}
      and (${table.unreferencedAt} is null or ${table.unreferencedAt} >= ${table.createdAt})
      and (${table.pendingDeleteAt} is null
        or ${table.pendingDeleteAt} >= coalesce(${table.unreferencedAt}, ${table.createdAt}))
      and (${table.deleteLeaseAcquiredAt} is null
        or ${table.deleteLeaseAcquiredAt} >= ${table.pendingDeleteAt})
      and (${table.deleteNextAttemptAt} is null
        or ${table.deleteNextAttemptAt} >= ${table.pendingDeleteAt})
      and (${table.deleteLeaseAcquiredAt} is null
        or ${table.deleteLeaseAcquiredAt} >= ${table.deleteNextAttemptAt})
      and (${table.quotaReleasedAt} is null
        or ${table.quotaReleasedAt} >= ${table.createdAt})
      and (${table.deletedAt} is null
        or ${table.deletedAt} >= coalesce(${table.pendingDeleteAt}, ${table.createdAt}))
      and (${table.reconciledAt} is null
        or ${table.reconciledAt} >= ${table.reconcileUntilAt})`,
  ),
  foreignKey({
    name: 'workshop_private_images_stable_source_fk',
    columns: [
      table.sourceUploadIntentId,
      table.privateObjectId,
      table.ownerProfileId,
      table.environment,
    ],
    foreignColumns: [
      workshopImageUploadIntents.uploadIntentId,
      workshopImageUploadIntents.privateObjectId,
      workshopImageUploadIntents.ownerProfileId,
      workshopImageUploadIntents.environment,
    ],
  }).onDelete('restrict').onUpdate('cascade'),
  foreignKey({
    name: 'workshop_private_images_owner_fk',
    columns: [table.ownerProfileId],
    foreignColumns: [workshopPublisherProfiles.profileId],
  }).onDelete('restrict'),
  foreignKey({
    name: 'workshop_private_images_package_fk',
    columns: [table.packageRecordId],
    foreignColumns: [workshopPackages.packageRecordId],
  }).onDelete('set null'),
  unique('workshop_private_images_environment_path_unique')
    .on(table.environment, table.pathname),
  unique('workshop_private_images_source_unique').on(table.sourceUploadIntentId),
  unique('workshop_private_images_package_object_unique')
    .on(table.packageRecordId, table.privateObjectId),
  unique('workshop_private_images_package_object_blob_unique')
    .on(table.packageRecordId, table.privateObjectId, table.blobId),
  index('workshop_private_images_owner_state_idx')
    .on(table.ownerProfileId, table.state, table.createdAt),
  index('workshop_private_images_gc_idx')
    .on(table.unreferencedAt)
    .where(sql`${table.state} = 'active' and ${table.referenceCount} = 0`),
  index('workshop_private_images_delete_lease_idx')
    .on(table.deleteNextAttemptAt, table.deleteLeaseExpiresAt)
    .where(sql`${table.state} in ('pending_delete', 'abandoning')
      or (${table.state} = 'abandoned' and ${table.reconciledAt} is null)`),
]);

export const workshopDraftPrivateImageReferences = pgTable(
  'workshop_draft_private_image_references',
  {
    draftId: uuid('draft_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    privateObjectId: uuid('private_object_id').notNull(),
    packageRecordId: uuid('package_record_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'workshop_draft_private_image_references_pk',
      columns: [table.draftId, table.assetId],
    }),
    foreignKey({
      name: 'workshop_draft_private_images_draft_fk',
      columns: [table.draftId],
      foreignColumns: [workshopAuthoringDrafts.draftId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_draft_private_images_package_fk',
      columns: [table.packageRecordId],
      foreignColumns: [workshopPackages.packageRecordId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_draft_private_images_asset_fk',
      columns: [table.packageRecordId, table.assetId],
      foreignColumns: [
        workshopPackageAssetIdentities.packageRecordId,
        workshopPackageAssetIdentities.assetId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_draft_private_images_object_fk',
      columns: [table.privateObjectId],
      foreignColumns: [workshopPrivateImageObjects.privateObjectId],
    }).onDelete('restrict'),
    unique('workshop_draft_private_images_draft_object_unique')
      .on(table.draftId, table.privateObjectId),
    index('workshop_draft_private_images_object_idx').on(table.privateObjectId),
    index('workshop_draft_private_images_asset_idx').on(table.assetId),
    index('workshop_draft_private_images_package_idx').on(table.packageRecordId),
  ],
);
