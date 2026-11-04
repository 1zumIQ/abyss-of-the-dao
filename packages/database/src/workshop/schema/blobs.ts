import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  type PgTableExtraConfigValue,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopAuthoringDrafts } from './authoring';
import {
  workshopBlobEnvironment,
  workshopImageUploadIntentState,
  workshopPrivateImageObjectState,
  workshopPrivateResourceKind,
} from './enums';
import {
  workshopPackageAssetIdentities,
  workshopPackageEntryIdentities,
  workshopPackages,
} from './packages';
import { workshopPublisherProfiles } from './profiles';
import { jsSafeNonnegativeIntegerCheck, uuidV7Check } from './shared';

// These are PostgreSQL invariants and intentionally stay local to the schema
// boundary. The generated migration freezes the same V1 literals permanently.
const WORKSHOP_IMAGE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
const WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE = 4_096;
const WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY = 2;
const WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY = 1;
// The domain resource bound: the 3 MiB authoring entry budget plus the exact
// 19-byte `,"contentVersion":N` tag a canonical resource adds to its entry.
const WORKSHOP_ENTRY_CONTENT_MAX_BYTES = 3 * 1024 * 1024 + 19;
const WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE = 'application/json';
const WORKSHOP_ENTRY_CONTENT_PROFILE = 'entry-content-canonical-json-v1';
export const workshopImageUploadIntents = pgTable('workshop_image_upload_intents', {
  uploadIntentId: uuid('upload_intent_id').primaryKey(),
  clientRequestId: uuid('client_request_id').notNull(),
  ownerProfileId: uuid('owner_profile_id').notNull(),
  packageRecordId: uuid('package_record_id'),
  draftId: uuid('draft_id'),
  environment: workshopBlobEnvironment('environment').notNull(),
  resourceKind: workshopPrivateResourceKind('resource_kind').notNull().default('image'),
  state: workshopImageUploadIntentState('state').notNull().default('reserved'),
  declaredByteLength: bigint('declared_byte_length', { mode: 'number' }).notNull(),
  declaredMediaType: text('declared_media_type').notNull(),
  reservedBytes: bigint('reserved_bytes', { mode: 'number' }).notNull(),
  privateObjectId: uuid('private_object_id').notNull(),
  // Entry content is content-addressed: a ready upload either owns its planned
  // object or resolves to an equal live object already stored in the package.
  resolvedPrivateObjectId: uuid('resolved_private_object_id'),
  leaseId: uuid('lease_id'),
  leaseAcquiredAt: timestamp('lease_acquired_at', { withTimezone: true, mode: 'date' }),
  attemptCount: integer('attempt_count').notNull().default(0),
  failureCode: text('failure_code'),
  uploadDeadlineAt: timestamp('upload_deadline_at', {
    withTimezone: true,
    mode: 'date',
  }).notNull(),
  readyAt: timestamp('ready_at', { withTimezone: true, mode: 'date' }),
  attachmentFingerprint: text('attachment_fingerprint'),
  attachedAssetId: uuid('attached_asset_id'),
  attachedEntryId: uuid('attached_entry_id'),
  attachedDraftRevision: bigint('attached_draft_revision', { mode: 'number' }),
  attachedAt: timestamp('attached_at', { withTimezone: true, mode: 'date' }),
  quotaReleasedAt: timestamp('quota_released_at', { withTimezone: true, mode: 'date' }),
  failedAt: timestamp('failed_at', { withTimezone: true, mode: 'date' }),
  expiredAt: timestamp('expired_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table): PgTableExtraConfigValue[] => [
  check('workshop_upload_intents_id_v7', uuidV7Check(table.uploadIntentId)),
  check('workshop_upload_intents_client_request_id_v7', uuidV7Check(table.clientRequestId)),
  check('workshop_upload_intents_private_object_id_v7', uuidV7Check(table.privateObjectId)),
  check(
    'workshop_upload_intents_lease_id_v7',
    sql`${table.leaseId} is null or ${uuidV7Check(table.leaseId)}`,
  ),
  check(
    'workshop_upload_intents_lease_shape',
    sql`(${table.leaseId} is null) = (${table.leaseAcquiredAt} is null)
      and ((${table.state} = 'processing') = (${table.leaseId} is not null))
      and (${table.leaseAcquiredAt} is null
        or ${table.leaseAcquiredAt} < ${table.uploadDeadlineAt})`,
  ),
  check(
    'workshop_upload_intents_attempt_count',
    sql`${table.attemptCount} >= 0
      and (${table.state} <> 'processing' or ${table.attemptCount} > 0)`,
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
      and (${table.state} not in ('reserved', 'processing')
        or ${table.readyAt} is null)
      and ((${table.state} = 'expired') = (${table.expiredAt} is not null))`,
  ),
  check(
    'workshop_upload_intents_kind_declared_shape',
    sql`((${table.resourceKind} = 'image'
        and ${table.declaredByteLength} between 1
          and ${sql.raw(String(WORKSHOP_IMAGE_UPLOAD_MAX_BYTES))}
        and ${table.declaredMediaType} in ('image/jpeg', 'image/png', 'image/webp'))
      or (${table.resourceKind} in ('regex_entry', 'script_entry')
        and ${table.declaredByteLength} between 1
          and ${sql.raw(String(WORKSHOP_ENTRY_CONTENT_MAX_BYTES))}
        and ${table.declaredMediaType}
          = ${sql.raw(`'${WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE}'`)})) is true`,
  ),
  check(
    'workshop_upload_intents_kind_reserved_bytes',
    sql`((${table.resourceKind} = 'image' and (
        (${table.state} = 'reserved'
          and ${table.reservedBytes}
            = ${table.declaredByteLength}
              + ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES))})
        or (${table.state} = 'processing'
          and ${table.reservedBytes} in (
            0,
            ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES))}
          ))
        or (${table.state} in ('ready', 'attached', 'failed', 'expired')
          and ${table.reservedBytes} = 0)
      ))
      or (${table.resourceKind} in ('regex_entry', 'script_entry') and (
        (${table.state} = 'reserved'
          and ${table.reservedBytes} = ${table.declaredByteLength})
        or (${table.state} = 'processing'
          and ${table.reservedBytes} in (0, ${table.declaredByteLength}))
        or (${table.state} in ('ready', 'attached', 'failed', 'expired')
          and ${table.reservedBytes} = 0)
      ))) is true`,
  ),
  check(
    'workshop_upload_intents_resolved_object_shape',
    sql`((${table.resourceKind} = 'image'
        and ${table.resolvedPrivateObjectId} is null)
      or (${table.resourceKind} in ('regex_entry', 'script_entry')
        and (${table.state} not in ('ready', 'attached')
          or ${table.resolvedPrivateObjectId} is not null)
        and (${table.state} not in ('reserved', 'processing')
          or ${table.resolvedPrivateObjectId} is null))) is true`,
  ),
  // The attached revision may be 0: a backfill attaches to an untouched Draft.
  check(
    'workshop_upload_intents_kind_attachment_shape',
    sql`(((${table.state} = 'attached') = (${table.attachmentFingerprint} is not null))
      and ((${table.state} = 'attached') = (${table.attachedDraftRevision} is not null))
      and ((${table.state} = 'attached') = (${table.attachedAt} is not null))
      and (${table.attachmentFingerprint} is null
        or ${table.attachmentFingerprint} ~ '^[0-9a-f]{64}$')
      and (${table.attachedAssetId} is null or ${uuidV7Check(table.attachedAssetId)})
      and (${table.attachedEntryId} is null or ${uuidV7Check(table.attachedEntryId)})
      and (${table.attachedDraftRevision} is null
        or ${jsSafeNonnegativeIntegerCheck(table.attachedDraftRevision)})
      and ((${table.resourceKind} = 'image'
          and ((${table.state} = 'attached') = (${table.attachedAssetId} is not null))
          and ${table.attachedEntryId} is null)
        or (${table.resourceKind} in ('regex_entry', 'script_entry')
          and ((${table.state} = 'attached') = (${table.attachedEntryId} is not null))
          and ${table.attachedAssetId} is null))) is true`,
  ),
  check(
    'workshop_upload_intents_deadline',
    // Entry uploads stay open until their import attaches them; only the
    // maintenance backfill's synthetic entry uploads stay open a day.
    sql`(${table.uploadDeadlineAt} = ${table.createdAt} + interval '3 minutes'
        or (${table.resourceKind} in ('regex_entry', 'script_entry')
          and (${table.uploadDeadlineAt} = ${table.createdAt} + interval '1 hour'
            or ${table.uploadDeadlineAt} = ${table.createdAt} + interval '24 hours')))
      and (${table.readyAt} is null
        or ${table.readyAt} < ${table.uploadDeadlineAt})
      and (${table.attachedAt} is null
        or ${table.attachedAt} < ${table.uploadDeadlineAt})`,
  ),
  check(
    'workshop_upload_intents_quota_release_shape',
    sql`(${table.reservedBytes} = 0) = (${table.quotaReleasedAt} is not null)`,
  ),
  check(
    'workshop_upload_intents_timestamp_order',
    sql`${table.updatedAt} >= ${table.createdAt}
      and (${table.readyAt} is null or ${table.readyAt} >= ${table.createdAt})
      and (${table.attachedAt} is null or ${table.attachedAt} >= ${table.readyAt})
      and (${table.quotaReleasedAt} is null
        or ${table.quotaReleasedAt} >= ${table.createdAt})
      and (${table.failedAt} is null or ${table.failedAt} >= ${table.createdAt})
      and (${table.expiredAt} is null or ${table.expiredAt} >= ${table.createdAt})`,
  ),
  foreignKey({
    name: 'workshop_upload_intents_resolved_object_fk',
    columns: [table.resolvedPrivateObjectId],
    foreignColumns: [workshopPrivateImageObjects.privateObjectId],
  }).onDelete('restrict'),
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
  index('workshop_upload_intents_deadline_idx')
    .on(table.uploadDeadlineAt)
    .where(sql`${table.state} in ('reserved', 'processing', 'ready')`),
]);

/**
 * Fixed database-backed permits bound one-to-one to normalization leases.
 *
 * Slot ordinals turn both limits into unique constraints, so independent
 * function instances cannot over-admit work after reading the same capacity
 * snapshot. Capacity is reclaimed from the parent upload intent's absolute
 * deadline, so permits do not introduce a second lifetime policy.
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
  ],
);

export const workshopPrivateImageObjects = pgTable('workshop_private_image_objects', {
  privateObjectId: uuid('private_object_id').primaryKey(),
  sourceUploadIntentId: uuid('source_upload_intent_id').notNull(),
  ownerProfileId: uuid('owner_profile_id').notNull(),
  packageRecordId: uuid('package_record_id'),
  environment: workshopBlobEnvironment('environment').notNull(),
  resourceKind: workshopPrivateResourceKind('resource_kind').notNull().default('image'),
  state: workshopPrivateImageObjectState('state').notNull().default('planned'),
  pathname: text('pathname').notNull(),
  blobUrl: text('blob_url'),
  blobId: text('blob_id').notNull(),
  sha256: text('sha256').notNull(),
  mimeType: text('mime_type').notNull().default('image/webp'),
  normalizerVersion: text('normalizer_version').notNull(),
  // Image facets; NULL for entry-content objects.
  width: integer('width'),
  height: integer('height'),
  byteLength: bigint('byte_length', { mode: 'number' }).notNull(),
  blurDataUrl: text('blur_data_url'),
  // The entry-content tag carried by an entry-content object's native bytes.
  entryContentVersion: smallint('entry_content_version'),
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
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table): PgTableExtraConfigValue[] => [
  check('workshop_private_images_id_v7', uuidV7Check(table.privateObjectId)),
  check(
    'workshop_private_images_delete_lease_id_v7',
    sql`${table.deleteLeaseId} is null or ${uuidV7Check(table.deleteLeaseId)}`,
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
  check(
    'workshop_private_images_kind_pathname',
    sql`(${table.packageRecordId} is null
      or (${table.resourceKind} = 'image'
        and split_part(${table.pathname}, '/', 1) = 'packages'
        and split_part(${table.pathname}, '/', 2) = ${table.packageRecordId}::text
        and split_part(${table.pathname}, '/', 3) = 'drafts'
        and split_part(${table.pathname}, '/', 4)
          ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        and split_part(${table.pathname}, '/', 5) = 'assets'
        and split_part(${table.pathname}, '/', 6) = ${table.privateObjectId}::text
        and split_part(${table.pathname}, '/', 7) = ${table.sha256} || '.webp'
        and split_part(${table.pathname}, '/', 8) = '')
      or (${table.resourceKind} in ('regex_entry', 'script_entry')
        and ${table.pathname} = 'packages/' || ${table.packageRecordId}::text
          || '/entry-content/' || ${table.sha256} || '.json')) is true`,
  ),
  check(
    'workshop_private_images_kind_facets',
    sql`((${table.resourceKind} = 'image'
        and ${table.mimeType} = 'image/webp'
        and ${table.normalizerVersion} = 'static-lossless-webp-v3'
        and ${table.width} between 1 and ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE))}
        and ${table.height} between 1
          and ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE))}
        and ${table.byteLength} between 1
          and ${sql.raw(String(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES))}
        and char_length(${table.blurDataUrl}) between 1 and 2048
        and ${table.blurDataUrl}
          ~ ('^data:image/webp' || chr(59)
            || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')
        and ${table.entryContentVersion} is null)
      or (${table.resourceKind} in ('regex_entry', 'script_entry')
        and ${table.mimeType} = ${sql.raw(`'${WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE}'`)}
        and ${table.normalizerVersion} = ${sql.raw(`'${WORKSHOP_ENTRY_CONTENT_PROFILE}'`)}
        and ${table.width} is null
        and ${table.height} is null
        and ${table.blurDataUrl} is null
        and ${table.byteLength} between 1
          and ${sql.raw(String(WORKSHOP_ENTRY_CONTENT_MAX_BYTES))}
        and ${table.entryContentVersion} >= 1)) is true`,
  ),
  check(
    'workshop_private_images_etag',
    sql`${table.etag} is null or char_length(${table.etag}) between 1 and 1024`,
  ),
  check(
    'workshop_private_images_storage_shape',
    sql`((${table.blobUrl} is null) = (${table.etag} is null))
      and (${table.state} <> 'planned' or ${table.blobUrl} is null)
      and (${table.state} <> 'active' or ${table.blobUrl} is not null)`,
  ),
  check(
    'workshop_private_images_reference_shape',
    sql`${table.referenceCount} >= 0
      and ${table.mutableReferenceCount} between 0 and ${table.referenceCount}
      and (${table.state} = 'active' or (
        ${table.referenceCount} = 0
        and ${table.mutableReferenceCount} = 0
      ))
      and (${table.state} <> 'planned' or ${table.unreferencedAt} is null)
      and (${table.state} <> 'active'
        or ((${table.referenceCount} = 0) = (${table.unreferencedAt} is not null)))
      and (${table.state} not in ('pending_delete', 'deleted')
        or ${table.blobUrl} is null
        or ${table.unreferencedAt} is not null)
      and (${table.state} = 'active' or ${table.referenceCount} = 0)
      and (${table.mutableReferenceCount} = 0 or ${table.quotaReleasedAt} is null)`,
  ),
  check(
    'workshop_private_images_deletion_shape',
    sql`((${table.state} in ('pending_delete', 'deleted'))
        = (${table.pendingDeleteAt} is not null))
      and ((${table.state} = 'deleted')
        = (${table.deletedAt} is not null))`,
  ),
  check(
    'workshop_private_images_delete_lease_shape',
    sql`(${table.deleteLeaseId} is null) = (${table.deleteLeaseAcquiredAt} is null)
      and (${table.deleteLeaseId} is null) = (${table.deleteLeaseExpiresAt} is null)
      and (${table.deleteLeaseId} is null
        or ${table.state} = 'pending_delete')
      and (${table.deleteLeaseExpiresAt} is null
        or ${table.deleteLeaseExpiresAt} > ${table.deleteLeaseAcquiredAt})`,
  ),
  check(
    'workshop_private_images_delete_attempt_shape',
    sql`${table.deleteAttemptCount} >= 0
      and (${table.deleteLeaseId} is null or ${table.deleteAttemptCount} > 0)
      and (${table.state} in ('pending_delete', 'deleted')
        or ${table.deleteAttemptCount} = 0)
      and (${table.state} <> 'deleted'
        or ${table.deleteAttemptCount} > 0)
      and (${table.deleteFailureCode} is null or (
        ${table.state} = 'pending_delete'
        and ${table.deleteFailureCode} ~ '^[A-Z][A-Z0-9_]{0,63}$'
      ))
      and ((${table.state} = 'pending_delete')
        = (${table.deleteNextAttemptAt} is not null))`,
  ),
  check(
    'workshop_private_images_quota_release_shape',
    sql`(${table.quotaReleasedAt} is not null)
      = (${table.state} = 'deleted')`,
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
        or ${table.deletedAt} >= coalesce(${table.pendingDeleteAt}, ${table.createdAt}))`,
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
  unique('workshop_private_images_source_unique').on(table.sourceUploadIntentId),
  unique('workshop_private_images_package_object_unique')
    .on(table.packageRecordId, table.privateObjectId),
  unique('workshop_private_images_package_object_blob_unique')
    .on(table.packageRecordId, table.privateObjectId, table.blobId),
  unique('workshop_private_images_object_blob_unique')
    .on(table.privateObjectId, table.blobId),
  unique('workshop_private_images_object_kind_unique')
    .on(table.privateObjectId, table.blobId, table.resourceKind),
  // A deleted tombstone keeps its pathname, so content-addressed entry content
  // can be uploaded again once its earlier object has been collected.
  uniqueIndex('workshop_private_images_live_path_unique')
    .on(table.environment, table.pathname)
    .where(sql`${table.state} <> 'deleted'`),
  uniqueIndex('workshop_private_entry_content_live_unique')
    .on(table.environment, table.packageRecordId, table.resourceKind, table.sha256)
    .where(sql`${table.resourceKind} <> 'image'
      and ${table.state} in ('planned', 'active', 'pending_delete')`),
  index('workshop_private_images_owner_state_idx')
    .on(table.ownerProfileId, table.state, table.createdAt),
  index('workshop_private_images_gc_idx')
    .on(table.unreferencedAt)
    .where(sql`${table.state} = 'active' and ${table.referenceCount} = 0`),
  index('workshop_private_images_delete_lease_idx')
    .on(table.deleteNextAttemptAt, table.deleteLeaseExpiresAt)
    .where(sql`${table.state} = 'pending_delete'`),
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

/**
 * The editable Draft's effective Regex/script resource bindings. Unlike image
 * references, several entries may share one content-addressed object.
 */
export const workshopDraftEntryContentReferences = pgTable(
  'workshop_draft_entry_content_references',
  {
    draftId: uuid('draft_id').notNull(),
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
      name: 'workshop_draft_entry_content_references_pk',
      columns: [table.draftId, table.entryId],
    }),
    check(
      'workshop_draft_entry_content_references_kind',
      sql`${table.resourceKind} in ('regex_entry', 'script_entry')`,
    ),
    foreignKey({
      name: 'workshop_draft_entry_content_draft_fk',
      columns: [table.draftId],
      foreignColumns: [workshopAuthoringDrafts.draftId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_draft_entry_content_package_fk',
      columns: [table.packageRecordId],
      foreignColumns: [workshopPackages.packageRecordId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_draft_entry_content_entry_fk',
      columns: [table.packageRecordId, table.entryId],
      foreignColumns: [
        workshopPackageEntryIdentities.packageRecordId,
        workshopPackageEntryIdentities.entryId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_draft_entry_content_object_fk',
      columns: [table.privateObjectId, table.blobId, table.resourceKind],
      foreignColumns: [
        workshopPrivateImageObjects.privateObjectId,
        workshopPrivateImageObjects.blobId,
        workshopPrivateImageObjects.resourceKind,
      ],
    }).onDelete('restrict'),
    index('workshop_draft_entry_content_object_idx').on(table.privateObjectId),
    index('workshop_draft_entry_content_package_idx').on(table.packageRecordId),
  ],
);
