import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Effect from 'effect/Effect';

import { workshopActorSchema, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type {
  WorkshopCallerLockedRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import { reviewFeedbackSchemaV1 } from '@daoyuan/review/domain/feedback';
import {
  reviewDecidedItemSchemaV1,
  reviewDecisionReadModelSchemaV1,
  reviewSubmissionLineageSchemaV1,
  type ReviewSubmissionLineageV1,
} from '@daoyuan/review/domain';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution/contracts';
import {
  PUBLICATION_BUILD_PROFILE_V3,
  PUBLICATION_BUILD_PROFILE_V4,
  type PublicationPlanSelection,
} from '@daoyuan/publication/domain/build-plan';
import {
  approvalCatalogReference,
  storeApprovalCardManifests,
} from '@daoyuan/publication/server/approval-catalog';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  type CommittedPublicationWorkflowStarter,
} from '@daoyuan/publication/domain/attempt';
import {
  projectValidationSnapshotToSubmissionContent,
  storedSubmissionContentDataSchema,
} from '@daoyuan/domain/submission/content';
import {
  validationSnapshotDataSchemaV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  encodeSubmissionContent,
  encodeSubmissionReviewQueueSummary,
  encodeValidationExecutionReport,
} from '@daoyuan/validation/server/canonical';
import { createStaticWorkshopValidationCatalogPort, encodeValidationSnapshotFixture } from '@daoyuan/validation/testing/static-catalog';
import {
  storedReviewSnapshot,
  createReviewTestSnapshot as createValidValidationSnapshot,
} from './__fixtures__/review';
import {
  withReplicaFixtureWrites,
} from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import {
  expectEnvelopeColumnsAreProjected,
  inLoggedTransaction,
  type QueryLogEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import { workshopReviewDecisions } from '@daoyuan/database/workshop/schema';
import {
  seedWorkshopAuthoringDraft,
  seedWorkshopPackage,
  seedWorkshopProfileUsage,
  seedWorkshopPublisherProfile,
  seedWorkshopRoleGrant,
  seedWorkshopSubmission,
  seedWorkshopUnpublishedQuotaAllocation,
  seedWorkshopValidationRun,
  seedWorkshopValidationSnapshot,
  seedWorkshopVersionWorkflow,
} from '@daoyuan/database/testing/workshop/fixtures';
import { eq, sql } from 'drizzle-orm';

import {
  encodePublicationBuildPlan,
  encodeReviewDecisionDetails,
  hashPersistedReviewEnvelope,
} from './canonical';
import {
  createWorkshopApprovalPublicationPlanFactory,
} from './approval-publication';
import {
  createDrizzleWorkshopReviewDecisionStep,
  createWorkshopReviewDecisionOperation,
  createWorkshopReviewDecisionSubmission,
} from './decision-operation';
import {
  ReviewDecisionAnalysisRejectedError,
  type ReviewDecisionAnalysisParticipant,
} from './decision-participant';
import { createDrizzleWorkshopReviewAssetPersistence } from './drizzle-asset-persistence';
import { createDrizzleWorkshopReviewDecisionPersistence } from './drizzle-decision-persistence';
import { createDrizzleWorkshopReviewReadPersistence } from './drizzle-read-persistence';
import * as readPersistence from './drizzle-read-persistence';
import { createDrizzleWorkshopReviewPresenceOperations } from './presence';
import { listWorkshopPublicationOperations } from './publication-read-operations';
import { createDrizzleWorkshopReviewReadOperations } from './read-operations';
import { countWaitingReviewSubmissions } from './waiting-submissions';
import { projectReviewMutationToken } from './transport';
import { createStoredSubmissionContent } from '@daoyuan/domain/submission/testing/validation-fixtures';

/** The stored form of test content: Regex/script bodies move to test resources. */
const storedReviewContent = (content: Parameters<typeof createStoredSubmissionContent>[0]) => createStoredSubmissionContent(content).content;

function createTestReviewPersistence() {
  return Object.freeze({
    ...createDrizzleWorkshopReviewReadPersistence(),
    ...createDrizzleWorkshopReviewAssetPersistence(),
    ...createDrizzleWorkshopReviewDecisionPersistence(),
  });
}

async function readSubmissionAsset(transaction: WorkshopDatabaseTransaction, assetId: string) {
  const persistence = createTestReviewPersistence();
  const submission = await persistence.readSubmissionAccess(transaction, ids.submission);
  return submission.ok
    ? persistence.readSubmissionAsset(transaction, submission.value, assetId)
    : submission;
}

function readFixtureAsset(assetId: string) {
  return inTransaction((transaction) => readSubmissionAsset(transaction, assetId));
}

function createTestReviewDecisionOperation(
  generatedIds: readonly string[] = [],
  analysis?: ReviewDecisionAnalysisParticipant<WorkshopDatabaseTransaction>,
) {
  const persistence = createTestReviewPersistence();
  const idsToGenerate = [...generatedIds];
  return Object.freeze({
    persistence,
    decide: createWorkshopReviewDecisionOperation({
      readPersistence: persistence,
      decisionPersistence: persistence,
      catalog: createStaticWorkshopValidationCatalogPort(trustedCatalogSnapshotCodec.decode(snapshot.trustedCatalog).data),
      approvalPublicationPlan,
      ...(analysis ? { analysis } : {}),
      generateId: () => idsToGenerate.shift() ?? ids.decisionAudit,
      now: () => '2026-07-19T00:00:30.000Z',
    }),
  });
}

const ids = {
  owner: '019b1022-8a8e-7a86-96e8-3d458ac37201',
  reviewer: '019b1022-8a8e-7a86-96e8-3d458ac37202',
  roleGrant: '019b1022-8a8e-7a86-96e8-3d458ac37203',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac37204',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac37205',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac37206',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac37207',
  run: '019b1022-8a8e-7a86-96e8-3d458ac37208',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac37209',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac3720f',
  decisionAudit: '019b1022-8a8e-7a86-96e8-3d458ac37210',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac37211',
  feedback: '019b1022-8a8e-7a86-96e8-3d458ac37212',
  plannedRelease: '019b1022-8a8e-7a86-96e8-3d458ac37213',
  initialAttempt: '019b1022-8a8e-7a86-96e8-3d458ac37214',
  releaseBuild: '019b1022-8a8e-7a86-96e8-3d458ac37215',
  releaseArtifact: '019b1022-8a8e-7a86-96e8-3d458ac37216',
  releaseAsset: '019b1022-8a8e-7a86-96e8-3d458ac37217',
  releaseAssetObject: '019b1022-8a8e-7a86-96e8-3d458ac37218',
  privateAsset: '019b1022-8a8e-7a86-96e8-3d458ac37219',
  privateAssetObject: '019b1022-8a8e-7a86-96e8-3d458ac3721a',
  uploadIntent: '019b1022-8a8e-7a86-96e8-3d458ac3721b',
  draftRevision: '019b1022-8a8e-7a86-96e8-3d458ac3721c',
} as const;

const ownerPublisherId = `pub_v1_${'a'.repeat(32)}`;
const reviewerPublisherId = `pub_v1_${'b'.repeat(32)}`;
const packageId = `mod:${ownerPublisherId}.snow`;
const rulesetVersion = 'review-adapter-v1';
const previewPublicOrigin = 'https://workshop-preview.public.blob.example.test';
const previewPublicStoreIdentity = 'workshop-preview-blob-public';

const reviewer: WorkshopActor = {
  profileId: ids.reviewer,
  publisherId: reviewerPublisherId,
  status: 'active',
  roles: ['moderator'],
};

const snapshot = validationSnapshotDataSchemaV3.parse({
  ...createValidValidationSnapshot(),
  packageRecordId: ids.packageRecord,
  packageId,
  workItemId: ids.workItem,
  draftId: ids.draft,
  revision: 0,
  sourceDraftHash: 'c'.repeat(64),
});
const encodedSnapshot = encodeValidationSnapshotFixture(storedReviewSnapshot(snapshot));
const snapshotHash = encodedSnapshot.snapshotHash;
const projected = projectValidationSnapshotToSubmissionContent(snapshot);
if (!projected.success) throw new TypeError('Expected valid submission content');
const content = {
  ...projected.data,
  package: {
    ...projected.data.package,
    id: packageId,
    name: `${ownerPublisherId}.snow`,
    publisherId: ownerPublisherId,
  },
};
const encodedContent = encodeSubmissionContent(storedReviewContent(content));
const encodedQueueSummary = encodeSubmissionReviewQueueSummary(storedReviewContent(content));
const report = {
  validationRunId: ids.run,
  snapshotId: ids.snapshot,
  draftId: ids.draft,
  revision: 0,
  sourceDraftHash: 'c'.repeat(64),
  snapshotHash,
  catalogHash: snapshot.catalogHash,
  rulesetVersion,
  status: 'completed' as const,
  findings: [],
  summary: {
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    gate: 'passed' as const,
  },
};
const encodedReport = encodeValidationExecutionReport(report);
const approvalPublicationPlan = createWorkshopApprovalPublicationPlanFactory({
  environment: 'preview',
  trustDomain: 'preview',
  activeKeyId: 'workshop-preview-review-integration-v1',
  publicStoreIdentity: previewPublicStoreIdentity,
  publicOrigin: previewPublicOrigin,
  buildProfile: PUBLICATION_BUILD_PROFILE_V4,
});

/** The current rule set and catalog the fixture submission was validated against. */
const currentQueueChecks = {
  currentRulesetVersion: rulesetVersion,
  currentCatalogHash: snapshot.catalogHash,
} as const;
/** The first page of the whole desk, as a MOD reviewer reads it. */
const queueReadQuery = {
  packageType: 'all',
  lane: 'all',
  cursor: null,
  limit: 30,
  allowedPackageTypes: ['mod'],
  ...currentQueueChecks,
} as const;

let testDatabase: WorkshopPGliteTestDatabase;
let database: PGlite;

async function seedAwaitingSubmission(): Promise<void> {
  await withReplicaFixtureWrites(database, async () => {
    await seedWorkshopPublisherProfile(testDatabase, {
      profileId: ids.owner, publisherId: ownerPublisherId, lastKnownUsername: 'owner', lastKnownDisplayName: 'Owner',
    });
    await seedWorkshopPublisherProfile(testDatabase, {
      profileId: ids.reviewer, publisherId: reviewerPublisherId,
      lastKnownUsername: 'reviewer', lastKnownDisplayName: 'Reviewer',
    });
    await seedWorkshopProfileUsage(testDatabase, { profileId: ids.owner, unpublishedContentBytes: encodedContent.payloadBytes });
    await seedWorkshopProfileUsage(testDatabase, { profileId: ids.reviewer });
    await seedWorkshopRoleGrant(testDatabase, { roleGrantId: ids.roleGrant, profileId: ids.reviewer, role: 'moderator' });
    await seedWorkshopPackage(testDatabase, {
      packageRecordId: ids.packageRecord, slug: 'snow', ownerProfileId: ids.owner, publisherId: ownerPublisherId,
    });
    await seedWorkshopVersionWorkflow(testDatabase, {
      workItemId: ids.workItem, packageRecordId: ids.packageRecord, status: 'awaiting_review', createdByProfileId: ids.owner,
    });
    await seedWorkshopAuthoringDraft(testDatabase, {
      draftId: ids.draft,
      workItemId: ids.workItem,
      contentEnvelope: snapshot.draft,
      contentHash: snapshot.sourceDraftHash,
      payloadBytes: encodedSnapshot.payloadBytes,
      createdByProfileId: ids.owner,
      frozenAt: sql`statement_timestamp()`,
    });
    await seedWorkshopValidationSnapshot(testDatabase, {
      snapshotId: ids.snapshot,
      packageRecordId: ids.packageRecord,
      workItemId: ids.workItem,
      draftId: ids.draft,
      sourceDraftHash: snapshot.sourceDraftHash,
      snapshotHash: encodedSnapshot.snapshotHash,
      contentEnvelope: encodedSnapshot.envelope,
      payloadBytes: encodedSnapshot.payloadBytes,
      createdByProfileId: ids.owner,
    });
    await seedWorkshopValidationRun(testDatabase, {
      validationRunId: ids.run,
      snapshotId: ids.snapshot,
      rulesetVersion,
      reportEnvelope: encodedReport.envelope,
      reportHash: encodedReport.reportHash,
      submissionCandidateEnvelope: encodedContent.envelope,
      submissionContentHash: encodedContent.contentHash,
      submissionPayloadBytes: encodedContent.payloadBytes,
      createdByProfileId: ids.owner,
    });
    await seedWorkshopSubmission(testDatabase, {
      submissionId: ids.submission,
      packageRecordId: ids.packageRecord,
      packageId,
      workItemId: ids.workItem,
      validationRunId: ids.run,
      contentHash: encodedContent.contentHash,
      reviewQueueSummaryEnvelope: encodedQueueSummary.envelope,
      version: content.package.version,
      submittedByProfileId: ids.owner,
      submittedAt: new Date('2026-07-19T00:00:00Z'),
    });
    await seedWorkshopUnpublishedQuotaAllocation(testDatabase, {
      packageRecordId: ids.packageRecord,
      workItemId: ids.workItem,
      contentOwnerProfileId: ids.owner,
      contentBytes: encodedContent.payloadBytes,
    });
  });
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  database = testDatabase.database;
  await seedAwaitingSubmission();
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((workshopDatabase) => workshopDatabase.transaction(operation));
}

type QueueReadQuery = Parameters<ReturnType<typeof createTestReviewPersistence>['listQueue']>[1];

function listQueue(query: Partial<QueueReadQuery> = {}) {
  return inTransaction((transaction) => (
    createTestReviewPersistence().listQueue(transaction, { ...queueReadQuery, ...query })
  ));
}

/** Writes a fixture row with triggers and foreign keys off. */
async function replicaQuery(statement: string, parameters: readonly unknown[] = []): Promise<void> {
  await withReplicaFixtureWrites(database, () => database.query(statement, [...parameters]));
}

/** Rewrites a frozen display name, leaving every stored hash naming the original. */
const tamperDisplayName = {
  submission: `
    update workshop_validation_runs
    set submission_candidate_envelope = jsonb_set(
      submission_candidate_envelope, '{data,package,displayName}', '"tampered"'::jsonb
    ) where validation_run_id = '${ids.run}'
  `,
  snapshot: `
    update workshop_validation_snapshots
    set content_envelope = jsonb_set(
      content_envelope, '{data,draft,data,displayName}', '"tampered"'::jsonb
    ) where snapshot_id = '${ids.snapshot}'
  `,
} as const;

async function banProfile(profileId: string): Promise<void> {
  await database.query(`
    update workshop_publisher_profiles
    set status = 'banned'
    where profile_id = $1
  `, [profileId]);
}

async function setWorkflowStatus(status: 'awaiting_review' | 'approved'): Promise<void> {
  await replicaQuery(`
    update workshop_package_version_workflows set status = $1 where work_item_id = $2
  `, [status, ids.workItem]);
}

async function deleteFixturePackage(): Promise<void> {
  await replicaQuery(`
    update workshop_packages
    set first_published_at = created_at,
      deleted_at = statement_timestamp(),
      deleted_by_profile_id = owner_profile_id,
      availability_revision = 1,
      availability_updated_at = statement_timestamp(),
      updated_at = statement_timestamp()
    where package_record_id = $1
  `, [ids.packageRecord]);
}

/** Turns the fixture package into a DLC, which a MOD-only reviewer may not see. */
async function convertFixturePackageToDlc(): Promise<void> {
  await replicaQuery(`
    update workshop_packages
    set type = 'dlc', owner_profile_id = null, publisher_id = null
    where package_record_id = $1
  `, [ids.packageRecord]);
}

async function currentMutationToken() {
  const visible = await inTransaction((transaction) => (
    createTestReviewPersistence().readSubmission(transaction, ids.submission)
  ));
  if (!visible.ok) throw new Error(visible.code);
  return projectReviewMutationToken(visible.value.queueItem);
}

async function lockFixtureSubmission(
  persistence: ReturnType<typeof createTestReviewPersistence>,
  transaction: WorkshopDatabaseTransaction,
) {
  const locked = await persistence.lockDecisionTarget(transaction, {
    actor: reviewer,
    submissionId: ids.submission,
    expectedSnapshotHash: snapshotHash,
  });
  if (!locked.ok) throw new Error(locked.code);
  return locked.value;
}

const otherLineageId = '019b1022-8a8e-7a86-96e8-3d458ac3ffff';
const driftHash = 'f'.repeat(64);

async function persistApproval(
  approvalCardManifests: (
    stored: ReturnType<typeof approvalCatalogReference>['cardManifests'],
  ) => ReturnType<typeof approvalCatalogReference>['cardManifests'] = (stored) => stored,
  lineageDrift: Partial<ReviewSubmissionLineageV1> = {},
) {
  const persistence = createTestReviewPersistence();
  return inTransaction(async (transaction) => {
    const target = await lockFixtureSubmission(persistence, transaction);
    const details = { outcome: 'approved' as const, note: 'Reviewed.' };
    const encoded = encodeReviewDecisionDetails(details);
    const approval = approvalCatalogReference(trustedCatalogSnapshotCodec.decode(snapshot.trustedCatalog).data);
    const buildPlan = approvalPublicationPlan.createPlan({
      plannedReleaseId: ids.plannedRelease,
      sourceLineage: {
        releasePublicationId: ids.publication,
        approvalDecisionId: ids.decision,
        ...reviewSubmissionLineageSchemaV1.parse(target.queueItem),
        baseReleaseId: target.baseReleaseId,
        ...lineageDrift,
      },
      approvalCatalogReference: approval.reference,
      approvalCatalogHash: approval.approvalCatalogHash,
      frozenAt: '2026-07-19T00:00:30.000Z',
    });
    const encodedBuildPlan = encodePublicationBuildPlan(buildPlan);
    return persistence.persistDecision(transaction, {
      target,
      decisionId: ids.decision,
      auditEventId: ids.decisionAudit,
      publication: {
        releasePublicationId: ids.publication,
        initialAttemptId: ids.initialAttempt,
        buildPlan,
        buildPlanEnvelope: encodedBuildPlan.envelope,
        buildPlanHash: encodedBuildPlan.sha256,
        approvalCardManifests: approvalCardManifests(approval.cardManifests),
      },
      details,
      detailsEnvelope: encoded.envelope,
      detailsHash: encoded.sha256,
    });
  });
}

/** Rejects the fixture submission with one review feedback item. */
async function persistRejection() {
  const persistence = createTestReviewPersistence();
  return inTransaction(async (transaction) => {
    const target = await lockFixtureSubmission(persistence, transaction);
    const feedback = reviewFeedbackSchemaV1.parse({
      source: 'review',
      feedbackId: ids.feedback,
      code: 'review_feedback',
      message: 'Clarify the summary.',
      locator: { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
      relatedLocators: [],
    });
    const details = {
      outcome: 'rejected' as const,
      reason: 'The summary needs clarification.',
      feedback: [feedback],
    };
    const encoded = encodeReviewDecisionDetails(details);
    return persistence.persistDecision(transaction, {
      target,
      decisionId: ids.decision,
      auditEventId: ids.decisionAudit,
      publication: null,
      details,
      detailsEnvelope: encoded.envelope,
      detailsHash: encoded.sha256,
    });
  });
}

/**
 * Re-freezes the fixture submission over a revised Draft, as validation and
 * submission would have: the snapshot, its run and the submission all name the
 * revision.
 */
async function refreezeSubmission(revision: Readonly<{
  draft: typeof snapshot.draft;
  assetSources: Readonly<Record<string, unknown>>;
  draftId?: string;
  baseRelease?: Readonly<{ releaseId: string; version: string }>;
}>) {
  const sourceDraftHash = hashPersistedReviewEnvelope(revision.draft);
  const revised = validationSnapshotDataSchemaV3.parse({ ...snapshot, ...revision, sourceDraftHash });
  const encodedRevisedSnapshot = encodeValidationSnapshotFixture(storedReviewSnapshot(revised));
  const projection = projectValidationSnapshotToSubmissionContent(revised);
  if (!projection.success) throw new TypeError('Expected valid revised submission content');
  const encodedRevisedContent = encodeSubmissionContent(storedReviewContent(projection.data));
  const encodedRevisedQueueSummary = encodeSubmissionReviewQueueSummary(storedReviewContent(projection.data));
  const encodedRevisedReport = encodeValidationExecutionReport({
    ...report,
    draftId: revised.draftId,
    sourceDraftHash,
    snapshotHash: encodedRevisedSnapshot.snapshotHash,
    catalogHash: revised.catalogHash,
  });

  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      update workshop_validation_snapshots
      set draft_id = $1, source_draft_hash = $2, snapshot_hash = $3,
        content_envelope = $4::jsonb, payload_bytes = $5
      where snapshot_id = $6
    `, [
      revised.draftId,
      sourceDraftHash,
      encodedRevisedSnapshot.snapshotHash,
      JSON.stringify(encodedRevisedSnapshot.envelope),
      encodedRevisedSnapshot.payloadBytes,
      ids.snapshot,
    ]);
    await database.query(`
      update workshop_validation_runs
      set report_envelope = $1::jsonb, report_hash = $2,
        submission_candidate_envelope = $3::jsonb,
        submission_content_hash = $4, submission_payload_bytes = $5
      where validation_run_id = $6
    `, [
      JSON.stringify(encodedRevisedReport.envelope),
      encodedRevisedReport.reportHash,
      JSON.stringify(encodedRevisedContent.envelope),
      encodedRevisedContent.contentHash,
      encodedRevisedContent.payloadBytes,
      ids.run,
    ]);
    await database.query(`
      update workshop_submissions
      set content_hash = $1, review_queue_summary_envelope = $2::jsonb, version = $3
      where submission_id = $4
    `, [
      encodedRevisedContent.contentHash,
      JSON.stringify(encodedRevisedQueueSummary.envelope),
      projection.data.package.version,
      ids.submission,
    ]);
  });

  return {
    snapshot: revised,
    snapshotHash: encodedRevisedSnapshot.snapshotHash,
    reportHash: encodedRevisedReport.reportHash,
    content: encodedRevisedContent,
  };
}

/**
 * `releaseProfile` is what the inherited release froze: profile v4 publishes
 * package-shared images; an older release (profile v3) keeps release-keyed ones.
 */
async function seedInheritedReleaseAssetWithAdditiveBuildPlan(
  releaseProfile: 'current' | 'profile-v3' = 'current',
) {
  const assetId = `asset_${ids.releaseAsset}`;
  const assetSha256 = 'd'.repeat(64);
  const assetBlobId = `sha256:${assetSha256}`;
  const baseVersion = '1.0.0';
  const inheritedSource = {
    kind: 'inherited_release' as const,
    environment: 'preview' as const,
    releaseId: ids.plannedRelease,
    assetId,
    blobId: assetBlobId,
    sha256: assetSha256,
    mimeType: 'image/webp' as const,
    normalizerVersion: 'static-lossless-webp-v3' as const,
    width: 64,
    height: 64,
    byteLength: 4_096,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };
  const inherited = await refreezeSubmission({
    baseRelease: { releaseId: ids.plannedRelease, version: baseVersion },
    draft: {
      ...snapshot.draft,
      data: {
        ...snapshot.draft.data,
        version: '1.0.1',
        assets: {
          ...snapshot.draft.data.assets,
          [assetId]: {
            label: 'Snow image',
            path: 'assets/snow.webp',
            blobId: assetBlobId,
            source: {
              kind: 'inherited_release' as const,
              releaseId: ids.plannedRelease,
              assetId,
              blobId: assetBlobId,
            },
          },
        },
      },
    },
    assetSources: { [assetId]: inheritedSource },
  });

  const inheritedApproval = approvalCatalogReference(
    trustedCatalogSnapshotCodec.decode(inherited.snapshot.trustedCatalog).data,
  );
  const approvedReleaseBuildPlan = approvalPublicationPlan.createPlan({
    plannedReleaseId: ids.plannedRelease,
    sourceLineage: {
      releasePublicationId: ids.publication,
      approvalDecisionId: ids.decision,
      submissionId: ids.submission,
      packageRecordId: ids.packageRecord,
      workItemId: ids.workItem,
      snapshotId: ids.snapshot,
      snapshotHash: inherited.snapshotHash,
      validationRunId: ids.run,
      rulesetVersion,
      reportHash: inherited.reportHash,
      contentHash: inherited.content.contentHash,
      packageId,
      version: baseVersion,
      baseReleaseId: null,
    },
    approvalCatalogReference: inheritedApproval.reference,
    approvalCatalogHash: inheritedApproval.approvalCatalogHash,
    frozenAt: '2026-07-18T00:00:00.000Z',
  });
  // The release's plan embeds its catalog, as plans before v5 froze it.
  const { approvalCatalogReference: _reference, ...approvedReleasePlanData } = approvedReleaseBuildPlan;
  const releaseBuildPlan = {
    ...approvedReleasePlanData,
    approvalCatalog: trustedCatalogSnapshotCodec.decode(inherited.snapshot.trustedCatalog),
    approvalCatalogHash: inherited.snapshot.catalogHash,
    buildProfile: releaseProfile === 'current' ? PUBLICATION_BUILD_PROFILE_V4 : PUBLICATION_BUILD_PROFILE_V3,
  };
  const encodedReleaseBuildPlan = encodePublicationBuildPlan(releaseBuildPlan);
  const embeddedCatalog = encodedReleaseBuildPlan.envelope.data.approvalCatalog;
  if (embeddedCatalog === undefined) throw new Error('Expected an embedded approval catalog');
  const additiveApprovalCatalog = {
    ...embeddedCatalog,
    additiveRoot: 'preserved-on-wire',
    data: {
      ...embeddedCatalog.data,
      additiveData: { capability: 'future-catalog-reader' },
    },
  };
  const additiveBuildPlanEnvelope = {
    ...encodedReleaseBuildPlan.envelope,
    additiveRoot: 'preserved-on-wire',
    data: {
      ...encodedReleaseBuildPlan.envelope.data,
      approvalCatalog: additiveApprovalCatalog,
      approvalCatalogHash: hashPersistedReviewEnvelope(additiveApprovalCatalog),
      additiveData: { capability: 'future-plan-reader' },
    },
  };
  const assetPathname = releaseProfile === 'current'
    ? ['packages', ids.packageRecord, 'assets', `${assetSha256}.webp`].join('/')
    : ['packages', ids.packageRecord, 'releases', baseVersion, 'assets', `${assetSha256}.webp`].join('/');
  const assetUrl = `${previewPublicOrigin}/${assetPathname}`;

  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      update workshop_package_version_workflows
      set base_release_id = $1
      where work_item_id = $2
    `, [ids.plannedRelease, ids.workItem]);
    await database.query(`
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ($1, $2)
    `, [ids.releaseAsset, ids.packageRecord]);
    await database.query(`
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, version, planned_release_id, status,
        input_envelope, input_hash
      ) values ($1, $2, $3, $4, $5, $6, 'pending', $7::jsonb, $8)
    `, [
      ids.publication,
      ids.decision,
      ids.submission,
      ids.packageRecord,
      baseVersion,
      ids.plannedRelease,
      JSON.stringify(additiveBuildPlanEnvelope),
      hashPersistedReviewEnvelope(additiveBuildPlanEnvelope),
    ]);
    await database.query(`
      insert into workshop_release_publication_objects (
        object_id, release_publication_id, ordinal, build_plan_hash,
        object_inventory_hash, package_record_id, version, kind, asset_id,
        environment, store, store_identity, public_origin, pathname, blob_id,
        sha256, byte_length, normalizer_version, mime_type, width, height,
        blur_data_url, status, url, download_url, etag, content_type,
        updated_by_attempt_id,
        created_at, written_at, verified_at, updated_at
      ) values (
        $1, $2, 0, $3, $4, $5, $6, 'asset', $7,
        'preview', 'public', $8, $9, $10, $11, $12, 4096,
        'static-lossless-webp-v3', 'image/webp', 64, 64,
        'data:image/webp;base64,AAAA', 'verified', $13, $14, 'snow-etag',
        'image/webp', $15,
        '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z',
        '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z'
      )
    `, [
      ids.releaseAssetObject,
      ids.publication,
      hashPersistedReviewEnvelope(additiveBuildPlanEnvelope),
      '1'.repeat(64),
      ids.packageRecord,
      baseVersion,
      ids.releaseAsset,
      previewPublicStoreIdentity,
      previewPublicOrigin,
      assetPathname,
      assetBlobId,
      assetSha256,
      assetUrl,
      `${assetUrl}?download=1`,
      ids.initialAttempt,
    ]);
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at
      ) values (
        $1, $2, $3, $4, $5, $6, 'Snow', 'Inherited release fixture.',
        $7::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $8, 1, 'Ed25519', 'preview-review-key', 'preview', $9,
        '2026-07-18T00:00:00Z'
      )
    `, [
      ids.plannedRelease,
      ids.publication,
      ids.releaseBuild,
      ids.packageRecord,
      inherited.content.contentHash,
      baseVersion,
      inherited.content.envelope.data.tags,
      '1'.repeat(64),
      ids.releaseArtifact,
    ]);
    await database.query(`
      insert into workshop_package_release_assets (
        release_id, package_record_id, asset_id, object_id, label, virtual_path
      ) values ($1, $2, $3, $4, 'Snow image', 'assets/snow.webp')
    `, [
      ids.plannedRelease,
      ids.packageRecord,
      ids.releaseAsset,
      ids.releaseAssetObject,
    ]);
    await database.query(`
      update workshop_release_publications
      set status = 'succeeded', object_plan_count = 1,
        object_plan_hash = $1, object_plan_sealed_at = statement_timestamp()
      where release_publication_id = $2
    `, ['1'.repeat(64), ids.publication]);
  });

  return { assetId, assetUrl, inheritedSource };
}

type StoredBuildPlanEnvelope = Readonly<{
  schemaVersion: number;
  data: Readonly<Record<string, unknown>>;
}>;

/** Rewrites the inherited release's frozen plan and stores its recomputed hash. */
async function rewriteInheritedReleasePlan(
  rewrite: (plan: StoredBuildPlanEnvelope) => StoredBuildPlanEnvelope,
) {
  const { rows: [stored] } = await database.query<{ input_envelope: StoredBuildPlanEnvelope }>(`
    select input_envelope from workshop_release_publications
    where release_publication_id = $1
  `, [ids.publication]);
  if (!stored) throw new TypeError('Expected the inherited release publication');
  const plan = rewrite(stored.input_envelope);
  await replicaQuery(`
    update workshop_release_publications
    set input_envelope = $1::jsonb, input_hash = $2
    where release_publication_id = $3
  `, [JSON.stringify(plan), hashPersistedReviewEnvelope(plan), ids.publication]);
}

async function seedDraftPrivateAsset(options: {
  uploadDraftId?: string;
  snapshotDraftId?: string;
  pathnameOverride?: string;
} = {}) {
  const uploadDraftId = options.uploadDraftId ?? ids.draft;
  const snapshotDraftId = options.snapshotDraftId ?? ids.draft;
  const assetRecordId = ids.privateAsset;
  const assetId = `asset_${assetRecordId}`;
  const privateObjectId = ids.privateAssetObject;
  const assetSha256 = 'e'.repeat(64);
  const assetBlobId = `sha256:${assetSha256}`;
  const privateSource = {
    kind: 'draft_private' as const,
    environment: 'preview' as const,
    privateObjectId,
    blobId: assetBlobId,
    sha256: assetSha256,
    mimeType: 'image/webp' as const,
    normalizerVersion: 'static-lossless-webp-v3' as const,
    width: 64,
    height: 96,
    byteLength: 4_096,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };
  const pathname = options.pathnameOverride ?? (
    `packages/${ids.packageRecord}/drafts/${uploadDraftId}/assets/${privateObjectId}/${assetSha256}.webp`
  );

  await replicaQuery(`
    update workshop_authoring_drafts
    set draft_id = $1
    where work_item_id = $2
  `, [snapshotDraftId, ids.workItem]);
  await refreezeSubmission({
    draftId: snapshotDraftId,
    draft: {
      ...snapshot.draft,
      data: {
        ...snapshot.draft.data,
        assets: {
          ...snapshot.draft.data.assets,
          [assetId]: {
            label: 'Snow portrait',
            path: 'assets/portrait.webp',
            blobId: assetBlobId,
            source: {
              kind: 'draft_private' as const,
              privateObjectId,
              blobId: assetBlobId,
            },
          },
        },
      },
    },
    assetSources: { [assetId]: privateSource },
  });
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id,
        package_record_id, environment, state, pathname, blob_url, blob_id,
        sha256, mime_type, normalizer_version, width, height, byte_length,
        blur_data_url, etag, reference_count, mutable_reference_count, quota_released_at
      ) values (
        $1, $2, $3, $4, 'preview', 'active', $5,
        'https://private.example/portrait.webp', $6, $7, 'image/webp',
        'static-lossless-webp-v3', 64, 96, 4096, 'data:image/webp;base64,AAAA',
        'portrait-etag', 1, 0, null
      )
    `, [
      privateObjectId,
      ids.uploadIntent,
      ids.owner,
      ids.packageRecord,
      pathname,
      assetBlobId,
      assetSha256,
    ]);
    await database.query(`
      insert into workshop_submission_private_image_references (
        submission_id, asset_id, private_object_id, blob_id
      ) values ($1, $2, $3, $4)
    `, [ids.submission, assetRecordId, privateObjectId, assetBlobId]);
  });

  return {
    assetId,
    privateObjectId,
    pathname,
    privateSource,
  };
}

async function setApprovedPublicationState(
  workflowStatus: 'approved' | 'published',
  publicationStatus: 'pending' | 'running' | 'failed' | 'succeeded',
): Promise<void> {
  await withReplicaFixtureWrites(database, async () => {
    if (publicationStatus === 'pending') {
      await database.query(`
        update workshop_publication_attempts
        set status = 'pending', failure_envelope = null, failure_hash = null,
          started_at = null, finished_at = null, updated_at = statement_timestamp()
        where attempt_id = $1
      `, [ids.initialAttempt]);
    } else if (publicationStatus === 'failed') {
      await database.query(`
        update workshop_publication_attempts
        set status = 'failed', started_at = null,
          failure_envelope = $1::jsonb, failure_hash = $2,
          finished_at = statement_timestamp(), updated_at = statement_timestamp()
        where attempt_id = $3
      `, [
        JSON.stringify({
          schemaVersion: 1,
          data: {
            code: 'TEST_FAILURE',
            classification: 'infrastructure',
            retryable: true,
            safeMessage: 'Publication test failure',
          },
        }),
        'f'.repeat(64),
        ids.initialAttempt,
      ]);
    } else {
      await database.query(`
        update workshop_publication_attempts
        set status = $1::workshop_publication_attempt_status,
          failure_envelope = null, failure_hash = null,
          started_at = statement_timestamp(),
          finished_at = case when $1 = 'succeeded' then statement_timestamp() else null end,
          updated_at = statement_timestamp()
        where attempt_id = $2
      `, [publicationStatus, ids.initialAttempt]);
    }
    await database.query(`
      update workshop_package_version_workflows
      set status = $1::workshop_work_item_status,
        completed_at = case
          when $1::workshop_work_item_status = 'published' then statement_timestamp()
          else null
        end
      where work_item_id = $2
    `, [workflowStatus, ids.workItem]);
    await database.query(`
      update workshop_release_publications
      set status = $1::workshop_release_publication_status,
        active_attempt_id = case when $1 = 'running' then $3::uuid else null end,
        object_plan_count = case when $1 = 'succeeded' then 1 else null end,
        object_plan_hash = case when $1 = 'succeeded' then $4 else null end,
        object_plan_sealed_at = case when $1 = 'succeeded'
          then statement_timestamp() else null end,
        updated_at = statement_timestamp()
      where release_publication_id = $2
    `, [publicationStatus, ids.publication, ids.initialAttempt, 'e'.repeat(64)]);
  });
}

async function readDecisionSideEffects() {
  const state = await database.query<{
    status: string;
    decision_count: number;
    audit_count: number;
    publication_count: number;
    attempt_count: number;
    unpublished_content_bytes: number;
    allocation_count: number;
  }>(`
    select workflow.status,
      (select count(*)::int from workshop_review_decisions) decision_count,
      (select count(*)::int from workshop_package_audit_events) audit_count,
      (select count(*)::int from workshop_release_publications) publication_count,
      (select count(*)::int from workshop_publication_attempts) attempt_count,
      usage.unpublished_content_bytes::int,
      (select count(*)::int from workshop_unpublished_quota_allocations)
        allocation_count
    from workshop_package_version_workflows workflow
    inner join workshop_profile_usage usage on usage.profile_id = $1
    where workflow.work_item_id = $2
  `, [ids.owner, ids.workItem]);
  return state.rows;
}

async function readDecisionQuotaState() {
  const result = await database.query(`
    select (select jsonb_agg(to_jsonb(usage) order by profile_id)
      from workshop_profile_usage usage) usage,
      (select jsonb_agg(to_jsonb(allocation) order by package_record_id)
      from workshop_unpublished_quota_allocations allocation) allocations
  `);
  return result.rows;
}

const undecidedState = [{
  status: 'awaiting_review',
  decision_count: 0,
  audit_count: 0,
  publication_count: 0,
  attempt_count: 0,
  unpublished_content_bytes: encodedContent.payloadBytes,
  allocation_count: 1,
}];

const approvalIds = [
  ids.decision, ids.decisionAudit, ids.publication, ids.plannedRelease, ids.initialAttempt,
];
const approvalCommand = {
  submissionId: ids.submission,
  mutationToken: projectReviewMutationToken({ submissionId: ids.submission, snapshotHash }),
  action: 'approve',
  note: null,
} as const;

describe('Drizzle Workshop review persistence', () => {
  it('rejects a snapshot hash that no longer matches the locked target', async () => {
    const persistence = createTestReviewPersistence();
    await expect(inTransaction((transaction) => persistence.lockDecisionTarget(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      expectedSnapshotHash: 'b'.repeat(64),
    }))).resolves.toMatchObject({ ok: false, code: 'SUBMISSION_SNAPSHOT_CONFLICT' });
    await expect(readDecisionSideEffects()).resolves.toEqual(undecidedState);
  });

  it('reads large submission envelopes once when deciding, under the decision lock', async () => {
    const operation = createTestReviewDecisionOperation(approvalIds);
    const queries: QueryLogEntry[] = [];
    await expect(inLoggedTransaction(database, queries, (transaction) => (
      operation.decide(reviewer, transaction, approvalCommand)
    ))).resolves.toMatchObject({ changed: true, decision: { outcome: 'approved' } });

    const fullReads = queries.filter(({ query }) =>
      query.includes('"workshop_validation_runs"."submission_candidate_envelope"'));
    expect(fullReads).toHaveLength(1);
    expect(fullReads[0]?.query).toMatch(/for update/iu);
  });

  it('locks the reviewer and the MOD owner in one profile ID order before the package', async () => {
    const queries: QueryLogEntry[] = [];
    await expect(inLoggedTransaction(database, queries, (transaction) => (
      createDrizzleWorkshopReviewDecisionPersistence().lockDecisionTarget(transaction, {
        actor: reviewer,
        submissionId: ids.submission,
        expectedSnapshotHash: snapshotHash,
      })
    ))).resolves.toMatchObject({ ok: true, value: { modOwnerProfileStatus: 'active' } });

    const locks = queries.filter(({ query }) => / for (?:no key )?update/iu.test(query));
    expect(locks[0]?.query).toMatch(
      /from "workshop_publisher_profiles".* order by "workshop_publisher_profiles"."profile_id" asc for no key update/iu,
    );
    expect(locks[0]?.params).toEqual(expect.arrayContaining([ids.reviewer, ids.owner]));
    expect(locks.slice(1).map(({ query }) => /from "(\w+)"/iu.exec(query)?.[1])).toEqual([
      'workshop_packages', 'workshop_package_version_workflows', 'workshop_submissions',
    ]);
  });

  it('refuses a decision when the locked reviewer row is no valid actor', async () => {
    // The columns admit no such value today; a newer migration can add a status this build does not know.
    const parse = vi.spyOn(workshopActorSchema, 'parse').mockImplementationOnce(() => (
      workshopActorSchema.shape.status.parse('unknown') as never
    ));
    try {
      await expect(inTransaction((transaction) => (
        createDrizzleWorkshopReviewDecisionPersistence().lockDecisionTarget(transaction, {
          actor: reviewer,
          submissionId: ids.submission,
          expectedSnapshotHash: snapshotHash,
        })
      ))).resolves.toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    } finally {
      parse.mockRestore();
    }
  });

  it.each(['submission', 'snapshot'] as const)(
    'rejects a tampered %s envelope before any decision side effects',
    async (kind) => {
      await replicaQuery(tamperDisplayName[kind]);
      const operation = createTestReviewDecisionOperation();
      await expect(inTransaction((transaction) => (
        operation.decide(reviewer, transaction, approvalCommand)
      ))).rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
      await expect(readDecisionSideEffects()).resolves.toEqual(undecidedState);
    },
  );

  it('propagates a decision readback IO failure and rolls back the decision writes', async () => {
    const cause = Object.assign(new Error('Database connection interrupted'), { code: '08006' });
    const quotaBefore = await readDecisionQuotaState();
    const operation = createTestReviewDecisionOperation(approvalIds);
    const readback = vi.spyOn(readPersistence, 'readPersistedReviewDecision')
      .mockReturnValueOnce(Effect.fail(cause));
    try {
      await expect(inTransaction((transaction) => (
        operation.decide(reviewer, transaction, approvalCommand)
      ))).rejects.toBe(cause);
      await expect(readDecisionSideEffects()).resolves.toEqual(undecidedState);
      await expect(readDecisionQuotaState()).resolves.toEqual(quotaBefore);
    } finally {
      readback.mockRestore();
    }
  });

  it('rolls back all decision writes when readback projection fails', async () => {
    const cause = new TypeError('Stored review decision could not be projected');
    const quotaBefore = await readDecisionQuotaState();
    const operation = createTestReviewDecisionOperation(approvalIds);
    const projection = vi.spyOn(reviewDecisionReadModelSchemaV1, 'parse')
      .mockImplementationOnce(() => { throw cause; });
    try {
      await expect(inTransaction((transaction) => (
        operation.decide(reviewer, transaction, approvalCommand)
      ))).rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED', cause });
      await expect(readDecisionSideEffects()).resolves.toEqual(undecidedState);
      await expect(readDecisionQuotaState()).resolves.toEqual(quotaBefore);
    } finally {
      projection.mockRestore();
    }
  });

  it('blocks a banned MOD owner approval without side effects but still permits rejection', async () => {
    await banProfile(ids.owner);
    const operation = createTestReviewDecisionOperation([ids.decision, ids.decisionAudit]);
    const mutationToken = await currentMutationToken();

    await expect(inTransaction((transaction) => operation.decide(
      reviewer,
      transaction,
      {
        submissionId: ids.submission,
        mutationToken,
        action: 'approve',
        note: null,
      },
    ))).rejects.toMatchObject({ code: 'REVIEW_OWNER_INELIGIBLE' });
    await expect(readDecisionSideEffects()).resolves.toEqual(undecidedState);

    await expect(inTransaction((transaction) => operation.decide(
      reviewer,
      transaction,
      {
        submissionId: ids.submission,
        mutationToken,
        action: 'reject',
        reason: 'The owner is not currently eligible to publish.',
        feedback: [],
      },
    ))).resolves.toMatchObject({ changed: true, decision: { outcome: 'rejected' } });
  });

  it('reads the publication plan selection only for an approval that freezes a plan', async () => {
    const unavailable = new Error('Publication signing configuration is unavailable');
    const readPublicationPlanSelection = vi.fn((): PublicationPlanSelection => {
      throw unavailable;
    });
    const step = createDrizzleWorkshopReviewDecisionStep({
      catalog: createStaticWorkshopValidationCatalogPort(trustedCatalogSnapshotCodec.decode(snapshot.trustedCatalog).data),
      entryContent: () => {
        throw new Error('These decisions never point into a Regex/script body');
      },
      readPublicationPlanSelection,
      analysis: async () => 'accepted',
    });

    await expect(inTransaction((transaction) => step.decide(reviewer, transaction, approvalCommand, null)))
      .rejects.toBe(unavailable);
    await expect(readDecisionSideEffects()).resolves.toEqual(undecidedState);

    const rejection = {
      submissionId: ids.submission,
      mutationToken: approvalCommand.mutationToken,
      action: 'reject' as const,
      reason: 'The package needs another revision.',
      feedback: [],
    };
    await expect(inTransaction((transaction) => step.decide(reviewer, transaction, rejection, null)))
      .resolves.toMatchObject({ changed: true, decision: { outcome: 'rejected' } });
    await expect(inTransaction((transaction) => step.decide(reviewer, transaction, rejection, null)))
      .resolves.toMatchObject({ changed: false, decision: { outcome: 'rejected' } });
    expect(readPublicationPlanSelection).toHaveBeenCalledOnce();
  });

  it('rechecks a reviewer banned after identity resolved it, under the decision lock', async () => {
    await banProfile(ids.reviewer);

    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopReviewDecisionPersistence().lockDecisionTarget(transaction, {
        actor: reviewer,
        submissionId: ids.submission,
        expectedSnapshotHash: snapshotHash,
      })
    ))).resolves.toMatchObject({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
  });

  it.each([
    ['whose role was revoked', { ...reviewer, profileId: ids.owner, publisherId: ownerPublisherId }, 'SUBMISSION_NOT_FOUND'],
    ['whose publisher ID is not the locked profile\'s', { ...reviewer, publisherId: ownerPublisherId }, 'REVIEW_DATA_INTEGRITY_FAILED'],
  ] as const)('refuses an actor %s', async (_case, actor, code) => {
    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopReviewDecisionPersistence().lockDecisionTarget(transaction, {
        actor,
        submissionId: ids.submission,
        expectedSnapshotHash: snapshotHash,
      })
    ))).resolves.toMatchObject({ ok: false, code });
  });

  it('replays an approved decision after its MOD owner becomes banned', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    await banProfile(ids.owner);
    const operation = createTestReviewDecisionOperation();
    const mutationToken = await currentMutationToken();

    await expect(inTransaction((transaction) => operation.decide(
      reviewer,
      transaction,
      {
        submissionId: ids.submission,
        mutationToken,
        action: 'approve',
        note: 'Reviewed.',
      },
    ))).resolves.toMatchObject({ changed: false, decision: { outcome: 'approved' } });
  });

  it('keeps queue reads bounded while full content poison fails only detail', async () => {
    const persistence = createTestReviewPersistence();
    const queries: QueryLogEntry[] = [];
    const queue = await inLoggedTransaction(
      database,
      queries,
      (transaction) => persistence.listQueue(transaction, queueReadQuery),
    );
    expect(queue).toMatchObject({
      ok: true,
      value: { items: [{ submission: { submissionId: ids.submission } }] },
    });
    const queueQuery = queries.find(({ query }) =>
      query.includes('"workshop_submissions"."review_queue_summary_envelope"'));
    expect(queueQuery?.query).not.toContain(
      '"workshop_submissions"."content_envelope"',
    );
    expect(queueQuery?.query).not.toContain(
      '"workshop_submissions"."payload_bytes"',
    );
    const storedSummary = await database.query<{ summary_bytes: number }>(`
      select octet_length(review_queue_summary_envelope::text)::int summary_bytes
      from workshop_submissions
      where submission_id = $1
    `, [ids.submission]);
    expect(storedSummary.rows[0]?.summary_bytes).toBeLessThanOrEqual(1_024);

    const detail = await inTransaction((transaction) => persistence.readSubmission(
      transaction,
      ids.submission,
    ));
    expect(detail).toMatchObject({
      ok: true,
      value: { content: { package: { id: packageId } } },
    });

    await replicaQuery(`
      update workshop_validation_runs
      set submission_candidate_envelope = jsonb_build_object(
          'schemaVersion', 1,
          'data', jsonb_build_object('poison', repeat('x', 2 * 1024 * 1024))
        ),
        submission_content_hash = $1,
        submission_payload_bytes = 2 * 1024 * 1024
      where validation_run_id = $2
    `, ['f'.repeat(64), ids.run]);
    await replicaQuery(`
      update workshop_submissions
      set content_hash = $1
      where submission_id = $2
    `, ['f'.repeat(64), ids.submission]);
    const poisonedQueue = await listQueue();
    const poisonedDetail = await inTransaction((transaction) => persistence.readSubmission(
      transaction,
      ids.submission,
    ));
    expect(poisonedQueue).toMatchObject({
      ok: true,
      value: {
        items: [{
          submission: {
            submissionId: ids.submission,
            displayName: content.package.displayName,
            contentHash: 'f'.repeat(64),
          },
        }],
      },
    });
    expect(poisonedDetail).toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it('binds immutable queue summaries to their submission identity in PostgreSQL', async () => {
    await withReplicaFixtureWrites(database, async () => {
      await expect(database.query(`
        update workshop_submissions
        set review_queue_summary_envelope = jsonb_set(
          review_queue_summary_envelope,
          '{data,packageId}',
          to_jsonb(package_id || '_other')
        )
        where submission_id = $1
      `, [ids.submission])).rejects.toThrow(
        'workshop_submissions_review_queue_summary',
      );
    });

    await expect(database.query(`
      update workshop_submissions
      set review_queue_summary_envelope = review_queue_summary_envelope
      where submission_id = $1
    `, [ids.submission])).rejects.toThrow('Workshop submissions are immutable');
  });

  it('names the owner of a submission by its profile in the read and under the decision lock', async () => {
    const persistence = createTestReviewPersistence();
    const owner = { publisherId: ownerPublisherId, displayName: 'Owner', username: 'owner' };
    const read = await inTransaction((transaction) => persistence.readSubmission(transaction, ids.submission));
    expect(read).toMatchObject({ ok: true, value: { owner } });
    const locked = await inTransaction((transaction) => persistence.lockDecisionTarget(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      expectedSnapshotHash: snapshotHash,
    }));
    expect(locked).toMatchObject({ ok: true, value: { owner } });
  });

  it('names the publisher, the kind of submission and its checks in each queue row', async () => {
    await expect(listQueue()).resolves.toMatchObject({
      ok: true,
      value: {
        lanes: { waiting: 1, overdue: expect.any(Number), stale: 0, scripts: 0 },
        items: [{
          submission: { submissionId: ids.submission },
          publisher: { publisherId: ownerPublisherId, displayName: 'Owner', username: 'owner' },
          baseVersion: null,
          checks: { warningCount: 0, infoCount: 0, staleReasons: [] },
          contents: { imageCount: 0, scriptCount: 0, regexCount: 0 },
        }],
      },
    });
  });

  it('filters the queue by triage lane and counts every lane', async () => {
    await replicaQuery(`
      update workshop_submissions set submitted_at = now() - interval '49 hours'
      where submission_id = $1
    `, [ids.submission]);
    const list = (
      lane: 'all' | 'overdue' | 'stale' | 'scripts',
      checks: Readonly<{ currentRulesetVersion: string; currentCatalogHash: string }> = currentQueueChecks,
    ) => listQueue({ ...checks, lane });

    await expect(list('overdue')).resolves.toMatchObject({
      ok: true,
      value: { lanes: { waiting: 1, overdue: 1, stale: 0, scripts: 0 }, items: [{}] },
    });
    await expect(list('scripts')).resolves.toMatchObject({ ok: true, value: { items: [] } });
    await expect(list('stale')).resolves.toMatchObject({ ok: true, value: { items: [] } });

    const changed = { currentRulesetVersion: 'workshop-v999', currentCatalogHash: 'e'.repeat(64) };
    await expect(list('stale', changed)).resolves.toMatchObject({
      ok: true,
      value: {
        lanes: { stale: 1 },
        items: [{ checks: { staleReasons: ['ruleset_changed', 'catalog_changed'] } }],
      },
    });
  });

  it('counts in-place script and Regex replacements and lists script replacements in the scripts lane', async () => {
    for (const [type, id] of [
      ['script', '01890d57-02d8-7cc1-98a1-123456789ab4'],
      ['regex', '01890d57-02d8-7cc1-98a1-123456789ab5'],
    ] as const) {
      const blobId = `sha256:${type === 'script' ? 'a'.repeat(64) : 'b'.repeat(64)}`;
      const replacement = {
        type, operation: 'replace',
        target: { packageId: 'daoyuan.core', entryId: `daoyuan.${type}.snow` },
        source: { kind: 'draft_private', privateObjectId: id, blobId, byteLength: 120 },
      };
      await replicaQuery(`
        update workshop_validation_runs
        set submission_candidate_envelope = jsonb_set(submission_candidate_envelope, array['data','entries',$2], $3::jsonb)
        where validation_run_id = $1
      `, [ids.run, `entry_${id}`, JSON.stringify(replacement)]);
      await replicaQuery(`
        insert into workshop_submission_entry_content_references
          (submission_id, entry_id, package_record_id, private_object_id, blob_id, resource_kind)
        values ($1, $2, $3, $2, $4, $5)
      `, [ids.submission, id, ids.packageRecord, blobId, `${type}_entry`]);
    }

    await expect(listQueue({ ...currentQueueChecks, lane: 'scripts' })).resolves.toMatchObject({
      ok: true,
      value: {
        lanes: { waiting: 1, scripts: 1 },
        items: [{
          submission: { submissionId: ids.submission },
          contents: { imageCount: 0, scriptCount: 1, regexCount: 1 },
        }],
      },
    });
  });

  it('uses the exact PostgreSQL timestamp in queue keyset cursors', async () => {
    await replicaQuery(`
      update workshop_submissions
      set submitted_at = '2026-07-19T00:00:00.001200Z'
      where submission_id = $1
    `, [ids.submission]);

    await expect(listQueue()).resolves.toMatchObject({
      ok: true,
      value: { items: [{ submission: { submittedAt: '2026-07-19T00:00:00.001200Z' } }] },
    });

    // Oldest first: a cursor just before the row's microsecond timestamp still includes it.
    await expect(listQueue({
      cursor: { submittedAt: '2026-07-19T00:00:00.000900Z', submissionId: ids.submission },
    })).resolves.toMatchObject({
      ok: true,
      value: { items: [{ submission: { submissionId: ids.submission } }] },
    });
    await expect(listQueue({
      cursor: { submittedAt: '2026-07-19T00:00:00.001200Z', submissionId: ids.submission },
    })).resolves.toMatchObject({ ok: true, value: { items: [] } });

    await expect(listQueue({ packageType: 'dlc' })).resolves.toEqual({ ok: false, code: 'REVIEW_FORBIDDEN' });
  });

  it('stores the CardManifests an approval names once, beside those an earlier approval stored', async () => {
    const stored = approvalCatalogReference(trustedCatalogSnapshotCodec.decode(snapshot.trustedCatalog).data);
    await inTransaction((transaction) => runPromise(storeApprovalCardManifests(transaction, stored.cardManifests)));

    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    const { rows } = await database.query<{ manifest_hash: string }>(
      'select manifest_hash from workshop_approval_card_manifests order by manifest_hash',
    );
    expect(rows.map(({ manifest_hash }) => manifest_hash))
      .toEqual(stored.cardManifests.map(({ manifestHash }) => manifestHash).sort());
  });

  it.each([
    ['without a CardManifest its plan names', () => []],
    ['with a CardManifest changed under its hash', (stored: ReturnType<typeof approvalCatalogReference>['cardManifests']) => (
      stored.map((row) => ({ ...row, manifestEnvelope: { schemaVersion: 1, data: {} } }))
    )],
  ])('refuses an approval %s and stores nothing', async (_case, cardManifests) => {
    await expect(persistApproval(cardManifests)).resolves.toMatchObject({
      ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED',
    });
    const { rows } = await database.query<{ publications: number; manifests: number }>(`
      select (select count(*)::int from workshop_release_publications) publications,
        (select count(*)::int from workshop_approval_card_manifests) manifests
    `);
    expect(rows).toEqual([{ publications: 0, manifests: 0 }]);
  });

  it.each(Object.entries({
    submissionId: otherLineageId, packageRecordId: otherLineageId, workItemId: otherLineageId, snapshotId: otherLineageId,
    validationRunId: otherLineageId, snapshotHash: driftHash, reportHash: driftHash, contentHash: driftHash,
    rulesetVersion: 'workshop-other', packageId: `mod:pub_v1_${'f'.repeat(32)}.other`, version: '9.9.9',
  } satisfies ReviewSubmissionLineageV1))('refuses a plan whose %s is not the submission it approves', async (field, value) => {
    await expect(persistApproval(undefined, { [field]: value })).resolves.toMatchObject({
      ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED',
    });
  });

  it('atomically persists approval, pending publication, audit, and workflow state', async () => {
    const decision = await persistApproval();
    expect(decision).toMatchObject({
      ok: true,
      value: {
        outcome: 'approved',
        releasePublication: { status: 'pending' },
      },
    });
    const state = await database.query<{
      status: string;
      publication_count: number;
      initial_attempt_count: number;
      audit_count: number;
      unpublished_content_bytes: number;
      allocation_count: number;
    }>(`
      select workflow.status,
        (select count(*)::int from workshop_release_publications) publication_count,
        (select count(*)::int from workshop_publication_attempts
          where reason = 'initial' and status = 'pending') initial_attempt_count,
        (select count(*)::int from workshop_package_audit_events
          where event_type = 'submission_review_approved') audit_count,
        usage.unpublished_content_bytes::int,
        (select count(*)::int from workshop_unpublished_quota_allocations
          where package_record_id = '${ids.packageRecord}') allocation_count
      from workshop_package_version_workflows workflow
      inner join workshop_profile_usage usage on usage.profile_id = '${ids.owner}'
      where work_item_id = '${ids.workItem}'
    `);
    expect(state.rows).toEqual([{
      status: 'approved',
      publication_count: 1,
      initial_attempt_count: 1,
      audit_count: 1,
      unpublished_content_bytes: encodedContent.payloadBytes,
      allocation_count: 1,
    }]);
    const publication = await database.query<{
      planned_release_id: string;
      schema_version: number;
      compiler_profile: string;
      configuration: string;
      approval_catalog_schema_version: number;
      approval_card_manifest_hash: string;
      base_release_id: string | null;
      attempt_id: string;
      attempt_status: string;
    }>(`
      select publication.planned_release_id,
        (publication.input_envelope ->> 'schemaVersion')::int schema_version,
        publication.input_envelope #>> '{data,buildProfile,contentCompiler,profile}' compiler_profile,
        publication.input_envelope #>> '{data,configuration}' configuration,
        (publication.input_envelope #>> '{data,approvalCatalogReference,catalogSchemaVersion}')::int
          approval_catalog_schema_version,
        (select manifest.manifest_envelope #>> '{data,cardManifestHash}'
          from workshop_approval_card_manifests manifest
          where manifest.manifest_hash
            = publication.input_envelope #>> '{data,approvalCatalogReference,cardManifestHashes,0}')
          approval_card_manifest_hash,
        publication.input_envelope #>> '{data,sourceLineage,baseReleaseId}' base_release_id,
        attempt.attempt_id,
        attempt.status attempt_status
      from workshop_release_publications publication
      inner join workshop_publication_attempts attempt
        on attempt.release_publication_id = publication.release_publication_id
      where publication.release_publication_id = $1
    `, [ids.publication]);
    expect(publication.rows).toEqual([{
      planned_release_id: ids.plannedRelease,
      schema_version: 5,
      compiler_profile: 'workshop-dymod-content-v4',
      configuration: 'configured',
      approval_catalog_schema_version: 2,
      approval_card_manifest_hash: snapshot.trustedCatalog.data.cardManifests[0]
        ?.cardManifestHash,
      base_release_id: null,
      attempt_id: ids.initialAttempt,
      attempt_status: 'pending',
    }]);
  });

  it('names the work, its publisher and the approving reviewer of a publication', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    const { items } = await inTransaction((transaction) => (
      listWorkshopPublicationOperations(reviewer, transaction, { packageType: 'all', cursor: null, limit: 20 })
    ));
    expect(items.map(({ operation }) => operation.releasePublicationId)).toEqual([ids.publication]);
    expect(items[0]?.approval).toEqual({
      submissionId: ids.submission,
      displayName: content.package.displayName,
      publisher: { publisherId: ownerPublisherId, displayName: 'Owner', username: 'owner' },
      decidedAt: expect.any(String),
      reviewer: { publisherId: reviewerPublisherId, displayName: 'Reviewer', username: 'reviewer' },
    });
    const [decision] = await inTransaction((transaction) => transaction
      .select({ decidedAt: workshopReviewDecisions.decidedAt })
      .from(workshopReviewDecisions)
      .where(eq(workshopReviewDecisions.decisionId, ids.decision)));
    expect(items[0]?.approval.decidedAt).toBe(decision?.decidedAt.toISOString());
    await expect(inTransaction((transaction) => (
      readPersistence.readReviewPublicationApprovals(transaction, [ids.plannedRelease])
    ))).resolves.toEqual([]);
  });

  it('lists recent decisions newest first with their work and reviewer', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    const persistence = createTestReviewPersistence();
    const decisionsQuery = { packageType: 'all', cursor: null, limit: 30 } as const;
    await expect(inTransaction((transaction) => persistence.listDecisions(transaction, {
      ...decisionsQuery,
      allowedPackageTypes: ['mod'],
    }))).resolves.toEqual({
      ok: true,
      value: {
        items: [{
          decisionId: ids.decision,
          submissionId: ids.submission,
          packageId,
          packageType: 'mod',
          version: content.package.version,
          displayName: content.package.displayName,
          publisher: { publisherId: ownerPublisherId, displayName: 'Owner', username: 'owner' },
          outcome: 'approved',
          decidedAt: expect.any(String),
          reviewer: { publisherId: reviewerPublisherId, displayName: 'Reviewer', username: 'reviewer' },
        }],
        unavailable: [],
        nextCursor: null,
      },
    });
    await expect(inTransaction((transaction) => persistence.listDecisions(transaction, {
      ...decisionsQuery,
      packageType: 'dlc',
      allowedPackageTypes: ['mod'],
    }))).resolves.toEqual({ ok: false, code: 'REVIEW_FORBIDDEN' });

    // Decisions older than the Decided window leave the tab.
    await replicaQuery(`
      update workshop_review_decisions set decided_at = now() - interval '31 days'
      where decision_id = $1
    `, [ids.decision]);
    await expect(inTransaction((transaction) => persistence.listDecisions(transaction, {
      ...decisionsQuery,
      allowedPackageTypes: ['mod'],
    }))).resolves.toMatchObject({ ok: true, value: { items: [] } });
  });

  it('reads every valid approved publication state and rejects mismatched pairs', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    const persistence = createTestReviewPersistence();
    const validStates = [
      ['approved', 'pending'],
      ['approved', 'running'],
      ['approved', 'failed'],
      ['published', 'succeeded'],
    ] as const;

    for (const [workflowStatus, publicationStatus] of validStates) {
      await setApprovedPublicationState(workflowStatus, publicationStatus);
      await expect(inTransaction((transaction) => persistence.readSubmission(
        transaction,
        ids.submission,
      ))).resolves.toMatchObject({
        ok: true,
        value: {
          workflowStatus,
          decision: { outcome: 'approved', releasePublication: { status: publicationStatus } },
        },
      });
    }

    await setApprovedPublicationState('published', 'failed');
    await expect(inTransaction((transaction) => persistence.readSubmission(
      transaction,
      ids.submission,
    ))).resolves.toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it("reads an approved decision's publication without its frozen build plan", async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    await replicaQuery(`
      update workshop_release_publications
      set input_envelope = '{"schemaVersion":4,"data":{"poison":true}}'::jsonb
      where release_publication_id = $1
    `, [ids.publication]);
    const queries: QueryLogEntry[] = [];

    const read = await inLoggedTransaction(database, queries, (transaction) => (
      createTestReviewPersistence().readSubmission(transaction, ids.submission)
    ));

    expect(read).toMatchObject({
      ok: true,
      value: {
        decision: {
          outcome: 'approved',
          releasePublication: { releasePublicationId: ids.publication, status: 'pending' },
        },
      },
    });
    expect(queries.filter(({ query }) => /"input_envelope"/u.test(query))).toEqual([]);
  });

  it.each([
    ['a package-shared', 'current'],
    ['a release-keyed', 'profile-v3'],
  ] as const)('reads an inherited %s asset with verified additive release build-plan wire fields', async (_layout, releaseProfile) => {
    const fixture = await seedInheritedReleaseAssetWithAdditiveBuildPlan(releaseProfile);

    await expect(readFixtureAsset(fixture.assetId)).resolves.toMatchObject({
      ok: true,
      value: {
        submissionId: ids.submission,
        assetId: fixture.assetId,
        source: {
          kind: 'release_asset',
          environment: fixture.inheritedSource.environment,
          releaseId: fixture.inheritedSource.releaseId,
          assetId: fixture.inheritedSource.assetId,
          blobId: fixture.inheritedSource.blobId,
          sha256: fixture.inheritedSource.sha256,
          mimeType: fixture.inheritedSource.mimeType,
          byteLength: fixture.inheritedSource.byteLength,
          width: fixture.inheritedSource.width,
          height: fixture.inheritedSource.height,
          access: 'public',
          storeIdentity: previewPublicStoreIdentity,
          url: fixture.assetUrl,
          downloadUrl: `${fixture.assetUrl}?download=1`,
          etag: 'snow-etag',
        },
      },
    });
  });

  it('previews an inherited image without reading its release plan\'s approval catalog', async () => {
    const fixture = await seedInheritedReleaseAssetWithAdditiveBuildPlan();
    // The stored plan hash still names the original catalog.
    await replicaQuery(`
      update workshop_release_publications
      set input_envelope = jsonb_set(input_envelope, '{data,approvalCatalog,data}', '{}'::jsonb)
      where release_publication_id = $1
    `, [ids.publication]);

    await expect(readFixtureAsset(fixture.assetId)).resolves.toMatchObject({
      ok: true,
      value: { source: { kind: 'release_asset', url: fixture.assetUrl } },
    });
  });

  it('previews an inherited image without transferring its frozen plan or submission whole', async () => {
    const fixture = await seedInheritedReleaseAssetWithAdditiveBuildPlan();
    const queries: QueryLogEntry[] = [];

    await expect(inLoggedTransaction(database, queries, (transaction) => (
      readSubmissionAsset(transaction, fixture.assetId)
    ))).resolves.toMatchObject({
      ok: true,
      value: { source: { kind: 'release_asset', url: fixture.assetUrl } },
    });
    expectEnvelopeColumnsAreProjected(queries, ['input_envelope', 'submission_candidate_envelope']);
  });

  it.each([
    ['freezes compiler profile v3 while its image is package-shared', 'current', (plan: StoredBuildPlanEnvelope) => ({
      ...plan, data: { ...plan.data, buildProfile: PUBLICATION_BUILD_PROFILE_V3 },
    })],
    ['freezes compiler profile v4 while its image is release-keyed', 'profile-v3', (plan: StoredBuildPlanEnvelope) => ({
      ...plan, data: { ...plan.data, buildProfile: PUBLICATION_BUILD_PROFILE_V4 },
    })],
    ['names another public origin', 'current', (plan: StoredBuildPlanEnvelope) => ({
      ...plan, data: { ...plan.data, publicOrigin: 'https://other-preview.public.blob.example.test' },
    })],
    ['names another submission', 'current', (plan: StoredBuildPlanEnvelope) => ({
      ...plan,
      data: {
        ...plan.data,
        sourceLineage: {
          ...plan.data.sourceLineage as object,
          submissionId: '019b1022-8a8e-7a86-96e8-3d458ac372ff',
        },
      },
    })],
    ['has an unknown envelope version', 'current', (plan: StoredBuildPlanEnvelope) => ({
      ...plan, schemaVersion: 6,
    })],
  ] as const)('rejects an inherited image whose frozen plan %s', async (_case, releaseProfile, rewrite) => {
    const fixture = await seedInheritedReleaseAssetWithAdditiveBuildPlan(releaseProfile);
    await rewriteInheritedReleasePlan(rewrite);

    await expect(readFixtureAsset(fixture.assetId)).resolves.toMatchObject({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it.each([
    { history: 'the upload Draft', snapshotDraftId: ids.draft },
    { history: 'a revised Draft', snapshotDraftId: ids.draftRevision },
  ])('reads a private asset from $history using its original upload pathname', async ({ snapshotDraftId }) => {
    const fixture = await seedDraftPrivateAsset({ uploadDraftId: ids.draft, snapshotDraftId });
    await expect(readFixtureAsset(fixture.assetId)).resolves.toMatchObject({
      ok: true,
      value: {
        submissionId: ids.submission,
        assetId: fixture.assetId,
        source: {
          kind: 'draft_private',
          environment: 'preview',
          privateObjectId: fixture.privateObjectId,
          access: 'private',
          pathname: fixture.pathname,
          etag: 'portrait-etag',
          blobId: fixture.privateSource.blobId,
          sha256: fixture.privateSource.sha256,
          mimeType: fixture.privateSource.mimeType,
          byteLength: fixture.privateSource.byteLength,
          width: fixture.privateSource.width,
          height: fixture.privateSource.height,
        },
      },
    });
  });

  it('resolves an image from its own frozen entry without reading the rest of the submission', async () => {
    const fixture = await seedDraftPrivateAsset();
    await replicaQuery(tamperDisplayName.submission);
    await replicaQuery(tamperDisplayName.snapshot);
    await replicaQuery(`
      update workshop_validation_runs
      set report_envelope = jsonb_set(report_envelope, '{data,rulesetVersion}', '"tampered"'::jsonb)
      where validation_run_id = $1
    `, [ids.run]);
    const persistence = createTestReviewPersistence();

    await expect(inTransaction((transaction) => persistence.readSubmission(
      transaction, ids.submission,
    ))).resolves.toMatchObject({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    await expect(readFixtureAsset(fixture.assetId)).resolves.toMatchObject({
      ok: true,
      value: {
        assetId: fixture.assetId,
        source: { kind: 'draft_private', sha256: fixture.privateSource.sha256 },
      },
    });
  });

  it.each([
    ['names a different blob than its source', (assetId: string) => `jsonb_set(
      submission_candidate_envelope, '{data,assets,${assetId},blobId}', '"sha256:${'f'.repeat(64)}"'::jsonb
    )`],
    ['comes from an unknown envelope version', () => `jsonb_set(
      submission_candidate_envelope, '{schemaVersion}', '5'::jsonb
    )`],
  ])('rejects a frozen image entry that %s', async (_case, tampered) => {
    const fixture = await seedDraftPrivateAsset();
    await replicaQuery(`
      update workshop_validation_runs
      set submission_candidate_envelope = ${tampered(fixture.assetId)}
      where validation_run_id = $1
    `, [ids.run]);

    await expect(readFixtureAsset(fixture.assetId)).resolves.toMatchObject({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it('does not find an image the frozen submission does not name', async () => {
    await seedDraftPrivateAsset();

    await expect(readFixtureAsset(`asset_${ids.releaseAsset}`)).resolves.toEqual({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
  });

  it('fails closed with REVIEW_DATA_INTEGRITY_FAILED when storage pathname is tampered', async () => {
    await database.query('alter table workshop_private_image_objects drop constraint workshop_private_images_kind_pathname');
    const fixture = await seedDraftPrivateAsset({
      pathnameOverride: `packages/019b1022-8a8e-7a86-96e8-3d458ac37999/drafts/${ids.draft}/assets/${ids.privateAssetObject}/${'e'.repeat(64)}.webp`,
    });

    await expect(readFixtureAsset(fixture.assetId)).resolves.toEqual({
      ok: false,
      code: 'REVIEW_DATA_INTEGRITY_FAILED',
    });
  });

  it('atomically persists rejection feedback without a publication', async () => {
    const decision = await persistRejection();
    expect(decision).toMatchObject({
      ok: true,
      value: { outcome: 'rejected', feedback: [{ feedbackId: ids.feedback }] },
    });
    const state = await database.query<{
      status: string;
      completed: boolean;
      feedback_count: number;
      publication_count: number;
      unpublished_content_bytes: number;
      allocation_count: number;
    }>(`
      select workflow.status, workflow.completed_at is not null completed,
        coalesce(jsonb_array_length(
          decision.details_envelope #> '{data,feedback}'
        ), 0)::int feedback_count,
        (select count(*)::int from workshop_release_publications) publication_count,
        usage.unpublished_content_bytes::int,
        (select count(*)::int from workshop_unpublished_quota_allocations
          where package_record_id = '${ids.packageRecord}') allocation_count
      from workshop_package_version_workflows workflow
      inner join workshop_review_decisions decision
        on decision.submission_id = '${ids.submission}'
      inner join workshop_profile_usage usage on usage.profile_id = '${ids.owner}'
      where work_item_id = '${ids.workItem}'
    `);
    expect(state.rows).toEqual([{
      status: 'rejected',
      completed: true,
      feedback_count: 1,
      publication_count: 0,
      unpublished_content_bytes: encodedContent.payloadBytes,
      allocation_count: 1,
    }]);
  });
});

describe('Workshop review decision analysis participant', () => {
  const analysisViewToken = 'opaque_analysis-view_1';
  const commands = [
    { action: 'approve' as const, note: 'Reviewed.' },
    { action: 'reject' as const, reason: 'The package needs another revision.', feedback: [] },
  ];

  it.each(commands)('rolls back a fresh $action whose analysis view the participant rejects', async (command) => {
    const operation = createTestReviewDecisionOperation(approvalIds, async () => 'rejected');
    const mutationToken = await currentMutationToken();

    await expect(inTransaction((transaction) => operation.decide(reviewer, transaction, {
      submissionId: ids.submission,
      mutationToken,
      analysisViewToken,
      ...command,
    }))).rejects.toBeInstanceOf(ReviewDecisionAnalysisRejectedError);
    await expect(readDecisionSideEffects()).resolves.toEqual(undecidedState);
  });

  it.each(commands)('lets the participant read a fresh $action inside its transaction', async (command) => {
    const joined: unknown[] = [];
    const operation = createTestReviewDecisionOperation(approvalIds, async (transaction, subject) => {
      joined.push({
        subject,
        persisted: await transaction.select({
          submissionId: workshopReviewDecisions.submissionId,
          packageRecordId: workshopReviewDecisions.packageRecordId,
        }).from(workshopReviewDecisions).where(eq(workshopReviewDecisions.decisionId, subject.decisionId)),
      });
      return 'accepted';
    });
    const mutationToken = await currentMutationToken();

    await expect(inTransaction((transaction) => operation.decide(reviewer, transaction, {
      submissionId: ids.submission,
      mutationToken,
      ...command,
    }))).resolves.toMatchObject({ changed: true, decision: { decisionId: ids.decision } });
    expect(joined).toEqual([{
      subject: {
        decisionId: ids.decision,
        submissionId: ids.submission,
        packageRecordId: ids.packageRecord,
        snapshotHash,
        containsScript: false,
        viewToken: null,
      },
      persisted: [{ submissionId: ids.submission, packageRecordId: ids.packageRecord }],
    }]);
    await expect(inTransaction((transaction) => operation.decide(reviewer, transaction, {
      submissionId: ids.submission,
      mutationToken,
      ...command,
    }))).resolves.toMatchObject({ changed: false });
    expect(joined).toHaveLength(1);
  });
});

/** Review reads over the fixture, which has no Regex/script body to open. */
function createTestReviewReads() {
  return createDrizzleWorkshopReviewReadOperations({
    catalog: createStaticWorkshopValidationCatalogPort(trustedCatalogSnapshotCodec.decode(snapshot.trustedCatalog).data),
    entryContent: () => ({
      read: async () => {
        throw new Error('These reads never open entry content');
      },
    }),
  });
}

describe('Workshop review submission access gate', () => {
  const reads = createTestReviewReads();
  const admin: WorkshopActor = { ...reviewer, roles: ['admin'] };
  const viewers = [
    ['a moderator', reviewer, true],
    ['an administrator', admin, true],
    ['the owning publisher without a review role', {
      profileId: ids.owner,
      publisherId: ownerPublisherId,
      status: 'active',
      roles: [],
    }, false],
    ['a banned moderator', { ...reviewer, status: 'banned' }, false],
  ] as const satisfies readonly (readonly [string, WorkshopActor, boolean])[];

  async function settle(operation: Promise<unknown>) {
    try {
      return { ok: true, value: await operation };
    } catch (error) {
      return { ok: false, code: (error as { code?: unknown }).code };
    }
  }

  function readAccess(viewer: WorkshopActor, submissionId: string = ids.submission) {
    return settle(inTransaction((transaction) => (
      reads.authorizeSubmissionAccess(viewer, transaction, submissionId)
    )));
  }

  async function readDetailAccess(viewer: WorkshopActor, submissionId: string = ids.submission) {
    const detail = await settle(inTransaction((transaction) => (
      reads.getSubmission(viewer, transaction, submissionId)
    )));
    return detail.ok ? { ok: true } : detail;
  }

  it.each(viewers)('decides %s as the detail read does', async (_name, viewer, visible) => {
    await expect(readAccess(viewer)).resolves.toEqual(visible
      ? { ok: true, value: { submissionId: ids.submission, snapshotHash } }
      : { ok: false, code: 'SUBMISSION_NOT_FOUND' });
    await expect(readDetailAccess(viewer)).resolves.toEqual(visible
      ? { ok: true }
      : { ok: false, code: 'SUBMISSION_NOT_FOUND' });
  });

  it('conceals a deleted package and a missing submission from every viewer', async () => {
    const missingSubmission = '019b1022-8a8e-7a86-96e8-3d458ac372ff';
    for (const [, viewer] of viewers) {
      await expect(readAccess(viewer, missingSubmission))
        .resolves.toEqual({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
      await expect(readDetailAccess(viewer, missingSubmission))
        .resolves.toEqual({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
    }
    await deleteFixturePackage();
    for (const [, viewer] of viewers) {
      await expect(readAccess(viewer)).resolves.toEqual({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
      await expect(readDetailAccess(viewer)).resolves.toEqual({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
    }
  });

  it('decides by the live package type without reading the submission content', async () => {
    const queries: QueryLogEntry[] = [];
    await expect(inLoggedTransaction(database, queries, (transaction) => (
      reads.authorizeSubmissionAccess(reviewer, transaction, ids.submission)
    ))).resolves.toEqual({ submissionId: ids.submission, snapshotHash });
    expect(queries.length).toBeGreaterThan(0);
    for (const { query } of queries) expect(query).not.toMatch(/_envelope"/u);

    await replicaQuery(`
      update workshop_validation_runs
      set submission_candidate_envelope = '{"schemaVersion":1,"data":{"poison":true}}'::jsonb
      where validation_run_id = $1
    `, [ids.run]);
    await expect(readDetailAccess(reviewer))
      .resolves.toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    await expect(readAccess(reviewer)).resolves.toMatchObject({ ok: true });

    // The gate reads the live package type, so a DLC is hidden from a MOD-only reviewer.
    await convertFixturePackageToDlc();
    await expect(readAccess(reviewer)).resolves.toEqual({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
    await expect(readAccess(admin)).resolves.toMatchObject({ ok: true });
  });
});

describe('Workshop review section reads', () => {
  const reads = createTestReviewReads();
  const envelopeColumns = {
    content: '"submission_candidate_envelope"',
    report: '"report_envelope"',
    snapshot: '"content_envelope"',
  } as const;

  function readSection(
    query: Parameters<typeof reads.getSubmissionSection>[3],
    viewer: WorkshopActor = reviewer,
  ) {
    return inTransaction((transaction) => (
      reads.getSubmissionSection(viewer, transaction, ids.submission, query)
    ));
  }

  const corruptSource = {
    content: `
      update workshop_validation_runs
      set submission_candidate_envelope = '{"schemaVersion":1,"data":{"poison":true}}'::jsonb
      where validation_run_id = '${ids.run}'
    `,
    report: `
      update workshop_validation_runs
      set report_envelope = '{"schemaVersion":1,"data":{"poison":true}}'::jsonb
      where validation_run_id = '${ids.run}'
    `,
    snapshot: tamperDisplayName.snapshot,
  } as const;

  it('reuses content verified by the detail until the stored candidate changes', async () => {
    const detail = await inTransaction(transaction => reads.getSubmission(
      reviewer, transaction, ids.submission, { includeInitialSections: true },
    ));
    const query = { kind: 'entries', offset: 0 } as const;
    const page = await countSchemaRuns(storedSubmissionContentDataSchema, () => readSection(query));
    expect(page.result).toEqual(detail.initialSections?.find(section => section.kind === 'entries'));
    expect(page.runs).toBe(0);

    // The recorded hash stays put. A rewritten source must still fail verification.
    await replicaQuery(corruptSource.content);
    await expect(readSection(query)).rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  /** Each section's source, the envelope columns it never reads and the other sources it never verifies. */
  const sectionSources = [
    {
      source: 'content',
      query: { kind: 'package' },
      tampered: ['report', 'snapshot'],
      unread: [envelopeColumns.report, envelopeColumns.snapshot],
      section: { kind: 'package', package: { id: packageId } },
    },
    {
      source: 'validation',
      query: { kind: 'validation', offset: 0 },
      tampered: ['content', 'snapshot'],
      unread: [envelopeColumns.content, envelopeColumns.snapshot],
      section: { kind: 'validation', items: [] },
    },
    {
      source: 'decision',
      query: { kind: 'feedback', offset: 0 },
      tampered: ['content', 'report', 'snapshot'],
      unread: Object.values(envelopeColumns),
      section: { kind: 'feedback', items: [{ feedbackId: ids.feedback }] },
    },
  ] as const;

  it.each(sectionSources)('serves the $source section without reading another envelope', async ({
    source, query, unread, section,
  }) => {
    if (source === 'decision') await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    const queries: QueryLogEntry[] = [];

    await expect(inLoggedTransaction(database, queries, (transaction) => (
      reads.getSubmissionSection(reviewer, transaction, ids.submission, query)
    ))).resolves.toMatchObject(section);
    expect(queries.filter(({ query: statement }) => (
      unread.some((column) => statement.includes(column))
    ))).toEqual([]);
  });

  it.each(sectionSources)('serves the $source section unchanged when the other sources are corrupt', async ({
    source, query, tampered,
  }) => {
    if (source === 'decision') await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    const served = await readSection(query);

    for (const other of tampered) await replicaQuery(corruptSource[other]);

    await expect(readSection(query)).resolves.toEqual(served);
    // The detail verifies every source, so its failure shows the corruption took effect.
    await expect(inTransaction((transaction) => (
      reads.getSubmission(reviewer, transaction, ids.submission)
    ))).rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it.each([
    {
      lineage: 'content identity',
      query: { kind: 'package' },
      drift: `update workshop_validation_runs
        set submission_candidate_envelope = jsonb_set(
          submission_candidate_envelope, '{data,package,displayName}', '"tampered"'::jsonb
        ) where validation_run_id = '${ids.run}'`,
    },
    {
      lineage: 'report hash',
      query: { kind: 'validation', offset: 0 },
      drift: `update workshop_validation_runs
        set report_envelope = jsonb_set(
          report_envelope, '{data,catalogHash}', '"${'e'.repeat(64)}"'::jsonb
        ) where validation_run_id = '${ids.run}'`,
    },
    {
      lineage: 'report draft',
      query: { kind: 'validation', offset: 0 },
      drift: `update workshop_validation_snapshots
        set draft_id = '019b1022-8a8e-7a86-96e8-3d458ac372fe'
        where snapshot_id = '${ids.snapshot}'`,
    },
    {
      lineage: 'report revision',
      query: { kind: 'validation', offset: 0 },
      drift: `update workshop_validation_snapshots
        set revision = 1
        where snapshot_id = '${ids.snapshot}'`,
    },
    {
      lineage: 'report source draft',
      query: { kind: 'validation', offset: 0 },
      drift: `update workshop_validation_snapshots
        set source_draft_hash = '${'d'.repeat(64)}'
        where snapshot_id = '${ids.snapshot}'`,
    },
    {
      lineage: 'snapshot package',
      query: { kind: 'validation', offset: 0 },
      drift: `update workshop_validation_snapshots
        set package_record_id = '019b1022-8a8e-7a86-96e8-3d458ac372fd'
        where snapshot_id = '${ids.snapshot}'`,
    },
    {
      lineage: 'snapshot work item',
      query: { kind: 'validation', offset: 0 },
      drift: `update workshop_validation_snapshots
        set work_item_id = '019b1022-8a8e-7a86-96e8-3d458ac372fc'
        where snapshot_id = '${ids.snapshot}'`,
    },
    {
      lineage: 'decision details hash',
      query: { kind: 'feedback', offset: 0 },
      drift: `update workshop_review_decisions
        set details_envelope = jsonb_set(
          details_envelope, '{data,reason}', '"tampered"'::jsonb
        ) where decision_id = '${ids.decision}'`,
    },
    {
      lineage: 'decision workflow',
      query: { kind: 'feedback', offset: 0 },
      drift: `update workshop_package_version_workflows
        set status = 'published'
        where work_item_id = '${ids.workItem}'`,
    },
  ] as const)('rejects a section whose served source fails its $lineage', async ({ query, drift }) => {
    if (query.kind === 'feedback') await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    await replicaQuery(drift);

    await expect(readSection(query)).rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  // The fixture has no styles, so a style read that got past the gate would
  // also fail as not found; reading no envelope shows the gate refused it.
  it.each<Readonly<{
    read: string;
    run: (transaction: WorkshopDatabaseTransaction) => Promise<unknown>;
  }>>([
    {
      read: 'package section',
      run: (transaction) => reads.getSubmissionSection(reviewer, transaction, ids.submission, { kind: 'package' }),
    },
    {
      read: 'validation section',
      run: (transaction) => reads.getSubmissionSection(
        reviewer, transaction, ids.submission, { kind: 'validation', offset: 0 },
      ),
    },
    {
      read: 'feedback section',
      run: (transaction) => reads.getSubmissionSection(
        reviewer, transaction, ids.submission, { kind: 'feedback', offset: 0 },
      ),
    },
    {
      read: 'README',
      run: (transaction) => reads.getSubmissionReadme(reviewer, transaction, ids.submission),
    },
    {
      read: 'style',
      run: (transaction) => reads.getSubmissionStyle(reviewer, transaction, ids.submission, 'assets/theme.css'),
    },
  ])('conceals the $read of a deleted package before reading any source', async ({ run }) => {
    await deleteFixturePackage();
    const queries: QueryLogEntry[] = [];

    await expect(inLoggedTransaction(database, queries, run))
      .rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.filter(({ query }) => /_envelope"/u.test(query))).toEqual([]);
  });

  it.each([
    { kind: 'package' },
    { kind: 'validation', offset: 0 },
    { kind: 'feedback', offset: 0 },
  ] as const)('hides the $kind section from a viewer who cannot review it before reading any source', async (query) => {
    if (query.kind === 'feedback') await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    await convertFixturePackageToDlc();
    const queries: QueryLogEntry[] = [];

    await expect(inLoggedTransaction(database, queries, (transaction) => (
      reads.getSubmissionSection(reviewer, transaction, ids.submission, query)
    ))).rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.filter(({ query }) => /_envelope"/u.test(query))).toEqual([]);
  });

  it('serves the entries and feedback sections exactly as the detail bundles them', async () => {
    await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    const detail = await inTransaction((transaction) => (
      reads.getSubmission(reviewer, transaction, ids.submission, { includeInitialSections: true })
    ));
    // The fixture has no README, assets, styles, presets or findings to bundle.
    const kinds = ['entries', 'feedback'] as const;
    expect(detail.initialSections?.map(({ kind }) => kind)).toEqual(kinds);

    for (const [index, kind] of kinds.entries()) {
      await expect(readSection({ kind, offset: 0 })).resolves.toEqual(detail.initialSections?.[index]);
    }
  });
});

/** A second waiting submission in its own package, submitted a second after the fixture's. */
const second = {
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac372a4',
  packageId: `mod:${ownerPublisherId}.frost`,
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac372a5',
  run: '019b1022-8a8e-7a86-96e8-3d458ac372a8',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac372a9',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac372af',
  decisionAudit: '019b1022-8a8e-7a86-96e8-3d458ac372b0',
  submittedAt: '2026-07-19T00:00:01.000000Z',
} as const;

/** Copies one row with some columns replaced, triggers and foreign keys off. */
async function copyFixtureRow(
  table: string,
  key: string,
  id: string,
  changes: Readonly<Record<string, unknown>>,
): Promise<void> {
  await replicaQuery(`
    insert into ${table}
    select (jsonb_populate_record(null::${table}, to_jsonb(source) || $2::jsonb)).*
    from ${table} source where ${key} = $1
  `, [id, JSON.stringify(changes)]);
}

async function seedSecondWaitingSubmission(submissionId: string = second.submission): Promise<void> {
  await withReplicaFixtureWrites(database, () => seedWorkshopPackage(testDatabase, {
    packageRecordId: second.packageRecord, slug: 'frost', ownerProfileId: ids.owner, publisherId: ownerPublisherId,
  }));
  await copyFixtureRow('workshop_package_version_workflows', 'work_item_id', ids.workItem, {
    work_item_id: second.workItem, package_record_id: second.packageRecord,
  });
  // One run per snapshot and rule set: the copy names an earlier rule set.
  await copyFixtureRow('workshop_validation_runs', 'validation_run_id', ids.run, {
    validation_run_id: second.run, ruleset_version: 'review-adapter-v0',
  });
  const summary = encodedQueueSummary.envelope as { data: object };
  await copyFixtureRow('workshop_submissions', 'submission_id', ids.submission, {
    submission_id: submissionId,
    package_record_id: second.packageRecord,
    package_id: second.packageId,
    work_item_id: second.workItem,
    validation_run_id: second.run,
    review_queue_summary_envelope: { ...summary, data: { ...summary.data, packageId: second.packageId } },
    submitted_at: second.submittedAt,
  });
}

/** Decides the second submission with a copy of the fixture's decision, decided a second later. */
async function seedSecondDecision(submissionId: string = second.submission): Promise<void> {
  await copyFixtureRow('workshop_review_decisions', 'decision_id', ids.decision, {
    decision_id: second.decision,
    submission_id: submissionId,
    package_record_id: second.packageRecord,
    audit_event_id: second.decisionAudit,
  });
  await replicaQuery(`
    update workshop_review_decisions set decided_at = decided_at + interval '1 second'
    where decision_id = $1
  `, [second.decision]);
}

/** A stored queue summary its codec no longer accepts, which PostgreSQL's identity check allows. */
async function corruptQueueSummary(submissionId: string): Promise<void> {
  await replicaQuery(`
    update workshop_submissions
    set review_queue_summary_envelope = jsonb_set(
      review_queue_summary_envelope, '{data,displayName}', '" padded "'::jsonb
    ) where submission_id = $1
  `, [submissionId]);
}

/** Counts every run of one schema, nested or not, while the operation runs. */
async function countSchemaRuns<Result>(
  schema: unknown,
  operation: () => Promise<Result>,
): Promise<Readonly<{ result: Result; runs: number }>> {
  const internals = (schema as { _zod: { run: (...parameters: unknown[]) => unknown } })._zod;
  const run = internals.run;
  let runs = 0;
  internals.run = (...parameters) => {
    runs += 1;
    return run.apply(internals, parameters);
  };
  try {
    return { result: await operation(), runs };
  } finally {
    internals.run = run;
  }
}

describe('Workshop review desk pages', () => {
  const reads = createTestReviewReads();
  const decisionsQuery = (data: Partial<{ cursor: { decidedAt: string; decisionId: string } | null; limit: number }> = {}) => ({
    schemaVersion: 1 as const,
    data: { packageType: 'all' as const, cursor: null, limit: 30, ...data },
  });

  function listDecisions(data: Parameters<typeof decisionsQuery>[0] = {}) {
    return inTransaction((transaction) => reads.listDecisions(reviewer, transaction, decisionsQuery(data)));
  }

  it('decodes each Decided row once on its way to the response', async () => {
    await expect(countSchemaRuns(reviewDecidedItemSchemaV1, () => listDecisions()))
      .resolves.toEqual({ result: { allowedPackageTypes: ['mod'], items: [], unavailable: [], nextCursor: null }, runs: 0 });

    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    await seedSecondWaitingSubmission();
    await seedSecondDecision();
    const populated = await countSchemaRuns(reviewDecidedItemSchemaV1, () => listDecisions());
    expect(populated.result.items.map(({ decisionId }) => decisionId)).toEqual([second.decision, ids.decision]);
    // Five runs a row before #1216: two in persistence, two in the projection, one in the response.
    expect(populated.runs).toBe(2);

    const first = await countSchemaRuns(reviewDecidedItemSchemaV1, () => listDecisions({ limit: 1 }));
    expect(first.result.items.map(({ decisionId }) => decisionId)).toEqual([second.decision]);
    expect(first.runs).toBe(1);
    const next = await countSchemaRuns(reviewDecidedItemSchemaV1, () => listDecisions({
      limit: 1,
      cursor: first.result.nextCursor,
    }));
    expect(next.result).toMatchObject({ items: [{ decisionId: ids.decision }], nextCursor: null });
    expect(next.runs).toBe(1);
  });

  it('names a waiting submission that fails verification by ID and keeps the rest of the page', async () => {
    await seedSecondWaitingSubmission();
    await corruptQueueSummary(second.submission);

    const page = await listQueue();
    expect(page).toMatchObject({
      ok: true,
      value: {
        lanes: { waiting: 2 },
        items: [{ submission: { submissionId: ids.submission } }],
        unavailable: [{ submissionId: second.submission, submittedAt: second.submittedAt }],
        nextCursor: null,
      },
    });

    // Pages still advance past it in order.
    const first = await listQueue({ limit: 1 });
    expect(first).toMatchObject({
      ok: true,
      value: { items: [{ submission: { submissionId: ids.submission } }], unavailable: [] },
    });
    const cursor = first.ok ? first.value.nextCursor : null;
    expect(cursor).not.toBeNull();
    await expect(listQueue({ limit: 1, cursor })).resolves.toMatchObject({
      ok: true,
      value: { items: [], unavailable: [{ submissionId: second.submission }], nextCursor: null },
    });

    // An unverifiable oldest row no longer hides the queue behind it.
    await corruptQueueSummary(ids.submission);
    await expect(listQueue()).resolves.toMatchObject({
      ok: true,
      value: {
        items: [],
        unavailable: [{ submissionId: ids.submission }, { submissionId: second.submission }],
      },
    });
  });

  it('names a decision whose submission fails verification by ID and keeps the rest of the page', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    await seedSecondWaitingSubmission();
    await seedSecondDecision();
    await corruptQueueSummary(second.submission);

    const page = await listDecisions();
    expect(page.items.map(({ decisionId }) => decisionId)).toEqual([ids.decision]);
    expect(page.unavailable).toEqual([{
      decisionId: second.decision,
      submissionId: second.submission,
      decidedAt: expect.any(String),
    }]);

    const first = await listDecisions({ limit: 1 });
    expect(first).toMatchObject({ items: [], unavailable: [{ decisionId: second.decision }] });
    await expect(listDecisions({ limit: 1, cursor: first.nextCursor })).resolves.toMatchObject({
      items: [{ decisionId: ids.decision }],
      unavailable: [],
      nextCursor: null,
    });
  });

  it('never names an unverifiable row of a package type the viewer does not review', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    await seedSecondWaitingSubmission();
    await seedSecondDecision();
    await corruptQueueSummary(second.submission);
    await replicaQuery(`
      update workshop_packages set type = 'dlc', owner_profile_id = null, publisher_id = null
      where package_record_id = $1
    `, [second.packageRecord]);

    await expect(listQueue()).resolves.toMatchObject({ ok: true, value: { unavailable: [] } });
    await expect(listDecisions()).resolves.toMatchObject({ unavailable: [] });
  });

  it('fails the page when a row cannot even be named', async () => {
    // A version 4 UUID is a valid column value but no review submission ID.
    const unnamed = '019b1022-8a8e-4a86-96e8-3d458ac372a9';
    await seedSecondWaitingSubmission(unnamed);
    await expect(listQueue()).resolves.toMatchObject({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });

    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    await seedSecondDecision(unnamed);
    await expect(listDecisions()).rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });
});

describe('Workshop review diff and rejection reads', () => {
  const reads = createTestReviewReads();
  const author: WorkshopActor = { profileId: ids.owner, publisherId: ownerPublisherId, status: 'active', roles: [] };
  const stranger: WorkshopActor = {
    profileId: '019b1022-8a8e-7a86-96e8-3d458ac372ee',
    publisherId: `pub_v1_${'c'.repeat(32)}`,
    status: 'active',
    roles: [],
  };
  const envelopeColumns = {
    summary: '"review_queue_summary_envelope"',
    content: '"submission_candidate_envelope"',
    report: '"report_envelope"',
    snapshot: '"content_envelope"',
    decision: '"details_envelope"',
  } as const;
  const corruptSource = {
    content: `
      update workshop_validation_runs
      set submission_candidate_envelope = '{"schemaVersion":1,"data":{"poison":true}}'::jsonb
      where validation_run_id = '${ids.run}'
    `,
    report: `
      update workshop_validation_runs
      set report_envelope = '{"schemaVersion":1,"data":{"poison":true}}'::jsonb
      where validation_run_id = '${ids.run}'
    `,
    snapshot: tamperDisplayName.snapshot,
    decision: `
      update workshop_review_decisions
      set details_envelope = jsonb_set(details_envelope, '{data,reason}', '"tampered"'::jsonb)
      where decision_id = '${ids.decision}'
    `,
  } as const;

  type ViewRead = (
    viewer: WorkshopActor,
    transaction: WorkshopDatabaseTransaction,
    submissionId?: string,
  ) => Promise<unknown>;
  const views: readonly Readonly<{
    view: string;
    read: ViewRead;
    reads: readonly (keyof typeof corruptSource)[];
    unrelated: readonly (keyof typeof corruptSource)[];
  }>[] = [
    {
      view: 'diff',
      read: (viewer, transaction, submissionId = ids.submission) => (
        reads.getDiff(viewer, transaction, submissionId)
      ),
      reads: ['content'],
      unrelated: ['report', 'snapshot', 'decision'],
    },
    {
      view: 'rejection',
      read: (viewer, transaction, submissionId = ids.submission) => (
        reads.getRejection(viewer, transaction, submissionId)
      ),
      reads: ['decision'],
      unrelated: ['content', 'report', 'snapshot'],
    },
  ];

  async function envelopesRead(viewer: WorkshopActor, read: ViewRead) {
    const queries: QueryLogEntry[] = [];
    const settled = await inLoggedTransaction(database, queries, (transaction) => read(viewer, transaction))
      .then(() => 'served', (error: { code?: unknown }) => error.code);
    const sources = Object.entries(envelopeColumns)
      .filter(([, column]) => queries.some(({ query }) => query.includes(column)))
      .map(([source]) => source);
    return { settled, sources };
  }

  it.each(views)('serves the $view to its author and a reviewer reading only its own source', async ({ read, reads: own }) => {
    await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    // Before #1224 each read the summary, content, report, snapshot and decision envelopes.
    for (const viewer of [author, reviewer]) {
      await expect(envelopesRead(viewer, read)).resolves.toEqual({ settled: 'served', sources: own });
    }
  });

  it('reads a decision with its audit event and publication in one statement', async () => {
    await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    const queries: QueryLogEntry[] = [];
    await inLoggedTransaction(database, queries, (transaction) => (
      reads.getRejection(author, transaction, ids.submission)
    ));

    const tables = ['workshop_review_decisions', 'workshop_package_audit_events', 'workshop_release_publications'];
    expect(queries.filter(({ query }) => tables.some((table) => query.includes(`"${table}"`)))).toHaveLength(1);
  });

  it.each(views)('serves the $view unchanged when sources it does not show are corrupt', async ({ read, unrelated }) => {
    await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    const served = await inTransaction((transaction) => read(author, transaction));

    for (const source of unrelated) await replicaQuery(corruptSource[source]);

    await expect(inTransaction((transaction) => read(author, transaction))).resolves.toEqual(served);
    // The detail verifies every source, so its failure shows the corruption took effect.
    await expect(inTransaction((transaction) => (
      reads.getSubmission(reviewer, transaction, ids.submission)
    ))).rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it.each(views)('fails the $view when its own source is corrupt', async ({ read, reads: own }) => {
    await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    for (const source of own) await replicaQuery(corruptSource[source]);

    await expect(inTransaction((transaction) => read(author, transaction)))
      .rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it.each(views)('hides the $view from other publishers, a missing submission and a deleted package before reading any source', async ({ read }) => {
    await expect(persistRejection()).resolves.toMatchObject({ ok: true });
    await expect(envelopesRead(stranger, read)).resolves.toEqual({ settled: 'SUBMISSION_NOT_FOUND', sources: [] });
    await expect(inTransaction((transaction) => (
      read(reviewer, transaction, '019b1022-8a8e-7a86-96e8-3d458ac372ff')
    ))).rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
    await deleteFixturePackage();
    await expect(envelopesRead(author, read)).resolves.toEqual({ settled: 'SUBMISSION_NOT_FOUND', sources: [] });
  });

  it('serves no rejection for a submission without one', async () => {
    await expect(inTransaction((transaction) => reads.getRejection(author, transaction, ids.submission)))
      .rejects.toMatchObject({ code: 'SUBMISSION_NOT_REVIEWABLE' });
  });
});

describe('Workshop review decision submission', () => {
  const reviewerIdentity: WorkshopCallerLockedRequestIdentity<WorkshopDatabaseTransaction>
    & Pick<WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>, 'withReadOnlyActor'> = {
    async withReadOnlyActor() {
      throw new Error('These decisions never point into a Regex/script body');
    },
    async withCallerLockedMutationActor(_request, mutation) {
      const decision = await inTransaction(transaction => mutation(reviewer, transaction));
      if (decision.status === 'rollback') throw decision.error;
      return { actor: reviewer, result: decision.value };
    },
  };

  async function submit(
    action: Readonly<{ action: 'approve'; note: string | null }>
      | Readonly<{ action: 'reject'; reason: string; feedback: [] }>,
    start: CommittedPublicationWorkflowStarter,
  ) {
    const operation = createTestReviewDecisionOperation(approvalIds);
    const mutationToken = await currentMutationToken();
    return createWorkshopReviewDecisionSubmission({
      openFeedbackBodies: async () => {
        throw new Error('These decisions never point into a Regex/script body');
      },
      decide: operation.decide,
    }, start)(
      reviewerIdentity,
      new Request(
        `https://daoyuan.example/workshop/api/review/submissions/${ids.submission}/decisions`,
        { method: 'POST' },
      ),
      {
        submissionId: ids.submission,
        mutationToken,
        ...action,
      },
      {},
    );
  }

  async function readInitialAttempt() {
    const attempt = await database.query<{ status: string }>(`
      select status from workshop_publication_attempts
      where attempt_id = $1
    `, [ids.initialAttempt]);
    return attempt.rows[0];
  }

  it('commits an approval before starting its publication and replays the same publication ID', async () => {
    const start = vi.fn<CommittedPublicationWorkflowStarter>(async () => {
      await expect(readInitialAttempt()).resolves.toEqual({ status: 'pending' });
    });

    await expect(submit({ action: 'approve', note: 'Reviewed.' }, start)).resolves.toMatchObject({
      changed: true,
      decision: {
        outcome: 'approved',
        releasePublication: { releasePublicationId: ids.publication },
      },
    });
    await expect(submit({ action: 'approve', note: 'Reviewed.' }, start))
      .resolves.toMatchObject({ changed: false });
    const target = { releasePublicationId: ids.publication, attemptId: null };
    expect(start.mock.calls).toEqual([[target], [target]]);
  });

  it('keeps the approved attempt committed when Workflow start cannot be confirmed', async () => {
    const fail = async () => {
      throw new WorkshopMutationOutcomeUnknownError(new Error('Workflow binding is unavailable'));
    };
    await expect(submit({ action: 'approve', note: 'Reviewed.' }, fail))
      .rejects.toBeInstanceOf(WorkshopMutationOutcomeUnknownError);
    await expect(readInitialAttempt()).resolves.toEqual({ status: 'pending' });
  });

  it('commits a rejection without starting a publication', async () => {
    const start = vi.fn(async () => undefined);

    await expect(submit({
      action: 'reject',
      reason: 'The package needs another revision.',
      feedback: [],
    }, start)).resolves.toMatchObject({ changed: true, decision: { outcome: 'rejected' } });
    expect(start).not.toHaveBeenCalled();
  });
});

describe('Workshop review presence', () => {
  const presence = createDrizzleWorkshopReviewPresenceOperations();
  const secondReviewerId = '019b1022-8a8e-7a86-96e8-3d458ac37230';
  const secondReviewerPublisherId = `pub_v1_${'d'.repeat(32)}`;
  const secondReviewer: WorkshopActor = {
    profileId: secondReviewerId,
    publisherId: secondReviewerPublisherId,
    status: 'active',
    roles: ['moderator'],
  };

  beforeEach(async () => {
    await withReplicaFixtureWrites(database, () => seedWorkshopPublisherProfile(testDatabase, {
      profileId: secondReviewerId,
      publisherId: secondReviewerPublisherId,
      lastKnownUsername: 'moxuan',
      lastKnownDisplayName: '墨轩',
    }));
  });

  async function deskReviewers() {
    const queue = await listQueue();
    if (!queue.ok) throw new Error(queue.code);
    return queue.value.items[0]?.reviewers;
  }

  it('names the other reviewers to a heartbeat and every reviewer to the desk', async () => {
    await expect(inTransaction((transaction) => presence.renew(reviewer, transaction, ids.submission)))
      .resolves.toEqual({ others: [] });
    await expect(inTransaction((transaction) => (
      presence.renew(secondReviewer, transaction, ids.submission)
    ))).resolves.toEqual({
      others: [{ publisherId: reviewerPublisherId, displayName: 'Reviewer', username: 'reviewer' }],
    });
    // A repeated heartbeat renews the one row of its reviewer.
    await inTransaction((transaction) => presence.renew(reviewer, transaction, ids.submission));
    await expect(deskReviewers()).resolves.toEqual([
      { publisherId: reviewerPublisherId, displayName: 'Reviewer', username: 'reviewer' },
      { publisherId: secondReviewerPublisherId, displayName: '墨轩', username: 'moxuan' },
    ]);

    await inTransaction((transaction) => presence.leave(reviewer, transaction, ids.submission));
    await expect(deskReviewers()).resolves.toEqual([
      { publisherId: secondReviewerPublisherId, displayName: '墨轩', username: 'moxuan' },
    ]);
  });

  it('stops counting a reviewer after the window and deletes the row on the next heartbeat', async () => {
    await inTransaction((transaction) => presence.renew(secondReviewer, transaction, ids.submission));
    await replicaQuery(`update workshop_review_presence set last_seen_at = now() - interval '3 minutes'`);
    await expect(deskReviewers()).resolves.toEqual([]);

    await expect(inTransaction((transaction) => presence.renew(reviewer, transaction, ids.submission)))
      .resolves.toEqual({ others: [] });
    const rows = await database.query<{ reviewer_profile_id: string }>(
      'select reviewer_profile_id from workshop_review_presence',
    );
    expect(rows.rows).toEqual([{ reviewer_profile_id: ids.reviewer }]);
  });

  it('stamps database time and keeps a row on its submission and reviewer', async () => {
    await inTransaction((transaction) => presence.renew(reviewer, transaction, ids.submission));
    await database.query(`
      update workshop_review_presence set last_seen_at = '2000-01-01T00:00:00Z'
    `);
    await expect(deskReviewers()).resolves.toHaveLength(1);
    await expect(database.query(`
      update workshop_review_presence set reviewer_profile_id = $1
    `, [secondReviewerId])).rejects.toThrow('Workshop review presence keeps its submission and reviewer');
  });

  it('hides the submission from a viewer who cannot review it and records no one once decided', async () => {
    const owner: WorkshopActor = {
      profileId: ids.owner,
      publisherId: ownerPublisherId,
      status: 'active',
      roles: [],
    };
    await expect(inTransaction((transaction) => presence.renew(owner, transaction, ids.submission)))
      .rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });

    await inTransaction((transaction) => presence.renew(secondReviewer, transaction, ids.submission));
    await setWorkflowStatus('approved');
    await expect(inTransaction((transaction) => presence.renew(reviewer, transaction, ids.submission)))
      .resolves.toEqual({ others: [] });
    const rows = await database.query<{ reviewer_profile_id: string }>(
      'select reviewer_profile_id from workshop_review_presence',
    );
    expect(rows.rows).toEqual([{ reviewer_profile_id: secondReviewerId }]);
  });
});

describe('Workshop review waiting submissions count', () => {
  function count(packageTypes: Parameters<typeof countWaitingReviewSubmissions>[1], limit = 100) {
    return inTransaction((transaction) => countWaitingReviewSubmissions(transaction, packageTypes, limit));
  }

  it('counts the submissions the desk lists, by package type', async () => {
    await expect(listQueue()).resolves.toMatchObject({ ok: true, value: { lanes: { waiting: 1 } } });
    await expect(count(['mod', 'dlc'])).resolves.toBe(1);
    await expect(count(['mod'])).resolves.toBe(1);
    await expect(count(['dlc'])).resolves.toBe(0);
    await expect(count([])).resolves.toBe(0);
    await expect(count(['mod'], 0)).resolves.toBe(0);
  });

  it('leaves out a decided submission and a deleted package', async () => {
    await setWorkflowStatus('approved');
    await expect(count(['mod'])).resolves.toBe(0);

    await setWorkflowStatus('awaiting_review');
    await deleteFixturePackage();
    await expect(count(['mod'])).resolves.toBe(0);
  });
});
