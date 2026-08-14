import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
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
import { uuidV7Check, versionedObjectEnvelopeCheck } from './shared';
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
  check('workshop_review_decisions_id_v7', uuidV7Check(table.decisionId)),
  check('workshop_review_decisions_audit_id_v7', uuidV7Check(table.auditEventId)),
  check(
    'workshop_review_decisions_details_hash_format',
    sql`${table.detailsHash} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'workshop_review_decisions_details_envelope',
    sql`(
      ${versionedObjectEnvelopeCheck(table.detailsEnvelope)}
      and ${table.detailsEnvelope} ->> 'schemaVersion' = '1'
      and ${table.detailsEnvelope} #>> '{data,outcome}' = ${table.outcome}::text
      and (
        (${table.outcome} = 'approved'
          and jsonb_typeof(${table.detailsEnvelope} #> '{data,note}')
            in ('null', 'string')
          and (jsonb_typeof(${table.detailsEnvelope} #> '{data,note}') = 'null'
            or char_length(${table.detailsEnvelope} #>> '{data,note}') <= 2000))
        or (${table.outcome} = 'rejected'
          and jsonb_typeof(${table.detailsEnvelope} #> '{data,reason}') = 'string'
          and char_length(btrim(${table.detailsEnvelope} #>> '{data,reason}')) > 0
          and char_length(${table.detailsEnvelope} #>> '{data,reason}') <= 4000
          and jsonb_typeof(${table.detailsEnvelope} #> '{data,feedback}') = 'array'
          and jsonb_array_length(${table.detailsEnvelope} #> '{data,feedback}') <= 256)
      )
      and octet_length(${table.detailsEnvelope}::text) <= 32768
    ) is true`,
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

export const workshopSubmissionReviewClaims = pgTable('workshop_submission_review_claims', {
  submissionId: uuid('submission_id').primaryKey(),
  claimId: uuid('claim_id').notNull(),
  claimedByProfileId: uuid('claimed_by_profile_id').notNull(),
  claimGeneration: integer('claim_generation').notNull().default(1),
  claimedAt: timestamp('claimed_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check(
    'workshop_submission_review_claims_shape',
    sql`${table.claimGeneration} > 0
      and ${table.expiresAt} > ${table.claimedAt}
      and ${table.expiresAt} <= ${table.claimedAt} + interval '10 minutes'
      and ${table.updatedAt} >= ${table.claimedAt}`,
  ),
  check('workshop_submission_review_claims_claim_id_v7', uuidV7Check(table.claimId)),
  foreignKey({
    name: 'workshop_submission_review_claims_submission_fk',
    columns: [table.submissionId],
    foreignColumns: [workshopSubmissions.submissionId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'workshop_submission_review_claims_reviewer_fk',
    columns: [table.claimedByProfileId],
    foreignColumns: [workshopPublisherProfiles.profileId],
  }).onDelete('restrict'),
  unique('workshop_submission_review_claims_claim_id_unique').on(table.claimId),
  index('workshop_submission_review_claims_expiry_idx').on(table.expiresAt),
  index('workshop_submission_review_claims_reviewer_idx')
    .on(table.claimedByProfileId, table.expiresAt),
]);
