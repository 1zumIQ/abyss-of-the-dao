import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopPackageType } from './enums';
import { workshopPublisherProfiles } from './profiles';
import { jsSafeNonnegativeIntegerCheck, uuidV7Check } from './shared';

export const workshopPackages = pgTable('workshop_packages', {
  packageRecordId: uuid('package_record_id').primaryKey(),
  type: workshopPackageType('type').notNull(),
  authoringMode: text('authoring_mode').$type<'full' | 'single_character'>().notNull().default('full'),
  slug: text('slug').notNull(),
  ownerProfileId: uuid('owner_profile_id'),
  publisherId: text('publisher_id'),
  packageId: text('package_id').generatedAlwaysAs(sql`
    case
      when "type" = 'dlc' then 'dlc:daoyuan.' || "slug"
      else 'mod:' || "publisher_id" || '.' || "slug"
    end
  `).notNull(),
  createdByProfileId: uuid('created_by_profile_id').notNull().references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  firstPublishedAt: timestamp('first_published_at', { withTimezone: true, mode: 'date' }),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  deletedByProfileId: uuid('deleted_by_profile_id').references(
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
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  check('workshop_packages_authoring_mode', sql`${table.authoringMode} in ('full', 'single_character')`),
  check('workshop_packages_package_record_id_v7', uuidV7Check(table.packageRecordId)),
  check(
    'workshop_packages_slug_format',
    sql`${table.slug} ~ '^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$'`,
  ),
  check(
    'workshop_packages_slug_length',
    sql`char_length(${table.slug}) between 1 and 64`,
  ),
  check(
    'workshop_packages_owner_shape',
    sql`(
      ${table.type} = 'mod'
      and ${table.ownerProfileId} is not null
      and ${table.publisherId} is not null
      and ${table.createdByProfileId} = ${table.ownerProfileId}
    ) or (
      ${table.type} = 'dlc'
      and ${table.ownerProfileId} is null
      and ${table.publisherId} is null
    )`,
  ),
  check(
    'workshop_packages_soft_delete_pair',
    sql`(${table.deletedAt} is null) = (${table.deletedByProfileId} is null)`,
  ),
  check(
    'workshop_packages_delete_requires_release',
    sql`${table.deletedAt} is null or ${table.firstPublishedAt} is not null`,
  ),
  check(
    'workshop_packages_availability_revision_range',
    jsSafeNonnegativeIntegerCheck(table.availabilityRevision),
  ),
  check(
    'workshop_packages_availability_revision_parity',
    sql`(${table.availabilityRevision} % 2 = 0) = (${table.deletedAt} is null)`,
  ),
  check(
    'workshop_packages_availability_time',
    sql`${table.availabilityUpdatedAt} >= ${table.createdAt}
      and ${table.updatedAt} >= ${table.availabilityUpdatedAt}
      and (${table.deletedAt} is null
        or ${table.deletedAt} = ${table.availabilityUpdatedAt})`,
  ),
  check(
    'workshop_packages_unpublished_availability',
    sql`${table.firstPublishedAt} is not null
      or (${table.deletedAt} is null and ${table.availabilityRevision} = 0)`,
  ),
  foreignKey({
    name: 'workshop_packages_mod_owner_publisher_fk',
    columns: [table.ownerProfileId, table.publisherId],
    foreignColumns: [
      workshopPublisherProfiles.profileId,
      workshopPublisherProfiles.publisherId,
    ],
  }).onDelete('restrict'),
  unique('workshop_packages_record_package_id_unique')
    .on(table.packageRecordId, table.packageId),
  uniqueIndex('workshop_packages_package_id_unique').on(table.packageId),
  uniqueIndex('workshop_packages_mod_owner_slug_unique')
    .on(table.ownerProfileId, table.slug)
    .where(sql`${table.type} = 'mod'`),
  uniqueIndex('workshop_packages_dlc_slug_unique')
    .on(table.slug)
    .where(sql`${table.type} = 'dlc'`),
  index('workshop_packages_public_catalog_idx')
    .on(table.type, table.firstPublishedAt)
    .where(sql`${table.deletedAt} is null and ${table.firstPublishedAt} is not null`),
  index('workshop_packages_public_mod_publisher_idx')
    .on(table.publisherId, table.packageId)
    .where(sql`${table.type} = 'mod'
      and ${table.deletedAt} is null
      and ${table.firstPublishedAt} is not null`),
]);

export const workshopPackageEntryIdentities = pgTable('workshop_package_entry_identities', {
  entryId: uuid('entry_id').primaryKey(),
  packageRecordId: uuid('package_record_id').notNull().references(
    () => workshopPackages.packageRecordId,
    { onDelete: 'cascade' },
  ),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  check('workshop_package_entry_identities_entry_id_v7', uuidV7Check(table.entryId)),
  unique('workshop_package_entry_identities_package_entry_unique')
    .on(table.packageRecordId, table.entryId),
]);

export const workshopPackageAssetIdentities = pgTable('workshop_package_asset_identities', {
  assetId: uuid('asset_id').primaryKey(),
  packageRecordId: uuid('package_record_id').notNull().references(
    () => workshopPackages.packageRecordId,
    { onDelete: 'cascade' },
  ),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  check('workshop_package_asset_identities_asset_id_v7', uuidV7Check(table.assetId)),
  unique('workshop_package_asset_identities_package_asset_unique')
    .on(table.packageRecordId, table.assetId),
]);
