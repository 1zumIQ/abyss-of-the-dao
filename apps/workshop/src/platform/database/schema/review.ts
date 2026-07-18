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
import { workshopPackageVersionWorkflows } from './authoring';
import {
  workshopReleasePublicationStatus,
  workshopReviewDecisionOutcome,
  workshopRole,
} from './enums';
import { workshopPackages } from './packages';
import { workshopPublisherProfiles } from './profiles';
import { uuidV7Check, versionedObjectEnvelopeCheck } from './shared';
import { workshopSubmissions } from './validation';

export const workshopReviewDecisions = pgTable('workshop_review_decisions', {
  decisionId: uuid('decision_id').primaryKey(),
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
    'workshop_review_decisions_hashes_format',
    sql`${table.snapshotHash} ~ '^[0-9a-f]{64}$'
      and ${table.rulesetManifestHash} ~ '^[0-9a-f]{64}$'
      and ${table.reportHash} ~ '^[0-9a-f]{64}$'
      and ${table.contentHash} ~ '^[0-9a-f]{64}$'
      and ${table.detailsHash} ~ '^[0-9a-f]{64}$'`,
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
    ) is true`,
  ),
  check(
    'workshop_review_decisions_version_format',
    sql`${table.version} ~ '^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$'`,
  ),
  foreignKey({
    name: 'workshop_review_decisions_submission_fk',
    columns: [
      table.submissionId,
      table.packageRecordId,
      table.workItemId,
      table.snapshotId,
      table.snapshotHash,
      table.contentHash,
      table.packageId,
      table.version,
      table.reportHash,
    ],
    foreignColumns: [
      workshopSubmissions.submissionId,
      workshopSubmissions.packageRecordId,
      workshopSubmissions.workItemId,
      workshopSubmissions.snapshotId,
      workshopSubmissions.snapshotHash,
      workshopSubmissions.contentHash,
      workshopSubmissions.packageId,
      workshopSubmissions.version,
      workshopSubmissions.reportHash,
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
  unique('workshop_review_decisions_approved_lineage_unique').on(
    table.decisionId,
    table.outcome,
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
  ),
  index('workshop_review_decisions_package_decided_idx')
    .on(table.packageRecordId, table.decidedAt),
]);

export const workshopSubmissionReviewClaims = pgTable('workshop_submission_review_claims', {
  submissionId: uuid('submission_id').primaryKey(),
  claimId: uuid('claim_id').notNull(),
  packageRecordId: uuid('package_record_id').notNull(),
  workItemId: uuid('work_item_id').notNull(),
  snapshotId: uuid('snapshot_id').notNull(),
  snapshotHash: text('snapshot_hash').notNull(),
  packageId: text('package_id').notNull(),
  version: text('version').notNull(),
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
  check(
    'workshop_submission_review_claims_snapshot_hash_format',
    sql`${table.snapshotHash} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'workshop_submission_review_claims_version_format',
    sql`${table.version} ~ '^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$'`,
  ),
  foreignKey({
    name: 'workshop_submission_review_claims_submission_fk',
    columns: [
      table.submissionId,
      table.packageRecordId,
      table.workItemId,
      table.snapshotId,
      table.snapshotHash,
      table.packageId,
      table.version,
    ],
    foreignColumns: [
      workshopSubmissions.submissionId,
      workshopSubmissions.packageRecordId,
      workshopSubmissions.workItemId,
      workshopSubmissions.snapshotId,
      workshopSubmissions.snapshotHash,
      workshopSubmissions.packageId,
      workshopSubmissions.version,
    ],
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

export const workshopReviewFeedback = pgTable('workshop_review_feedback', {
  feedbackId: uuid('feedback_id').primaryKey(),
  reviewDecisionId: uuid('review_decision_id').notNull(),
  decisionOutcome: workshopReviewDecisionOutcome('decision_outcome')
    .notNull()
    .default('rejected'),
  ordinal: integer('ordinal').notNull(),
  feedbackEnvelope: jsonb('feedback_envelope').notNull().$type<unknown>(),
  feedbackHash: text('feedback_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check('workshop_review_feedback_id_v7', uuidV7Check(table.feedbackId)),
  check('workshop_review_feedback_ordinal', sql`${table.ordinal} >= 0`),
  check(
    'workshop_review_feedback_rejected_only',
    sql`${table.decisionOutcome} = 'rejected'`,
  ),
  check(
    'workshop_review_feedback_hash_format',
    sql`${table.feedbackHash} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'workshop_review_feedback_envelope',
    sql`(
      ${versionedObjectEnvelopeCheck(table.feedbackEnvelope)}
      and ${table.feedbackEnvelope} ->> 'schemaVersion' = '1'
      and ${table.feedbackEnvelope} #>> '{data,feedbackId}' = ${table.feedbackId}::text
      and ${table.feedbackEnvelope} #>> '{data,source}' = 'review'
      and jsonb_typeof(${table.feedbackEnvelope} #> '{data,message}') = 'string'
      and char_length(btrim(${table.feedbackEnvelope} #>> '{data,message}')) > 0
      and char_length(${table.feedbackEnvelope} #>> '{data,message}') <= 1000
      and jsonb_typeof(${table.feedbackEnvelope} #> '{data,locator}') = 'object'
      and jsonb_typeof(${table.feedbackEnvelope} #> '{data,relatedLocators}') = 'array'
      and jsonb_array_length(
        ${table.feedbackEnvelope} #> '{data,relatedLocators}'
      ) <= 32
    ) is true`,
  ),
  foreignKey({
    name: 'workshop_review_feedback_rejected_decision_fk',
    columns: [table.reviewDecisionId, table.decisionOutcome],
    foreignColumns: [workshopReviewDecisions.decisionId, workshopReviewDecisions.outcome],
  }).onDelete('cascade'),
  unique('workshop_review_feedback_decision_ordinal_unique')
    .on(table.reviewDecisionId, table.ordinal),
]);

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
  status: workshopReleasePublicationStatus('status').notNull().default('pending'),
  inputEnvelope: jsonb('input_envelope').notNull().$type<unknown>(),
  inputHash: text('input_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check(
    'workshop_release_publications_id_v7',
    uuidV7Check(table.releasePublicationId),
  ),
  check(
    'workshop_release_publications_approved_only',
    sql`${table.decisionOutcome} = 'approved'`,
  ),
  check(
    'workshop_release_publications_hashes_format',
    sql`${table.snapshotHash} ~ '^[0-9a-f]{64}$'
      and ${table.rulesetManifestHash} ~ '^[0-9a-f]{64}$'
      and ${table.reportHash} ~ '^[0-9a-f]{64}$'
      and ${table.contentHash} ~ '^[0-9a-f]{64}$'
      and ${table.inputHash} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'workshop_release_publications_input_envelope',
    sql`(
      ${versionedObjectEnvelopeCheck(table.inputEnvelope)}
      and ${table.inputEnvelope} ->> 'schemaVersion' = '1'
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
      and ${table.inputEnvelope} #>> '{data,version}' = ${table.version}
    ) is true`,
  ),
  check(
    'workshop_release_publications_version_format',
    sql`${table.version} ~ '^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$'`,
  ),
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
  index('workshop_release_publications_status_created_idx')
    .on(table.status, table.createdAt),
]);
