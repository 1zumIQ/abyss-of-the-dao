import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  pgTable,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopPackageVersionWorkflows } from './authoring';
import { workshopPackages } from './packages';
import { workshopPublisherProfiles } from './profiles';
import { jsSafeNonnegativeIntegerCheck } from './shared';

/**
 * Canonical quota owner for the one current unpublished work item of a package.
 * The allocation survives Draft -> Submission -> publication attempts and moves
 * to a successor work item when a rejected submission is revised.
 */
export const workshopUnpublishedQuotaAllocations = pgTable(
  'workshop_unpublished_quota_allocations',
  {
    packageRecordId: uuid('package_record_id').primaryKey(),
    workItemId: uuid('work_item_id').notNull(),
    contentOwnerProfileId: uuid('content_owner_profile_id'),
    contentBytes: bigint('content_bytes', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'workshop_unpublished_quota_allocations_content_bytes_range',
      jsSafeNonnegativeIntegerCheck(table.contentBytes),
    ),
    check(
      'workshop_unpublished_quota_allocations_content_owner_shape',
      sql`(${table.contentOwnerProfileId} is null) = (${table.contentBytes} = 0)`,
    ),
    check(
      'workshop_unpublished_quota_allocations_timestamp_order',
      sql`${table.updatedAt} >= ${table.createdAt}`,
    ),
    foreignKey({
      name: 'workshop_unpublished_quota_allocations_package_fk',
      columns: [table.packageRecordId],
      foreignColumns: [workshopPackages.packageRecordId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_unpublished_quota_allocations_workflow_fk',
      columns: [table.packageRecordId, table.workItemId],
      foreignColumns: [
        workshopPackageVersionWorkflows.packageRecordId,
        workshopPackageVersionWorkflows.workItemId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'workshop_unpublished_quota_allocations_content_owner_fk',
      columns: [table.contentOwnerProfileId],
      foreignColumns: [workshopPublisherProfiles.profileId],
    }).onDelete('restrict'),
    unique('workshop_unpublished_quota_allocations_work_item_unique')
      .on(table.workItemId),
    unique('workshop_unpublished_quota_allocations_package_work_item_unique')
      .on(table.packageRecordId, table.workItemId),
    index('workshop_unpublished_quota_allocations_owner_idx')
      .on(table.contentOwnerProfileId),
  ],
);
