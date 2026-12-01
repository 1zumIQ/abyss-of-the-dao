import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type {
  WorkshopCallerLockedRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import { reviewFeedbackSchemaV1 } from '@daoyuan/review/domain/feedback';
import { reviewDecisionReadModelSchemaV1 } from '@daoyuan/review/domain';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution/contracts';
import {
  PUBLICATION_BUILD_PROFILE_V3,
  PUBLICATION_BUILD_PROFILE_V4,
} from '@daoyuan/publication/domain/build-plan';
import {
  type CommittedPublicationWorkflowStarter,
} from '@daoyuan/publication/domain/attempt';
import {
  projectValidationSnapshotToSubmissionContent,
} from '@daoyuan/domain/submission/content';
import {
  validationSnapshotDataSchemaV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  encodeSubmissionContent,
  encodeSubmissionReviewQueueSummary,
  encodeValidationSnapshot,
  encodeValidationExecutionReport,
} from '@daoyuan/validation/server/canonical';
import { createWorkshopValidationCatalogPort } from '@daoyuan/validation/server/catalog';
import {
  storedReviewSnapshot,
  createReviewTestSnapshot as createValidValidationSnapshot,
} from './test-fixtures';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import {
  expectEnvelopeColumnsAreProjected,
  inLoggedTransaction,
  type QueryLogEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import { workshopReviewDecisions } from '@daoyuan/database/workshop/schema';
import { eq } from 'drizzle-orm';

import {
  encodePublicationBuildPlan,
  encodeReviewDecisionDetails,
  encodeReviewFeedback,
  hashPersistedReviewEnvelope,
} from './canonical';
import {
  createWorkshopApprovalPublicationPlanFactory,
  type WorkshopApprovalPublicationPlanSelection,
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

async function readSubmissionAsset(
  persistence: ReturnType<typeof createTestReviewPersistence>,
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
  assetId: string,
) {
  const submission = await persistence.readSubmissionAccess(transaction, submissionId);
  return submission.ok
    ? persistence.readSubmissionAsset(transaction, submission.value, assetId)
    : submission;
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
      catalog: createWorkshopValidationCatalogPort(async () => snapshot.trustedCatalog.data),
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
const encodedSnapshot = encodeValidationSnapshot(storedReviewSnapshot(snapshot));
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
const queueReadQuery = {
  packageType: 'all',
  lane: 'all',
  cursor: null,
  limit: 30,
  ...currentQueueChecks,
} as const;

let testDatabase: WorkshopPGliteTestDatabase;
let database: PGlite;

async function seedAwaitingSubmission(): Promise<void> {
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name
      ) values
        ($1, $2, $3, 'owner', 'Owner', 'Owner'),
        ($4, $5, $6, 'reviewer', 'Reviewer', 'Reviewer')
    `, [
      ids.owner,
      `dsk_v1_${'a'.repeat(64)}`,
      ownerPublisherId,
      ids.reviewer,
      `dsk_v1_${'b'.repeat(64)}`,
      reviewerPublisherId,
    ]);
    await database.query(`
      insert into workshop_profile_usage (profile_id, unpublished_content_bytes)
      values ($1, $2), ($3, 0)
    `, [ids.owner, encodedContent.payloadBytes, ids.reviewer]);
    await database.query(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source, granted_by_profile_id
      ) values ($1, $2, 'moderator', 'admin', $2)
    `, [ids.roleGrant, ids.reviewer]);
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id
      ) values ($1, 'mod', 'snow', $2, $3, $2)
    `, [ids.packageRecord, ids.owner, ownerPublisherId]);
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, status, created_by_profile_id
      ) values ($1, $2, 'awaiting_review', $3)
    `, [ids.workItem, ids.packageRecord, ids.owner]);
    await database.query(`
      insert into workshop_authoring_drafts (
        draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
        base_content_hash, base_payload_bytes, created_by_profile_id,
        updated_by_profile_id, frozen_at
      ) values (
        $1, $2, $3::jsonb, $4, $5, $4, $5, $6, $6,
        statement_timestamp()
      )
    `, [
      ids.draft,
      ids.workItem,
      JSON.stringify(snapshot.draft),
      snapshot.sourceDraftHash,
      encodedSnapshot.payloadBytes,
      ids.owner,
    ]);
    await database.query(`
      insert into workshop_validation_snapshots (
        snapshot_id, package_record_id, work_item_id, draft_id, revision,
        source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
        created_by_profile_id
      ) values ($1, $2, $3, $4, 0, $5, $6, $7::jsonb, $8, $9)
    `, [
      ids.snapshot,
      ids.packageRecord,
      ids.workItem,
      ids.draft,
      snapshot.sourceDraftHash,
      encodedSnapshot.snapshotHash,
      JSON.stringify(encodedSnapshot.envelope),
      encodedSnapshot.payloadBytes,
      ids.owner,
    ]);
    await database.query(`
      insert into workshop_validation_runs (
        validation_run_id, snapshot_id, ruleset_version,
        status, report_envelope, report_hash,
        error_count, warning_count, info_count, submission_candidate_envelope,
        submission_content_hash, submission_payload_bytes, created_by_profile_id,
        started_at, completed_at
      ) values (
        $1, $2, $3, 'completed', $4::jsonb, $5,
        0, 0, 0, $6::jsonb, $7, $8, $9,
        now(), now()
      )
    `, [
      ids.run,
      ids.snapshot,
      rulesetVersion,
      JSON.stringify(encodedReport.envelope),
      encodedReport.reportHash,
      JSON.stringify(encodedContent.envelope),
      encodedContent.contentHash,
      encodedContent.payloadBytes,
      ids.owner,
    ]);
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id,
        validation_run_id, content_hash, review_queue_summary_envelope, version,
        submitted_by_profile_id, submitted_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9,
        '2026-07-19T00:00:00Z'
      )
    `, [
      ids.submission,
      ids.packageRecord,
      packageId,
      ids.workItem,
      ids.run,
      encodedContent.contentHash,
      JSON.stringify(encodedQueueSummary.envelope),
      content.package.version,
      ids.owner,
    ]);
    await database.query(`
      insert into workshop_unpublished_quota_allocations (
        package_record_id, work_item_id, content_owner_profile_id, content_bytes
      ) values ($1, $2, $3, $4)
    `, [ids.packageRecord, ids.workItem, ids.owner, encodedContent.payloadBytes]);
  });
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await seedAwaitingSubmission();
});

afterEach(async () => {
  await testDatabase.close();
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((workshopDatabase) => workshopDatabase.transaction(operation));
}

async function persistApproval() {
  const persistence = createTestReviewPersistence();
  return inTransaction(async (transaction) => {
    const locked = await persistence.lockDecisionTarget(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      expectedSnapshotHash: snapshotHash,
    });
    if (!locked.ok) throw new Error(locked.code);
    const details = { outcome: 'approved' as const, note: 'Reviewed.' };
    const encoded = encodeReviewDecisionDetails(details);
    const lineage = locked.value.queueItem;
    const buildPlan = approvalPublicationPlan.createPlan({
      plannedReleaseId: ids.plannedRelease,
      sourceLineage: {
        releasePublicationId: ids.publication,
        approvalDecisionId: ids.decision,
        submissionId: lineage.submissionId,
        packageRecordId: lineage.packageRecordId,
        workItemId: lineage.workItemId,
        snapshotId: lineage.snapshotId,
        snapshotHash: lineage.snapshotHash,
        validationRunId: lineage.validationRunId,
        rulesetVersion: lineage.rulesetVersion,
        reportHash: lineage.reportHash,
        contentHash: lineage.contentHash,
        packageId: lineage.packageId,
        version: lineage.version,
        baseReleaseId: locked.value.baseReleaseId,
      },
      approvalCatalog: trustedCatalogSnapshotCodec.decode(snapshot.trustedCatalog),
      approvalCatalogHash: report.catalogHash,
      frozenAt: '2026-07-19T00:00:30.000Z',
    });
    const encodedBuildPlan = encodePublicationBuildPlan(buildPlan);
    return persistence.persistDecision(transaction, {
      target: locked.value,
      decisionId: ids.decision,
      auditEventId: ids.decisionAudit,
      publication: {
        releasePublicationId: ids.publication,
        initialAttemptId: ids.initialAttempt,
        buildPlan,
        buildPlanEnvelope: encodedBuildPlan.envelope,
        buildPlanHash: encodedBuildPlan.sha256,
      },
      details,
      detailsEnvelope: encoded.envelope,
      detailsHash: encoded.sha256,
      feedback: [],
    });
  });
}

/** Rejects the fixture submission with one review feedback item. */
async function persistRejection() {
  const persistence = createTestReviewPersistence();
  return inTransaction(async (transaction) => {
    const locked = await persistence.lockDecisionTarget(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      expectedSnapshotHash: snapshotHash,
    });
    if (!locked.ok) throw new Error(locked.code);
    const feedback = reviewFeedbackSchemaV1.parse({
      source: 'review',
      feedbackId: ids.feedback,
      code: 'review_feedback',
      message: 'Clarify the summary.',
      locator: { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
      relatedLocators: [],
    });
    const encodedFeedback = encodeReviewFeedback(feedback);
    const details = {
      outcome: 'rejected' as const,
      reason: 'The summary needs clarification.',
      feedback: [feedback],
    };
    const encoded = encodeReviewDecisionDetails(details);
    return persistence.persistDecision(transaction, {
      target: locked.value,
      decisionId: ids.decision,
      auditEventId: ids.decisionAudit,
      publication: null,
      details,
      detailsEnvelope: encoded.envelope,
      detailsHash: encoded.sha256,
      feedback: [{
        value: feedback,
        envelope: encodedFeedback.envelope,
        hash: encodedFeedback.sha256,
      }],
    });
  });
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
  const draftEnvelope = {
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
  };
  const sourceDraftHash = hashPersistedReviewEnvelope(draftEnvelope);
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
  const inheritedSnapshot = validationSnapshotDataSchemaV3.parse({
    ...snapshot,
    sourceDraftHash,
    baseRelease: {
      releaseId: ids.plannedRelease,
      version: baseVersion,
    },
    draft: draftEnvelope,
    assetSources: { [assetId]: inheritedSource },
  });
  const encodedInheritedSnapshot = encodeValidationSnapshot(storedReviewSnapshot(inheritedSnapshot));
  const inheritedProjection = projectValidationSnapshotToSubmissionContent(
    inheritedSnapshot,
  );
  if (!inheritedProjection.success) {
    throw new TypeError('Expected valid inherited submission content');
  }
  const encodedInheritedContent = encodeSubmissionContent(storedReviewContent(inheritedProjection.data));
  const encodedInheritedQueueSummary = encodeSubmissionReviewQueueSummary(
    storedReviewContent(inheritedProjection.data),
  );
  const inheritedReport = {
    ...report,
    sourceDraftHash,
    snapshotHash: encodedInheritedSnapshot.snapshotHash,
    catalogHash: inheritedSnapshot.catalogHash,
  };
  const encodedInheritedReport = encodeValidationExecutionReport(inheritedReport);

  const approvedReleaseBuildPlan = approvalPublicationPlan.createPlan({
    plannedReleaseId: ids.plannedRelease,
    sourceLineage: {
      releasePublicationId: ids.publication,
      approvalDecisionId: ids.decision,
      submissionId: ids.submission,
      packageRecordId: ids.packageRecord,
      workItemId: ids.workItem,
      snapshotId: ids.snapshot,
      snapshotHash: encodedInheritedSnapshot.snapshotHash,
      validationRunId: ids.run,
      rulesetVersion,
      reportHash: encodedInheritedReport.reportHash,
      contentHash: encodedInheritedContent.contentHash,
      packageId,
      version: baseVersion,
      baseReleaseId: null,
    },
    approvalCatalog: trustedCatalogSnapshotCodec.decode(
      inheritedSnapshot.trustedCatalog,
    ),
    approvalCatalogHash: inheritedSnapshot.catalogHash,
    frozenAt: '2026-07-18T00:00:00.000Z',
  });
  const releaseBuildPlan = {
    ...approvedReleaseBuildPlan,
    buildProfile: releaseProfile === 'current' ? PUBLICATION_BUILD_PROFILE_V4 : PUBLICATION_BUILD_PROFILE_V3,
  };
  const encodedReleaseBuildPlan = encodePublicationBuildPlan(releaseBuildPlan);
  const additiveApprovalCatalog = {
    ...encodedReleaseBuildPlan.envelope.data.approvalCatalog,
    additiveRoot: 'preserved-on-wire',
    data: {
      ...encodedReleaseBuildPlan.envelope.data.approvalCatalog.data,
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
      update workshop_validation_snapshots
      set source_draft_hash = $1, snapshot_hash = $2,
        content_envelope = $3::jsonb, payload_bytes = $4
      where snapshot_id = $5
    `, [
      sourceDraftHash,
      encodedInheritedSnapshot.snapshotHash,
      JSON.stringify(encodedInheritedSnapshot.envelope),
      encodedInheritedSnapshot.payloadBytes,
      ids.snapshot,
    ]);
    await database.query(`
      update workshop_validation_runs
      set report_envelope = $1::jsonb, report_hash = $2,
        submission_candidate_envelope = $3::jsonb,
        submission_content_hash = $4, submission_payload_bytes = $5
      where validation_run_id = $6
    `, [
      JSON.stringify(encodedInheritedReport.envelope),
      encodedInheritedReport.reportHash,
      JSON.stringify(encodedInheritedContent.envelope),
      encodedInheritedContent.contentHash,
      encodedInheritedContent.payloadBytes,
      ids.run,
    ]);
    await database.query(`
      update workshop_submissions
      set content_hash = $1,
        review_queue_summary_envelope = $2::jsonb, version = '1.0.1'
      where submission_id = $3
    `, [
      encodedInheritedContent.contentHash,
      JSON.stringify(encodedInheritedQueueSummary.envelope),
      ids.submission,
    ]);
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
      encodedInheritedContent.contentHash,
      baseVersion,
      encodedInheritedContent.envelope.data.tags,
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
  await withReplicaFixtureWrites(database, () => database.query(`
    update workshop_release_publications
    set input_envelope = $1::jsonb, input_hash = $2
    where release_publication_id = $3
  `, [JSON.stringify(plan), hashPersistedReviewEnvelope(plan), ids.publication]));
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
  const uploadIntentId = ids.uploadIntent;
  const assetSha256 = 'e'.repeat(64);
  const assetBlobId = `sha256:${assetSha256}`;
  const draftEnvelope = {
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
  };
  const sourceDraftHash = hashPersistedReviewEnvelope(draftEnvelope);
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
  const privateSnapshot = validationSnapshotDataSchemaV3.parse({
    ...snapshot,
    draftId: snapshotDraftId,
    sourceDraftHash,
    draft: draftEnvelope,
    assetSources: { [assetId]: privateSource },
  });
  const encodedPrivateSnapshot = encodeValidationSnapshot(storedReviewSnapshot(privateSnapshot));
  const projection = projectValidationSnapshotToSubmissionContent(privateSnapshot);
  if (!projection.success) {
    throw new TypeError('Expected valid private asset submission content');
  }
  const encodedPrivateContent = encodeSubmissionContent(storedReviewContent(projection.data));
  const encodedPrivateQueueSummary = encodeSubmissionReviewQueueSummary(storedReviewContent(projection.data));
  const privateReport = {
    ...report,
    draftId: snapshotDraftId,
    sourceDraftHash,
    snapshotHash: encodedPrivateSnapshot.snapshotHash,
    catalogHash: privateSnapshot.catalogHash,
  };
  const encodedPrivateReport = encodeValidationExecutionReport(privateReport);

  const pathname = options.pathnameOverride ?? (
    `packages/${ids.packageRecord}/drafts/${uploadDraftId}/assets/${privateObjectId}/${assetSha256}.webp`
  );

  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      update workshop_authoring_drafts
      set draft_id = $1
      where work_item_id = $2
    `, [snapshotDraftId, ids.workItem]);
    await database.query(`
      update workshop_validation_snapshots
      set draft_id = $1, source_draft_hash = $2, snapshot_hash = $3,
        content_envelope = $4::jsonb, payload_bytes = $5
      where snapshot_id = $6
    `, [
      snapshotDraftId,
      sourceDraftHash,
      encodedPrivateSnapshot.snapshotHash,
      JSON.stringify(encodedPrivateSnapshot.envelope),
      encodedPrivateSnapshot.payloadBytes,
      ids.snapshot,
    ]);
    await database.query(`
      update workshop_validation_runs
      set report_envelope = $1::jsonb, report_hash = $2,
        submission_candidate_envelope = $3::jsonb,
        submission_content_hash = $4, submission_payload_bytes = $5
      where validation_run_id = $6
    `, [
      JSON.stringify(encodedPrivateReport.envelope),
      encodedPrivateReport.reportHash,
      JSON.stringify(encodedPrivateContent.envelope),
      encodedPrivateContent.contentHash,
      encodedPrivateContent.payloadBytes,
      ids.run,
    ]);
    await database.query(`
      update workshop_submissions
      set content_hash = $1,
        review_queue_summary_envelope = $2::jsonb
      where submission_id = $3
    `, [
      encodedPrivateContent.contentHash,
      JSON.stringify(encodedPrivateQueueSummary.envelope),
      ids.submission,
    ]);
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
      uploadIntentId,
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
    `, [
      ids.submission,
      assetRecordId,
      privateObjectId,
      assetBlobId,
    ]);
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

  it.each(['submission', 'snapshot'] as const)(
    'rejects a tampered %s envelope before any decision side effects',
    async (kind) => {
      await withReplicaFixtureWrites(database, async () => {
        if (kind === 'submission') {
          await database.query(`
            update workshop_validation_runs
            set submission_candidate_envelope = jsonb_set(
              submission_candidate_envelope, '{data,package,displayName}', '"tampered"'::jsonb
            ) where validation_run_id = $1
          `, [ids.run]);
        } else {
          await database.query(`
            update workshop_validation_snapshots
            set content_envelope = jsonb_set(
              content_envelope, '{data,draft,data,displayName}', '"tampered"'::jsonb
            ) where snapshot_id = $1
          `, [ids.snapshot]);
        }
      });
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
      .mockRejectedValueOnce(cause);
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
    await database.query(`
      update workshop_publisher_profiles
      set status = 'banned'
      where profile_id = $1
    `, [ids.owner]);
    const operation = createTestReviewDecisionOperation([
      ids.decision,
      ids.decisionAudit,
    ]);
    const visible = await inTransaction((transaction) => (
      operation.persistence.readSubmission(transaction, ids.submission)
    ));
    if (!visible.ok) throw new Error(visible.code);
    const mutationToken = projectReviewMutationToken(visible.value.queueItem);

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
    const readPublicationPlanSelection = vi.fn((): WorkshopApprovalPublicationPlanSelection => {
      throw new Error('Publication signing configuration is unavailable');
    });
    const step = createDrizzleWorkshopReviewDecisionStep({
      catalog: createWorkshopValidationCatalogPort(async () => snapshot.trustedCatalog.data),
      entryContent: () => {
        throw new Error('These decisions never point into a Regex/script body');
      },
      readPublicationPlanSelection,
      analysis: async () => 'accepted',
    });

    await expect(inTransaction((transaction) => step.decide(reviewer, transaction, approvalCommand, null)))
      .rejects.toThrow('Publication signing configuration is unavailable');
    await expect(readDecisionSideEffects()).resolves.toEqual(undecidedState);
    expect(readPublicationPlanSelection).toHaveBeenCalledOnce();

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
    await database.query(`
      update workshop_publisher_profiles
      set status = 'banned'
      where profile_id = $1
    `, [ids.reviewer]);

    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopReviewDecisionPersistence().lockDecisionTarget(transaction, {
        actor: reviewer,
        submissionId: ids.submission,
        expectedSnapshotHash: snapshotHash,
      })
    ))).resolves.toMatchObject({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
  });

  it('replays an approved decision after its MOD owner becomes banned', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    await database.query(`
      update workshop_publisher_profiles
      set status = 'banned'
      where profile_id = $1
    `, [ids.owner]);
    const operation = createTestReviewDecisionOperation();
    const visible = await inTransaction((transaction) => (
      operation.persistence.readSubmission(transaction, ids.submission)
    ));
    if (!visible.ok) throw new Error(visible.code);

    await expect(inTransaction((transaction) => operation.decide(
      reviewer,
      transaction,
      {
        submissionId: ids.submission,
        mutationToken: projectReviewMutationToken(visible.value.queueItem),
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
      (transaction) => persistence.listQueue(transaction, {
        packageType: 'all',
        lane: 'all',
        cursor: null,
        limit: 30,
        allowedPackageTypes: ['mod'],
        ...currentQueueChecks,
      }),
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

    await database.exec('set session_replication_role = replica');
    await database.query(`
      update workshop_validation_runs
      set submission_candidate_envelope = jsonb_build_object(
          'schemaVersion', 1,
          'data', jsonb_build_object('poison', repeat('x', 2 * 1024 * 1024))
        ),
        submission_content_hash = $1,
        submission_payload_bytes = 2 * 1024 * 1024
      where validation_run_id = $2
    `, ['f'.repeat(64), ids.run]);
    await database.query(`
      update workshop_submissions
      set content_hash = $1
      where submission_id = $2
    `, ['f'.repeat(64), ids.submission]);
    await database.exec('set session_replication_role = origin');
    const poisonedQueue = await inTransaction((transaction) => persistence.listQueue(
      transaction,
      { ...queueReadQuery, allowedPackageTypes: ['mod'] },
    ));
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
    const persistence = createTestReviewPersistence();
    const queue = await inTransaction((transaction) => persistence.listQueue(transaction, {
      ...queueReadQuery,
      allowedPackageTypes: ['mod'],
    }));
    expect(queue).toMatchObject({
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
    const persistence = createTestReviewPersistence();
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_submissions set submitted_at = now() - interval '49 hours'
        where submission_id = $1
      `, [ids.submission]);
    });
    const list = (
      lane: 'all' | 'overdue' | 'stale' | 'scripts',
      checks: Readonly<{ currentRulesetVersion: string; currentCatalogHash: string }> = currentQueueChecks,
    ) => (
      inTransaction((transaction) => persistence.listQueue(transaction, {
        ...queueReadQuery,
        ...checks,
        lane,
        allowedPackageTypes: ['mod'],
      }))
    );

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

  it('uses the exact PostgreSQL timestamp in queue keyset cursors', async () => {
    const persistence = createTestReviewPersistence();
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_submissions
        set submitted_at = '2026-07-19T00:00:00.001200Z'
        where submission_id = $1
      `, [ids.submission]);
    });

    const firstPage = await inTransaction((transaction) => persistence.listQueue(
      transaction,
      { ...queueReadQuery, allowedPackageTypes: ['mod'] },
    ));
    expect(firstPage).toMatchObject({
      ok: true,
      value: { items: [{ submission: { submittedAt: '2026-07-19T00:00:00.001200Z' } }] },
    });

    const nextPage = await inTransaction(
      (transaction) => persistence.listQueue(transaction, {
        ...queueReadQuery,
        // Oldest first: a cursor just before the row's microsecond timestamp still includes it.
        cursor: {
          submittedAt: '2026-07-19T00:00:00.000900Z',
          submissionId: ids.submission,
        },
        allowedPackageTypes: ['mod'],
      }),
    );
    expect(nextPage).toMatchObject({
      ok: true,
      value: { items: [{ submission: { submissionId: ids.submission } }] },
    });
    await expect(inTransaction((transaction) => persistence.listQueue(transaction, {
      ...queueReadQuery,
      cursor: { submittedAt: '2026-07-19T00:00:00.001200Z', submissionId: ids.submission },
      allowedPackageTypes: ['mod'],
    }))).resolves.toMatchObject({ ok: true, value: { items: [] } });

    await expect(inTransaction((transaction) => persistence.listQueue(
      transaction,
      { ...queueReadQuery, packageType: 'dlc', allowedPackageTypes: ['mod'] },
    ))).resolves.toEqual({ ok: false, code: 'REVIEW_FORBIDDEN' });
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
        (publication.input_envelope #>> '{data,approvalCatalog,schemaVersion}')::int
          approval_catalog_schema_version,
        publication.input_envelope
          #>> '{data,approvalCatalog,data,cardManifests,0,cardManifestHash}'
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
      schema_version: 4,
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
    const approvals = await inTransaction((transaction) => (
      readPersistence.readReviewPublicationApprovals(transaction, [ids.publication])
    ));
    expect(approvals).toEqual([{
      releasePublicationId: ids.publication,
      submissionId: ids.submission,
      displayName: content.package.displayName,
      publisher: { publisherId: ownerPublisherId, displayName: 'Owner', username: 'owner' },
      decidedAt: expect.any(String),
      reviewer: { publisherId: reviewerPublisherId, displayName: 'Reviewer', username: 'reviewer' },
    }]);
    const [decision] = await inTransaction((transaction) => transaction
      .select({ decidedAt: workshopReviewDecisions.decidedAt })
      .from(workshopReviewDecisions)
      .where(eq(workshopReviewDecisions.decisionId, ids.decision)));
    expect(approvals[0]?.decidedAt).toBe(decision?.decidedAt.toISOString());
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
        nextCursor: null,
      },
    });
    await expect(inTransaction((transaction) => persistence.listDecisions(transaction, {
      ...decisionsQuery,
      packageType: 'dlc',
      allowedPackageTypes: ['mod'],
    }))).resolves.toEqual({ ok: false, code: 'REVIEW_FORBIDDEN' });

    // Decisions older than the Decided window leave the tab.
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_review_decisions set decided_at = now() - interval '31 days'
        where decision_id = $1
      `, [ids.decision]);
    });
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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_release_publications
        set input_envelope = '{"schemaVersion":4,"data":{"poison":true}}'::jsonb
        where release_publication_id = $1
      `, [ids.publication]);
    });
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
    const persistence = createTestReviewPersistence();

    await expect(inTransaction((transaction) => readSubmissionAsset(persistence,
      transaction,
      ids.submission,
      fixture.assetId,
    ))).resolves.toMatchObject({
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
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_release_publications
      set input_envelope = jsonb_set(input_envelope, '{data,approvalCatalog,data}', '{}'::jsonb)
      where release_publication_id = $1
    `, [ids.publication]));
    const persistence = createTestReviewPersistence();

    await expect(inTransaction((transaction) => readSubmissionAsset(persistence,
      transaction, ids.submission, fixture.assetId,
    ))).resolves.toMatchObject({
      ok: true,
      value: { source: { kind: 'release_asset', url: fixture.assetUrl } },
    });
  });

  it('previews an inherited image without transferring its frozen plan or submission whole', async () => {
    const fixture = await seedInheritedReleaseAssetWithAdditiveBuildPlan();
    const persistence = createTestReviewPersistence();
    const queries: QueryLogEntry[] = [];

    await expect(inLoggedTransaction(database, queries, (transaction) => readSubmissionAsset(
      persistence, transaction, ids.submission, fixture.assetId,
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
      ...plan, schemaVersion: 5,
    })],
  ] as const)('rejects an inherited image whose frozen plan %s', async (_case, releaseProfile, rewrite) => {
    const fixture = await seedInheritedReleaseAssetWithAdditiveBuildPlan(releaseProfile);
    await rewriteInheritedReleasePlan(rewrite);
    const persistence = createTestReviewPersistence();

    await expect(inTransaction((transaction) => readSubmissionAsset(persistence,
      transaction, ids.submission, fixture.assetId,
    ))).resolves.toMatchObject({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it.each([
    { history: 'the upload Draft', snapshotDraftId: ids.draft },
    { history: 'a revised Draft', snapshotDraftId: ids.draftRevision },
  ])('reads a private asset from $history using its original upload pathname', async ({ snapshotDraftId }) => {
    const fixture = await seedDraftPrivateAsset({ uploadDraftId: ids.draft, snapshotDraftId });
    const persistence = createTestReviewPersistence();
    await expect(inTransaction((transaction) => readSubmissionAsset(persistence,
      transaction, ids.submission, fixture.assetId,
    ))).resolves.toMatchObject({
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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_validation_runs
        set submission_candidate_envelope = jsonb_set(
          submission_candidate_envelope, '{data,package,displayName}', '"tampered"'::jsonb
        ), report_envelope = jsonb_set(report_envelope, '{data,rulesetVersion}', '"tampered"'::jsonb)
        where validation_run_id = $1
      `, [ids.run]);
      await database.query(`
        update workshop_validation_snapshots
        set content_envelope = jsonb_set(
          content_envelope, '{data,draft,data,displayName}', '"tampered"'::jsonb
        ) where snapshot_id = $1
      `, [ids.snapshot]);
    });
    const persistence = createTestReviewPersistence();

    await expect(inTransaction((transaction) => persistence.readSubmission(
      transaction, ids.submission,
    ))).resolves.toMatchObject({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    await expect(inTransaction((transaction) => readSubmissionAsset(persistence,
      transaction, ids.submission, fixture.assetId,
    ))).resolves.toMatchObject({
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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_validation_runs
        set submission_candidate_envelope = ${tampered(fixture.assetId)}
        where validation_run_id = $1
      `, [ids.run]);
    });
    const persistence = createTestReviewPersistence();

    await expect(inTransaction((transaction) => readSubmissionAsset(persistence,
      transaction, ids.submission, fixture.assetId,
    ))).resolves.toMatchObject({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it('does not find an image the frozen submission does not name', async () => {
    await seedDraftPrivateAsset();
    const persistence = createTestReviewPersistence();

    await expect(inTransaction((transaction) => readSubmissionAsset(persistence,
      transaction, ids.submission, `asset_${ids.releaseAsset}`,
    ))).resolves.toEqual({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
  });

  it('fails closed with REVIEW_DATA_INTEGRITY_FAILED when storage pathname is tampered', async () => {
    await database.query('alter table workshop_private_image_objects drop constraint workshop_private_images_kind_pathname');
    const fixture = await seedDraftPrivateAsset({
      pathnameOverride: `packages/019b1022-8a8e-7a86-96e8-3d458ac37999/drafts/${ids.draft}/assets/${ids.privateAssetObject}/${'e'.repeat(64)}.webp`,
    });
    const persistence = createTestReviewPersistence();

    await expect(inTransaction((transaction) => readSubmissionAsset(persistence,
      transaction,
      ids.submission,
      fixture.assetId,
    ))).resolves.toEqual({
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
  const decisionIds = [
    ids.decision,
    ids.decisionAudit,
    ids.publication,
    ids.plannedRelease,
    ids.initialAttempt,
  ];
  const analysisViewToken = 'opaque_analysis-view_1';
  const commands = [
    { action: 'approve' as const, note: 'Reviewed.' },
    { action: 'reject' as const, reason: 'The package needs another revision.', feedback: [] },
  ];

  async function currentMutationToken() {
    const visible = await inTransaction((transaction) => (
      createTestReviewPersistence().readSubmission(transaction, ids.submission)
    ));
    if (!visible.ok) throw new Error(visible.code);
    return projectReviewMutationToken(visible.value.queueItem);
  }

  it.each(commands)('rolls back a fresh $action whose analysis view the participant rejects', async (command) => {
    const operation = createTestReviewDecisionOperation(decisionIds, async () => 'rejected');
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
    const operation = createTestReviewDecisionOperation(decisionIds, async (transaction, subject) => {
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

describe('Workshop review submission access gate', () => {
  const reads = createDrizzleWorkshopReviewReadOperations({
    catalog: createWorkshopValidationCatalogPort(async () => snapshot.trustedCatalog.data),
    entryContent: () => ({
      read: async () => {
        throw new Error('The access gate never reads entry content');
      },
    }),
  });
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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_packages
        set first_published_at = created_at,
          deleted_at = statement_timestamp(),
          deleted_by_profile_id = owner_profile_id,
          availability_revision = 1,
          availability_updated_at = statement_timestamp(),
          updated_at = statement_timestamp()
        where package_record_id = $1
      `, [ids.packageRecord]);
    });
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

    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_validation_runs
        set submission_candidate_envelope = '{"schemaVersion":1,"data":{"poison":true}}'::jsonb
        where validation_run_id = $1
      `, [ids.run]);
    });
    await expect(readDetailAccess(reviewer))
      .resolves.toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    await expect(readAccess(reviewer)).resolves.toMatchObject({ ok: true });

    // The gate reads the live package type, so a DLC is hidden from a MOD-only reviewer.
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_packages
        set type = 'dlc', owner_profile_id = null, publisher_id = null
        where package_record_id = $1
      `, [ids.packageRecord]);
    });
    await expect(readAccess(reviewer)).resolves.toEqual({ ok: false, code: 'SUBMISSION_NOT_FOUND' });
    await expect(readAccess(admin)).resolves.toMatchObject({ ok: true });
  });
});

describe('Workshop review section reads', () => {
  const reads = createDrizzleWorkshopReviewReadOperations({
    catalog: createWorkshopValidationCatalogPort(async () => snapshot.trustedCatalog.data),
    entryContent: () => ({
      read: async () => {
        throw new Error('Section reads never read entry content');
      },
    }),
  });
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

  async function tamper(source: 'content' | 'report' | 'snapshot'): Promise<void> {
    await withReplicaFixtureWrites(database, async () => {
      if (source === 'content') {
        await database.query(`
          update workshop_validation_runs
          set submission_candidate_envelope = '{"schemaVersion":1,"data":{"poison":true}}'::jsonb
          where validation_run_id = $1
        `, [ids.run]);
      } else if (source === 'report') {
        await database.query(`
          update workshop_validation_runs
          set report_envelope = '{"schemaVersion":1,"data":{"poison":true}}'::jsonb
          where validation_run_id = $1
        `, [ids.run]);
      } else {
        await database.query(`
          update workshop_validation_snapshots
          set content_envelope = jsonb_set(
            content_envelope, '{data,draft,data,displayName}', '"tampered"'::jsonb
          ) where snapshot_id = $1
        `, [ids.snapshot]);
      }
    });
  }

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

    for (const other of tampered) await tamper(other);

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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(drift);
    });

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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_packages
        set first_published_at = created_at,
          deleted_at = statement_timestamp(),
          deleted_by_profile_id = owner_profile_id,
          availability_revision = 1,
          availability_updated_at = statement_timestamp(),
          updated_at = statement_timestamp()
        where package_record_id = $1
      `, [ids.packageRecord]);
    });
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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_packages
        set type = 'dlc', owner_profile_id = null, publisher_id = null
        where package_record_id = $1
      `, [ids.packageRecord]);
    });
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

describe('Workshop review decision submission', () => {
  const reviewerIdentity: WorkshopCallerLockedRequestIdentity<WorkshopDatabaseTransaction>
    & Pick<WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>, 'withReadOnlyActor'> = {
    async withReadOnlyActor() {
      throw new Error('These decisions never point into a Regex/script body');
    },
    async withCallerLockedMutationActor(_request, mutation) {
      const decision = await inTransaction(transaction => mutation(reviewer, transaction));
      if (decision.status === 'rollback') throw decision.error;
      return { actor: reviewer, created: false, lookupKeyRotated: false, result: decision.value };
    },
  };

  async function submit(
    action: Readonly<{ action: 'approve'; note: string | null }>
      | Readonly<{ action: 'reject'; reason: string; feedback: [] }>,
    start: CommittedPublicationWorkflowStarter,
  ) {
    const operation = createTestReviewDecisionOperation([
      ids.decision,
      ids.decisionAudit,
      ids.publication,
      ids.plannedRelease,
      ids.initialAttempt,
    ]);
    const visible = await inTransaction((transaction) => (
      operation.persistence.readSubmission(transaction, ids.submission)
    ));
    if (!visible.ok) throw new Error(visible.code);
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
        mutationToken: projectReviewMutationToken(visible.value.queueItem),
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
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        insert into workshop_publisher_profiles (
          profile_id, discord_subject_key, publisher_id,
          last_known_username, last_known_display_name, public_display_name
        ) values ($1, $2, $3, 'moxuan', '墨轩', '墨轩')
      `, [secondReviewerId, `dsk_v1_${'d'.repeat(64)}`, secondReviewerPublisherId]);
    });
  });

  async function deskReviewers() {
    const queue = await inTransaction((transaction) => createTestReviewPersistence().listQueue(
      transaction,
      { ...queueReadQuery, allowedPackageTypes: ['mod'] },
    ));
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
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_review_presence set last_seen_at = now() - interval '3 minutes'
    `));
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
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_package_version_workflows set status = 'approved' where work_item_id = $1
    `, [ids.workItem]));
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
    const queue = await inTransaction((transaction) => createTestReviewPersistence().listQueue(
      transaction,
      { ...queueReadQuery, allowedPackageTypes: ['mod'] },
    ));
    expect(queue).toMatchObject({ ok: true, value: { lanes: { waiting: 1 } } });
    await expect(count(['mod', 'dlc'])).resolves.toBe(1);
    await expect(count(['mod'])).resolves.toBe(1);
    await expect(count(['dlc'])).resolves.toBe(0);
    await expect(count([])).resolves.toBe(0);
    await expect(count(['mod'], 0)).resolves.toBe(0);
  });

  it('leaves out a decided submission and a deleted package', async () => {
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_package_version_workflows set status = 'approved' where work_item_id = $1
    `, [ids.workItem]));
    await expect(count(['mod'])).resolves.toBe(0);

    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_package_version_workflows set status = 'awaiting_review' where work_item_id = $1
      `, [ids.workItem]);
      await database.query(`
        update workshop_packages
        set first_published_at = created_at,
          deleted_at = statement_timestamp(),
          deleted_by_profile_id = owner_profile_id,
          availability_revision = 1,
          availability_updated_at = statement_timestamp(),
          updated_at = statement_timestamp()
        where package_record_id = $1
      `, [ids.packageRecord]);
    });
    await expect(count(['mod'])).resolves.toBe(0);
  });
});
