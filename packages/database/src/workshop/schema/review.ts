import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopPackageAuditEvents } from './audit';
import {
  workshopReviewDecisionOutcome,
  workshopRole,
} from './enums';
import { workshopPublisherProfiles } from './profiles';

import { workshopSubmissions } from './validation';

export const workshopReviewDecisions = pgTable('workshop_review_decisions', {
  decisionId: uuid('decision_id').primaryKey(),
  submissionId: uuid('submission_id').notNull(),
  packageRecordId: uuid('package_record_id').notNull(),
  outcome: workshopReviewDecisionOutcome('outcome').notNull(),
  reviewerProfileId: uuid('reviewer_profile_id').notNull(),
  reviewerEffectiveRole: workshopRole('reviewer_effective_role').notNull(),
  detailsEnvelope: jsonb('details_envelope').notNull().$type<unknown>(),
  detailsHash: text('details_hash').notNull(),
  auditEventId: uuid('audit_event_id').notNull(),
  decidedAt: timestamp('decided_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check(
    'workshop_review_decisions_details_envelope',
    sql`(${table.detailsEnvelope} #>> '{data,outcome}' = ${table.outcome}::text
      and octet_length(${table.detailsEnvelope}::text) <= 32768) is true`,
  ),
  foreignKey({
    name: 'workshop_review_decisions_submission_fk',
    columns: [table.submissionId, table.packageRecordId],
    foreignColumns: [
      workshopSubmissions.submissionId,
      workshopSubmissions.packageRecordId,
    ],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_review_decisions_reviewer_fk',
    columns: [table.reviewerProfileId],
    foreignColumns: [workshopPublisherProfiles.profileId],
  }).onDelete('restrict'),
  foreignKey({
    name: 'workshop_review_decisions_audit_fk',
    columns: [table.auditEventId, table.packageRecordId, table.reviewerProfileId],
    foreignColumns: [
      workshopPackageAuditEvents.eventId,
      workshopPackageAuditEvents.packageRecordId,
      workshopPackageAuditEvents.actorProfileId,
    ],
  }).onDelete('cascade'),
  unique('workshop_review_decisions_submission_unique').on(table.submissionId),
  unique('workshop_review_decisions_audit_unique').on(table.auditEventId),
  unique('workshop_review_decisions_outcome_unique').on(table.decisionId, table.outcome),
  unique('workshop_review_decisions_approved_identity_unique').on(
    table.decisionId,
    table.outcome,
    table.submissionId,
    table.packageRecordId,
  ),
  index('workshop_review_decisions_package_decided_idx')
    .on(table.packageRecordId, table.decidedAt),
]);

/**
 * Who has a waiting submission's review page open: one row per reviewer per submission, renewed by
 * the page's heartbeat. A row whose last heartbeat is older than the presence window no longer
 * counts, and heartbeats delete such rows; presence is advisory and kept as no history, so it
 * leaves with its submission or its reviewer. The guard stamps each heartbeat with database time
 * and keeps a row's identity fixed.
 */
export const workshopReviewPresence = pgTable('workshop_review_presence', {
  submissionId: uuid('submission_id').notNull(),
  packageRecordId: uuid('package_record_id').notNull(),
  reviewerProfileId: uuid('reviewer_profile_id').notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  primaryKey({
    name: 'workshop_review_presence_pk',
    columns: [table.submissionId, table.reviewerProfileId],
  }),
  foreignKey({
    name: 'workshop_review_presence_submission_fk',
    columns: [table.submissionId, table.packageRecordId],
    foreignColumns: [
      workshopSubmissions.submissionId,
      workshopSubmissions.packageRecordId,
    ],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_review_presence_reviewer_fk',
    columns: [table.reviewerProfileId],
    foreignColumns: [workshopPublisherProfiles.profileId],
  }).onDelete('cascade'),
  index('workshop_review_presence_reviewer_idx').on(table.reviewerProfileId, table.lastSeenAt),
]);
