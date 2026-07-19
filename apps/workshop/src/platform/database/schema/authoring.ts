import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  type PgTableExtraConfigValue,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopWorkItemStatus } from './enums';
import { workshopPackages } from './packages';
import { workshopPublisherProfiles } from './profiles';
import {
  getWorkshopPackageReleaseReference,
  getWorkshopSubmissionLineageReference,
} from './references';
import {
  jsSafeNonnegativeIntegerCheck,
  uuidV7Check,
  versionedObjectEnvelopeCheck,
} from './shared';

export const workshopPackageVersionWorkflows = pgTable('workshop_package_version_workflows', {
  workItemId: uuid('work_item_id').primaryKey(),
  packageRecordId: uuid('package_record_id').notNull().references(
    () => workshopPackages.packageRecordId,
    { onDelete: 'cascade' },
  ),
  baseReleaseId: uuid('base_release_id'),
  revisedFromSubmissionId: uuid('revised_from_submission_id'),
  status: workshopWorkItemStatus('status').notNull().default('draft'),
  createdByProfileId: uuid('created_by_profile_id').notNull().references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
}, (table): PgTableExtraConfigValue[] => [
  check('workshop_package_version_workflows_work_item_id_v7', uuidV7Check(table.workItemId)),
  check(
    'workshop_package_version_workflows_base_release_id_v7',
    sql`${table.baseReleaseId} is null or ${uuidV7Check(table.baseReleaseId)}`,
  ),
  check(
    'workshop_package_version_workflows_revised_submission_id_v7',
    sql`${table.revisedFromSubmissionId} is null or ${uuidV7Check(table.revisedFromSubmissionId)}`,
  ),
  check(
    'workshop_package_version_workflows_terminal_state',
    sql`(
      ${table.status} in ('rejected', 'published')
      and ${table.completedAt} is not null
    ) or (
      ${table.status} not in ('rejected', 'published')
      and ${table.completedAt} is null
    )`,
  ),
  foreignKey({
    name: 'workshop_package_version_workflows_base_release_fk',
    columns: [table.packageRecordId, table.baseReleaseId],
    foreignColumns: [
      getWorkshopPackageReleaseReference().packageRecordId,
      getWorkshopPackageReleaseReference().releaseId,
    ],
  }).onDelete('restrict'),
  foreignKey({
    name: 'workshop_package_version_workflows_revised_submission_fk',
    columns: [table.packageRecordId, table.revisedFromSubmissionId],
    foreignColumns: [
      getWorkshopSubmissionLineageReference().packageRecordId,
      getWorkshopSubmissionLineageReference().submissionId,
    ],
  }).onDelete('cascade'),
  uniqueIndex('workshop_package_version_workflows_active_package_unique')
    .on(table.packageRecordId)
    .where(sql`${table.completedAt} is null`),
  uniqueIndex('workshop_package_version_workflows_revised_submission_unique')
    .on(table.revisedFromSubmissionId)
    .where(sql`${table.revisedFromSubmissionId} is not null`),
  unique('workshop_package_version_workflows_package_work_item_unique')
    .on(table.packageRecordId, table.workItemId),
  index('workshop_package_version_workflows_package_created_idx')
    .on(table.packageRecordId, table.createdAt),
  index('workshop_package_version_workflows_status_created_idx')
    .on(table.status, table.createdAt),
]);

export const workshopAuthoringDrafts = pgTable('workshop_authoring_drafts', {
  draftId: uuid('draft_id').primaryKey(),
  workItemId: uuid('work_item_id').notNull().references(
    () => workshopPackageVersionWorkflows.workItemId,
    { onDelete: 'cascade' },
  ),
  revision: bigint('revision', { mode: 'number' }).notNull().default(0),
  contentEnvelope: jsonb('content_envelope').notNull().$type<unknown>(),
  contentHash: text('content_hash').notNull(),
  payloadBytes: bigint('payload_bytes', { mode: 'number' }).notNull(),
  createdByProfileId: uuid('created_by_profile_id').notNull().references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  updatedByProfileId: uuid('updated_by_profile_id').notNull().references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  frozenAt: timestamp('frozen_at', { withTimezone: true, mode: 'date' }),
}, (table) => [
  check('workshop_authoring_drafts_draft_id_v7', uuidV7Check(table.draftId)),
  check(
    'workshop_authoring_drafts_revision_nonnegative',
    jsSafeNonnegativeIntegerCheck(table.revision),
  ),
  check(
    'workshop_authoring_drafts_content_envelope',
    versionedObjectEnvelopeCheck(table.contentEnvelope),
  ),
  check(
    'workshop_authoring_drafts_content_hash_format',
    sql`${table.contentHash} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'workshop_authoring_drafts_payload_bytes_nonnegative',
    jsSafeNonnegativeIntegerCheck(table.payloadBytes),
  ),
  uniqueIndex('workshop_authoring_drafts_work_item_unique').on(table.workItemId),
  unique('workshop_authoring_drafts_draft_work_item_unique')
    .on(table.draftId, table.workItemId),
  index('workshop_authoring_drafts_updated_idx').on(table.updatedAt),
]);
