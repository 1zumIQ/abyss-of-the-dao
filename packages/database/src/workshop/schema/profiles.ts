import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopProfileStatus, workshopRole, workshopRoleGrantSource } from './enums';
import {
  jsSafeNonnegativeIntegerCheck,
  uuidV7Check,
  versionedObjectEnvelopeCheck,
} from './shared';

/**
 * The row lock for serializing against a Profile's status and roles. It does not
 * block the KEY SHARE lock of a foreign key check, so a transaction inserting a
 * row owned by this Profile while holding other locks cannot join a lock cycle
 * with the holder. FOR UPDATE would, because it conflicts with KEY SHARE.
 */
export const WORKSHOP_PROFILE_ROW_LOCK = 'no key update';

export const workshopPublisherProfiles = pgTable('workshop_publisher_profiles', {
  profileId: uuid('profile_id').primaryKey(),
  discordAccountId: text('discord_account_id'),
  discordSubjectKey: text('discord_subject_key').notNull(),
  publisherId: text('publisher_id').notNull(),
  lastKnownUsername: text('last_known_username').notNull(),
  lastKnownDisplayName: text('last_known_display_name').notNull(),
  lastKnownAvatarHash: text('last_known_avatar_hash'),
  publicDisplayName: text('public_display_name').notNull(),
  publicAvatarUrl: text('public_avatar_url'),
  publicProjectionRevision: bigint('public_projection_revision', { mode: 'number' })
    .notNull()
    .default(0),
  publicProjectionChangedAt: timestamp('public_projection_changed_at', {
    withTimezone: true,
    mode: 'date',
  }).notNull().defaultNow(),
  identitySnapshotObservedAt: timestamp('identity_snapshot_observed_at', {
    withTimezone: true,
    mode: 'date',
  }).notNull().defaultNow(),
  status: workshopProfileStatus('status').notNull().default('active'),
  securityRevision: bigint('security_revision', { mode: 'number' }).notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  check('workshop_publisher_profiles_profile_id_v7', uuidV7Check(table.profileId)),
  check(
    'workshop_publisher_profiles_discord_account_id_format',
    sql`${table.discordAccountId} ~ '^[0-9]{1,32}$'`,
  ),
  check(
    'workshop_publisher_profiles_discord_subject_key_format',
    sql`${table.discordSubjectKey} ~ '^dsk_v[1-9][0-9]*_[0-9a-f]{64}$'`,
  ),
  check(
    'workshop_publisher_profiles_publisher_id_format',
    sql`${table.publisherId} ~ '^pub_v[1-9][0-9]*_[0-9a-f]{32}$'`,
  ),
  check(
    'workshop_publisher_profiles_security_revision_range',
    jsSafeNonnegativeIntegerCheck(table.securityRevision),
  ),
  check(
    'workshop_publisher_profiles_public_display_name',
    sql`${table.publicDisplayName} is not distinct from
      workshop_try_public_display_name(${table.publicDisplayName})`,
  ),
  check(
    'workshop_publisher_profiles_public_projection_source',
    sql`${table.publicDisplayName} is not distinct from coalesce(
      workshop_try_public_display_name(${table.lastKnownDisplayName}),
      workshop_try_public_display_name(${table.lastKnownUsername})
    )`,
  ),
  check(
    'workshop_publisher_profiles_public_projection_revision_range',
    jsSafeNonnegativeIntegerCheck(table.publicProjectionRevision),
  ),
  check(
    'workshop_publisher_profiles_public_projection_time',
    sql`${table.publicProjectionChangedAt} >= ${table.createdAt}
      and ${table.updatedAt} >= ${table.publicProjectionChangedAt}`,
  ),
  unique('workshop_publisher_profiles_discord_subject_key_unique')
    .on(table.discordSubjectKey),
  unique('workshop_publisher_profiles_discord_account_id_unique')
    .on(table.discordAccountId),
  unique('workshop_publisher_profiles_publisher_id_unique').on(table.publisherId),
  unique('workshop_publisher_profiles_profile_publisher_unique')
    .on(table.profileId, table.publisherId),
  index('workshop_publisher_profiles_status_idx').on(table.status),
]);

export const workshopProfileUsage = pgTable('workshop_profile_usage', {
  profileId: uuid('profile_id').primaryKey().references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'cascade' },
  ),
  unpublishedContentBytes: bigint('unpublished_content_bytes', { mode: 'number' })
    .notNull()
    .default(0),
  unpublishedPrivateBlobBytes: bigint('unpublished_private_blob_bytes', { mode: 'number' })
    .notNull()
    .default(0),
  privateBlobReservedBytes: bigint('private_blob_reserved_bytes', { mode: 'number' })
    .notNull()
    .default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  check(
    'workshop_profile_usage_private_blob_reserved_bytes_range',
    sql`${table.privateBlobReservedBytes} between 0 and 134217728`,
  ),
  check(
    'workshop_profile_usage_unpublished_content_bytes_range',
    sql`${table.unpublishedContentBytes} between 0 and 8388608`,
  ),
  check(
    'workshop_profile_usage_unpublished_private_blob_bytes_range',
    sql`${table.unpublishedPrivateBlobBytes} between 0 and 134217728`,
  ),
  check(
    'workshop_profile_usage_private_blob_total_range',
    sql`${table.unpublishedPrivateBlobBytes}
      + ${table.privateBlobReservedBytes} <= 134217728`,
  ),
]);

export const workshopRoleGrants = pgTable('workshop_role_grants', {
  roleGrantId: uuid('role_grant_id').primaryKey(),
  profileId: uuid('profile_id').notNull().references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  role: workshopRole('role').notNull(),
  grantSource: workshopRoleGrantSource('grant_source').notNull(),
  grantedAt: timestamp('granted_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  grantedByProfileId: uuid('granted_by_profile_id').references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
  revokedByProfileId: uuid('revoked_by_profile_id').references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
}, (table) => [
  check('workshop_role_grants_role_grant_id_v7', uuidV7Check(table.roleGrantId)),
  check(
    'workshop_role_grants_source_actor',
    sql`(
      ${table.grantSource}::text = 'bootstrap'
      and ${table.role} = 'admin'
      and ${table.grantedByProfileId} is null
    ) or (
      ${table.grantSource}::text = 'admin'
      and ${table.grantedByProfileId} is not null
    ) or (
      ${table.grantSource}::text = 'operator'
      and ${table.grantedByProfileId} is null
    )`,
  ),
  check(
    'workshop_role_grants_revocation_pair',
    sql`(${table.revokedAt} is null) = (${table.revokedByProfileId} is null)`,
  ),
  check(
    'workshop_role_grants_revoked_after_granted',
    sql`${table.revokedAt} is null or ${table.revokedAt} >= ${table.grantedAt}`,
  ),
  uniqueIndex('workshop_role_grants_active_profile_role_unique')
    .on(table.profileId, table.role)
    .where(sql`${table.revokedAt} is null`),
  uniqueIndex('workshop_role_grants_bootstrap_once_unique')
    .on(table.grantSource)
    .where(sql`${table.grantSource} = 'bootstrap'`),
  index('workshop_role_grants_active_role_idx')
    .on(table.role, table.profileId)
    .where(sql`${table.revokedAt} is null`),
]);

export const workshopSecurityAuditEvents = pgTable('workshop_security_audit_events', {
  eventId: uuid('event_id').primaryKey(),
  eventType: text('event_type').notNull(),
  actorProfileId: uuid('actor_profile_id').references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  subjectProfileId: uuid('subject_profile_id').references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  detailsEnvelope: jsonb('details_envelope').notNull().$type<unknown>(),
  occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  check('workshop_security_audit_events_event_id_v7', uuidV7Check(table.eventId)),
  check(
    'workshop_security_audit_events_details_envelope',
    versionedObjectEnvelopeCheck(table.detailsEnvelope),
  ),
  index('workshop_security_audit_events_subject_time_idx')
    .on(table.subjectProfileId, table.occurredAt),
]);
