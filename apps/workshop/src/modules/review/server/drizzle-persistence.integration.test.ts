import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { reviewFeedbackSchemaV1 } from '@/modules/content/domain';
import { releasePublicationInputCodec } from '@/modules/review/domain';
import { trustedCatalogSnapshotCodec } from '@/modules/resolution/domain';
import { PUBLICATION_BUILD_PROFILE_V1 } from '@/modules/publication/domain';
import {
  projectValidationSnapshotToSubmissionContent,
  validationSnapshotDataSchemaV1,
} from '@/modules/validation/domain';
import {
  createStaticWorkshopValidationCatalogPort,
  encodeSubmissionContent,
  encodeSubmissionReviewQueueSummary,
  encodeValidationSnapshot,
  encodeValidationExecutionReport,
} from '@/modules/validation/server';
import * as workshopSchema from '@/platform/database/schema';
import type { WorkshopDatabase } from '@/platform/database/server';
import {
  createReviewTestSnapshot as createValidValidationSnapshot,
} from './test-fixtures';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import {
  encodePublicationBuildPlan,
  encodeReviewDecisionDetails,
  encodeReviewFeedback,
  hashPersistedReviewEnvelope,
} from './canonical';
import { createWorkshopApprovalPublicationPlanFactory } from './approval-publication';
import { createDrizzleWorkshopReviewPersistence } from './drizzle-persistence';
import { createWorkshopLegacyPublicationRetryConfiguration } from './legacy-publication';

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
  claim1: '019b1022-8a8e-7a86-96e8-3d458ac3720a',
  claim2: '019b1022-8a8e-7a86-96e8-3d458ac3720b',
  claimAudit1: '019b1022-8a8e-7a86-96e8-3d458ac3720c',
  claimAudit2: '019b1022-8a8e-7a86-96e8-3d458ac3720d',
  releaseAudit: '019b1022-8a8e-7a86-96e8-3d458ac3720e',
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
} as const;

const ownerPublisherId = `pub_v1_${'a'.repeat(32)}`;
const reviewerPublisherId = `pub_v1_${'b'.repeat(32)}`;
const packageId = `mod:${ownerPublisherId}.snow`;
const rulesetVersion = 'review-adapter-v1';
const rulesetManifestHash = 'b'.repeat(64);
const previewPublicOrigin = 'https://workshop-preview.public.blob.example.test';
const previewPublicStoreIdentity = 'workshop-preview-blob-public';

const reviewer: WorkshopActor = {
  profileId: ids.reviewer,
  publisherId: reviewerPublisherId,
  status: 'active',
  roles: ['moderator'],
};

const snapshot = validationSnapshotDataSchemaV1.parse({
  ...createValidValidationSnapshot(),
  packageRecordId: ids.packageRecord,
  packageId,
  workItemId: ids.workItem,
  draftId: ids.draft,
  revision: 0,
  sourceDraftHash: 'c'.repeat(64),
});
const encodedSnapshot = encodeValidationSnapshot(snapshot);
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
const encodedContent = encodeSubmissionContent(content);
const encodedQueueSummary = encodeSubmissionReviewQueueSummary(content);
const report = {
  validationRunId: ids.run,
  snapshotId: ids.snapshot,
  draftId: ids.draft,
  revision: 0,
  sourceDraftHash: 'c'.repeat(64),
  snapshotHash,
  catalogHash: snapshot.catalogHash,
  rulesetVersion,
  rulesetManifestHash,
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
  buildProfile: PUBLICATION_BUILD_PROFILE_V1,
});

let testDatabase: WorkshopPGliteTestDatabase;
let database: PGlite;

async function seedAwaitingSubmission(): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values
        ($1, $2, $3, 'owner', 'Owner'),
        ($4, $5, $6, 'reviewer', 'Reviewer')
    `, [
      ids.owner,
      `dsk_v1_${'a'.repeat(64)}`,
      ownerPublisherId,
      ids.reviewer,
      `dsk_v1_${'b'.repeat(64)}`,
      reviewerPublisherId,
    ]);
    await database.query(
      'insert into workshop_profile_usage (profile_id) values ($1), ($2)',
      [ids.owner, ids.reviewer],
    );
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
        validation_run_id, snapshot_id, package_record_id, work_item_id,
        draft_id, revision, snapshot_hash, ruleset_version,
        ruleset_manifest_hash, status, workflow_run_id, claim_token, claim_generation,
        attempt_count, claim_acquired_at, report_envelope, report_hash,
        error_count, warning_count, info_count, submission_candidate_envelope,
        submission_content_hash, submission_payload_bytes, created_by_profile_id,
        started_at, completed_at
      ) values (
        $1, $2, $3, $4, $5, 0, $6, $7, $8, 'completed',
        'review-queue-fixture', $9, 1, 1, now(), $10::jsonb, $11,
        0, 0, 0, $12::jsonb, $13, $14, $15,
        now(), now()
      )
    `, [
      ids.run,
      ids.snapshot,
      ids.packageRecord,
      ids.workItem,
      ids.draft,
      snapshotHash,
      rulesetVersion,
      rulesetManifestHash,
      ids.claim1,
      JSON.stringify(encodedReport.envelope),
      encodedReport.reportHash,
      JSON.stringify(encodedContent.envelope),
      encodedContent.contentHash,
      encodedContent.payloadBytes,
      ids.owner,
    ]);
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id, draft_id,
        revision, snapshot_id, snapshot_hash, validation_run_id,
        ruleset_version, ruleset_manifest_hash, report_hash, content_envelope,
        content_hash, payload_bytes, review_queue_summary_envelope, version,
        submitted_by_profile_id, submitted_at
      ) values (
        $1, $2, $3, $4, $5, 0, $6, $7, $8, $9, $10, $11, $12::jsonb,
        $13, $14, $15::jsonb, $16, $17, '2026-07-19T00:00:00Z'
      )
    `, [
      ids.submission,
      ids.packageRecord,
      packageId,
      ids.workItem,
      ids.draft,
      ids.snapshot,
      snapshotHash,
      ids.run,
      rulesetVersion,
      rulesetManifestHash,
      encodedReport.reportHash,
      JSON.stringify(encodedContent.envelope),
      encodedContent.contentHash,
      encodedContent.payloadBytes,
      JSON.stringify(encodedQueueSummary.envelope),
      content.package.version,
      ids.owner,
    ]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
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

type QueryLogEntry = Readonly<{ query: string; params: readonly unknown[] }>;

function inLoggedTransaction<Result>(
  entries: QueryLogEntry[],
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  const loggedDatabase = drizzle(database, {
    schema: workshopSchema,
    logger: {
      logQuery(query, params) {
        entries.push({ query, params: [...params] });
      },
    },
  });
  return (loggedDatabase as unknown as WorkshopDatabase).transaction(operation);
}

async function persistApproval() {
  const persistence = createDrizzleWorkshopReviewPersistence();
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
        rulesetManifestHash: lineage.rulesetManifestHash,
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

async function seedInheritedReleaseAssetWithAdditiveBuildPlan() {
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
    normalizerVersion: 'sharp-static-webp-v1' as const,
    width: 64,
    height: 64,
    byteLength: 4_096,
  };
  const inheritedSnapshot = validationSnapshotDataSchemaV1.parse({
    ...snapshot,
    sourceDraftHash,
    baseRelease: {
      releaseId: ids.plannedRelease,
      version: baseVersion,
    },
    draft: draftEnvelope,
    assetSources: { [assetId]: inheritedSource },
  });
  const encodedInheritedSnapshot = encodeValidationSnapshot(inheritedSnapshot);
  const inheritedProjection = projectValidationSnapshotToSubmissionContent(
    inheritedSnapshot,
  );
  if (!inheritedProjection.success) {
    throw new TypeError('Expected valid inherited submission content');
  }
  const encodedInheritedContent = encodeSubmissionContent(inheritedProjection.data);
  const encodedInheritedQueueSummary = encodeSubmissionReviewQueueSummary(
    inheritedProjection.data,
  );
  const inheritedReport = {
    ...report,
    sourceDraftHash,
    snapshotHash: encodedInheritedSnapshot.snapshotHash,
    catalogHash: inheritedSnapshot.catalogHash,
  };
  const encodedInheritedReport = encodeValidationExecutionReport(inheritedReport);

  const releaseBuildPlan = approvalPublicationPlan.createPlan({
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
      rulesetManifestHash,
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
  const assetPathname = [
    'packages',
    ids.packageRecord,
    'releases',
    baseVersion,
    'assets',
    `${assetSha256}.webp`,
  ].join('/');
  const assetUrl = `${previewPublicOrigin}/${assetPathname}`;

  await database.exec('set session_replication_role = replica');
  try {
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
      set snapshot_hash = $1, report_envelope = $2::jsonb, report_hash = $3,
        submission_candidate_envelope = $4::jsonb,
        submission_content_hash = $5, submission_payload_bytes = $6
      where validation_run_id = $7
    `, [
      encodedInheritedSnapshot.snapshotHash,
      JSON.stringify(encodedInheritedReport.envelope),
      encodedInheritedReport.reportHash,
      JSON.stringify(encodedInheritedContent.envelope),
      encodedInheritedContent.contentHash,
      encodedInheritedContent.payloadBytes,
      ids.run,
    ]);
    await database.query(`
      update workshop_submissions
      set snapshot_hash = $1, report_hash = $2, content_envelope = $3::jsonb,
        content_hash = $4, payload_bytes = $5,
        review_queue_summary_envelope = $6::jsonb, version = '1.0.1'
      where submission_id = $7
    `, [
      encodedInheritedSnapshot.snapshotHash,
      encodedInheritedReport.reportHash,
      JSON.stringify(encodedInheritedContent.envelope),
      encodedInheritedContent.contentHash,
      encodedInheritedContent.payloadBytes,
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
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, approval_decision_id,
        submission_id, package_record_id, work_item_id, snapshot_id, snapshot_hash,
        validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, display_name, summary, environment,
        build_plan_envelope, build_plan_hash, build_envelope, build_hash,
        build_profile_hash, authoring_snapshot_hash, manifest_envelope, manifest_hash,
        manifest_byte_length, signature_algorithm, signing_key_id, trust_domain,
        artifact_object_id, artifact_store_identity, artifact_pathname, artifact_url,
        artifact_download_url, artifact_etag, artifact_sha256, artifact_byte_length,
        artifact_content_type, published_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
        $16, 'Snow', 'Inherited release fixture.', 'preview', $17::jsonb, $18,
        '{"schemaVersion":1,"data":{}}'::jsonb, $19, $20, $21,
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb, $22, 1,
        'Ed25519', 'preview-review-key', 'preview', $23, $24, $25, $26, $27,
        'artifact-etag', $28, 1, 'application/vnd.daoyuan.dymod+zip',
        '2026-07-18T00:00:00Z'
      )
    `, [
      ids.plannedRelease,
      ids.publication,
      ids.releaseBuild,
      ids.decision,
      ids.submission,
      ids.packageRecord,
      ids.workItem,
      ids.snapshot,
      encodedInheritedSnapshot.snapshotHash,
      ids.run,
      rulesetVersion,
      rulesetManifestHash,
      encodedInheritedReport.reportHash,
      encodedInheritedContent.contentHash,
      packageId,
      baseVersion,
      JSON.stringify(additiveBuildPlanEnvelope),
      hashPersistedReviewEnvelope(additiveBuildPlanEnvelope),
      '1'.repeat(64),
      '2'.repeat(64),
      '3'.repeat(64),
      '4'.repeat(64),
      ids.releaseArtifact,
      previewPublicStoreIdentity,
      `packages/${ids.packageRecord}/releases/${baseVersion}/artifact.dymod`,
      `${previewPublicOrigin}/artifact.dymod`,
      `${previewPublicOrigin}/artifact.dymod?download=1`,
      '5'.repeat(64),
    ]);
    await database.query(`
      insert into workshop_package_release_assets (
        release_id, package_record_id, asset_id, object_id, label, virtual_path,
        blob_id, sha256, normalizer_version, mime_type, width, height, byte_length,
        blur_data_url, store_identity, pathname, url, download_url, etag
      ) values (
        $1, $2, $3, $4, 'Snow image', 'assets/snow.webp', $5, $6,
        'sharp-static-webp-v1', 'image/webp', 64, 64, 4096,
        'data:image/webp;base64,AAAA', $7, $8, $9, $10, 'snow-etag'
      )
    `, [
      ids.plannedRelease,
      ids.packageRecord,
      ids.releaseAsset,
      ids.releaseAssetObject,
      assetBlobId,
      assetSha256,
      previewPublicStoreIdentity,
      assetPathname,
      assetUrl,
      `${assetUrl}?download=1`,
    ]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }

  return { assetId, assetUrl, inheritedSource };
}

async function setApprovedPublicationState(
  workflowStatus: 'approved' | 'publishing' | 'publish_failed' | 'published',
  publicationStatus: 'pending' | 'running' | 'failed' | 'succeeded',
): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    if (publicationStatus === 'pending') {
      await database.query(`
        update workshop_publication_attempts
        set status = 'pending', workflow_run_id = null, generation = null,
          lease_acquired_at = null, lease_renewed_at = null,
          lease_expires_at = null, failure_envelope = null, failure_hash = null,
          started_at = null, finished_at = null, updated_at = statement_timestamp()
        where attempt_id = $1
      `, [ids.initialAttempt]);
    } else if (publicationStatus === 'failed') {
      await database.query(`
        update workshop_publication_attempts
        set status = 'failed', workflow_run_id = null, generation = null,
          lease_acquired_at = null, lease_renewed_at = null,
          lease_expires_at = null, started_at = null,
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
          workflow_run_id = 'review-integration-run-v1', generation = 1,
          lease_acquired_at = statement_timestamp(),
          lease_renewed_at = statement_timestamp(),
          lease_expires_at = statement_timestamp() + interval '5 minutes',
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
        lease_generation = case when $1 in ('running', 'succeeded') then 1 else 0 end,
        active_attempt_id = case when $1 = 'running' then $3::uuid else null end,
        active_workflow_run_id = case when $1 = 'running'
          then 'review-integration-run-v1' else null end,
        lease_acquired_at = case when $1 = 'running' then statement_timestamp() else null end,
        lease_renewed_at = case when $1 = 'running' then statement_timestamp() else null end,
        lease_expires_at = case when $1 = 'running'
          then statement_timestamp() + interval '5 minutes' else null end,
        object_plan_count = case when $1 = 'succeeded' then 1 else null end,
        object_plan_hash = case when $1 = 'succeeded' then $4 else null end,
        object_plan_sealed_at = case when $1 = 'succeeded'
          then statement_timestamp() else null end,
        updated_at = statement_timestamp()
      where release_publication_id = $2
    `, [publicationStatus, ids.publication, ids.initialAttempt, 'e'.repeat(64)]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

describe('Drizzle Workshop review persistence', () => {
  it('keeps queue reads bounded while full content poison fails only detail', async () => {
    const persistence = createDrizzleWorkshopReviewPersistence();
    const queries: QueryLogEntry[] = [];
    const queue = await inLoggedTransaction(
      queries,
      (transaction) => persistence.listQueue(transaction, {
        packageType: 'all',
        cursor: null,
        limit: 30,
        allowedPackageTypes: ['mod'],
      }),
    );
    expect(queue).toMatchObject({ ok: true, value: { items: [{ submissionId: ids.submission }] } });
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
      update workshop_submissions
      set content_envelope = jsonb_build_object(
          'schemaVersion', 1,
          'data', jsonb_build_object('poison', repeat('x', 2 * 1024 * 1024))
        ),
        content_hash = $1,
        payload_bytes = 2 * 1024 * 1024
      where submission_id = $2
    `, ['f'.repeat(64), ids.submission]);
    await database.exec('set session_replication_role = origin');
    const poisonedQueue = await inTransaction((transaction) => persistence.listQueue(
      transaction,
      { packageType: 'all', cursor: null, limit: 30, allowedPackageTypes: ['mod'] },
    ));
    const poisonedDetail = await inTransaction((transaction) => persistence.readSubmission(
      transaction,
      ids.submission,
    ));
    expect(poisonedQueue).toMatchObject({
      ok: true,
      value: {
        items: [{
          submissionId: ids.submission,
          displayName: content.package.displayName,
          contentHash: 'f'.repeat(64),
        }],
      },
    });
    expect(poisonedDetail).toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it('enforces the immutable queue summary byte and schema boundary in PostgreSQL', async () => {
    await database.exec('set session_replication_role = replica');
    try {
      await expect(database.query(`
        update workshop_submissions
        set review_queue_summary_envelope = jsonb_build_object(
          'schemaVersion', 1,
          'data', jsonb_build_object(
            'packageId', package_id,
            'packageType', 'mod',
            'version', version,
            'displayName', repeat('x', 1025)
          )
        )
        where submission_id = $1
      `, [ids.submission])).rejects.toThrow(
        'workshop_submissions_review_queue_summary',
      );
    } finally {
      await database.exec('set session_replication_role = origin');
    }

    await expect(database.query(`
      update workshop_submissions
      set review_queue_summary_envelope = review_queue_summary_envelope
      where submission_id = $1
    `, [ids.submission])).rejects.toThrow('Workshop submissions are immutable');
  });

  it('uses the exact PostgreSQL timestamp in queue keyset cursors', async () => {
    const persistence = createDrizzleWorkshopReviewPersistence();
    await database.exec('set session_replication_role = replica');
    try {
      await database.query(`
        update workshop_submissions
        set submitted_at = '2026-07-19T00:00:00.001200Z'
        where submission_id = $1
      `, [ids.submission]);
    } finally {
      await database.exec('set session_replication_role = origin');
    }

    const firstPage = await inTransaction((transaction) => persistence.listQueue(
      transaction,
      { packageType: 'all', cursor: null, limit: 30, allowedPackageTypes: ['mod'] },
    ));
    expect(firstPage).toMatchObject({
      ok: true,
      value: { items: [{ submittedAt: '2026-07-19T00:00:00.001200Z' }] },
    });

    const queries: QueryLogEntry[] = [];
    const nextPage = await inLoggedTransaction(
      queries,
      (transaction) => persistence.listQueue(transaction, {
        packageType: 'all',
        cursor: {
          submittedAt: '2026-07-19T00:00:00.001500Z',
          submissionId: ids.submission,
        },
        limit: 30,
        allowedPackageTypes: ['mod'],
      }),
    );
    expect(nextPage).toMatchObject({
      ok: true,
      value: { items: [{ submissionId: ids.submission }] },
    });

    const queueQuery = queries.find(({ query }) =>
      query.includes('"workshop_submissions"."review_queue_summary_envelope"'));
    expect(queueQuery).toBeDefined();
    if (!queueQuery) return;
    await database.exec('set enable_seqscan = off');
    const fullQueryExplain = await database.query(
      `explain (format json) ${queueQuery.query}`,
      [...queueQuery.params],
    );
    expect(JSON.stringify(fullQueryExplain.rows)).not.toContain(
      '"Node Type":"Seq Scan","Parent Relationship":"Inner",'
      + '"Parallel Aware":false,"Async Capable":false,'
      + '"Relation Name":"workshop_submissions"',
    );

    const keysetExplain = await database.query(`
      explain (format json)
      select submission_id
      from workshop_submissions
      where submitted_at < $1::timestamptz
        or (submitted_at = $1::timestamptz and submission_id < $2::uuid)
      order by submitted_at desc, submission_id desc
      limit 31
    `, ['2026-07-19T00:00:00.001500Z', ids.submission]);
    expect(JSON.stringify(keysetExplain.rows)).toContain(
      'workshop_submissions_review_queue_keyset_idx',
    );

    await expect(inTransaction((transaction) => persistence.listQueue(
      transaction,
      {
        packageType: 'dlc',
        cursor: null,
        limit: 30,
        allowedPackageTypes: ['mod'],
      },
    ))).resolves.toEqual({ ok: false, code: 'REVIEW_FORBIDDEN' });
  });

  it('audits claim renewal/release and rejects an old claim fence', async () => {
    const persistence = createDrizzleWorkshopReviewPersistence();
    const first = await inTransaction((transaction) => persistence.acquireClaim(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      expectedSnapshotHash: snapshotHash,
      claimId: ids.claim1,
      auditEventId: ids.claimAudit1,
    }));
    expect(first).toMatchObject({
      ok: true,
      value: { advisoryClaim: { claimGeneration: 1 } },
    });
    const second = await inTransaction((transaction) => persistence.acquireClaim(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      expectedSnapshotHash: snapshotHash,
      claimId: ids.claim2,
      auditEventId: ids.claimAudit2,
    }));
    expect(second).toMatchObject({
      ok: true,
      value: { advisoryClaim: { claimGeneration: 2 } },
    });
    await expect(inTransaction((transaction) => persistence.releaseClaim(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      claimId: ids.claim1,
      claimGeneration: 1,
      auditEventId: ids.releaseAudit,
    }))).resolves.toEqual({ ok: false, code: 'REVIEW_CLAIM_CONFLICT' });
    const released = await inTransaction((transaction) => persistence.releaseClaim(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      claimId: ids.claim2,
      claimGeneration: 2,
      auditEventId: ids.releaseAudit,
    }));
    expect(released).toMatchObject({ ok: true, value: { changed: true } });
    const audits = await database.query<{ event_type: string }>(`
      select event_type from workshop_package_audit_events
      where event_id in ('${ids.claimAudit1}', '${ids.claimAudit2}', '${ids.releaseAudit}')
      order by event_type
    `);
    expect(audits.rows.map(({ event_type }) => event_type)).toEqual([
      'submission_review_claim_acquire',
      'submission_review_claim_release',
      'submission_review_claim_renew',
    ]);
  });

  it('fails closed when persisted claim lineage is corrupted', async () => {
    const persistence = createDrizzleWorkshopReviewPersistence();
    const acquired = await inTransaction((transaction) => persistence.acquireClaim(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      expectedSnapshotHash: snapshotHash,
      claimId: ids.claim1,
      auditEventId: ids.claimAudit1,
    }));
    expect(acquired).toMatchObject({ ok: true });

    await database.exec('set session_replication_role = replica');
    try {
      await database.query(`
        update workshop_submission_review_claims
        set work_item_id = $1
        where submission_id = $2
      `, [ids.draft, ids.submission]);
    } finally {
      await database.exec('set session_replication_role = origin');
    }

    const queue = await inTransaction((transaction) => persistence.listQueue(transaction, {
      packageType: 'all',
      cursor: null,
      limit: 30,
      allowedPackageTypes: ['mod'],
    }));
    const detail = await inTransaction((transaction) => persistence.readSubmission(
      transaction,
      ids.submission,
    ));
    const renewal = await inTransaction((transaction) => persistence.acquireClaim(transaction, {
      actor: reviewer,
      submissionId: ids.submission,
      expectedSnapshotHash: snapshotHash,
      claimId: ids.claim2,
      auditEventId: ids.claimAudit2,
    }));

    expect(queue).toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    expect(detail).toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    expect(renewal).toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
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
    }>(`
      select workflow.status,
        (select count(*)::int from workshop_release_publications) publication_count,
        (select count(*)::int from workshop_publication_attempts
          where reason = 'initial' and status = 'pending') initial_attempt_count,
        (select count(*)::int from workshop_package_audit_events
          where event_type = 'submission_review_approved') audit_count
      from workshop_package_version_workflows workflow
      where work_item_id = '${ids.workItem}'
    `);
    expect(state.rows).toEqual([{
      status: 'approved',
      publication_count: 1,
      initial_attempt_count: 1,
      audit_count: 1,
    }]);
    const publication = await database.query<{
      execution_schema_version: number;
      planned_release_id: string;
      schema_version: number;
      configuration: string;
      approval_catalog_schema_version: number;
      approval_card_manifest_hash: string;
      base_release_id: string | null;
      attempt_id: string;
      attempt_status: string;
      workflow_run_id: string | null;
      generation: number | null;
    }>(`
      select publication.execution_schema_version,
        publication.planned_release_id,
        (publication.input_envelope ->> 'schemaVersion')::int schema_version,
        publication.input_envelope #>> '{data,configuration}' configuration,
        (publication.input_envelope #>> '{data,approvalCatalog,schemaVersion}')::int
          approval_catalog_schema_version,
        publication.input_envelope
          #>> '{data,approvalCatalog,data,cardManifests,0,cardManifestHash}'
          approval_card_manifest_hash,
        publication.input_envelope #>> '{data,sourceLineage,baseReleaseId}' base_release_id,
        attempt.attempt_id,
        attempt.status attempt_status,
        attempt.workflow_run_id,
        attempt.generation
      from workshop_release_publications publication
      inner join workshop_publication_attempts attempt
        on attempt.release_publication_id = publication.release_publication_id
      where publication.release_publication_id = $1
    `, [ids.publication]);
    expect(publication.rows).toEqual([{
      execution_schema_version: 2,
      planned_release_id: ids.plannedRelease,
      schema_version: 2,
      configuration: 'configured',
      approval_catalog_schema_version: 2,
      approval_card_manifest_hash: snapshot.trustedCatalog.data.cardManifests[0]
        ?.cardManifestHash,
      base_release_id: null,
      attempt_id: ids.initialAttempt,
      attempt_status: 'pending',
      workflow_run_id: null,
      generation: null,
    }]);
  });

  it('reads every valid approved publication state and rejects mismatched pairs', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    const persistence = createDrizzleWorkshopReviewPersistence();
    const validStates = [
      ['approved', 'pending'],
      ['publishing', 'running'],
      ['publish_failed', 'failed'],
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

    await setApprovedPublicationState('publishing', 'failed');
    await expect(inTransaction((transaction) => persistence.readSubmission(
      transaction,
      ids.submission,
    ))).resolves.toEqual({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it('reads an approved publication with verified additive build-plan wire fields', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    const persisted = await database.query<{ input_envelope: unknown }>(`
      select input_envelope
      from workshop_release_publications
      where release_publication_id = $1
    `, [ids.publication]);
    const inputEnvelope = persisted.rows[0]?.input_envelope as {
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    const approvalCatalog = inputEnvelope.data.approvalCatalog as {
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    const extendedCatalog = {
      ...approvalCatalog,
      additiveRoot: 'preserved-on-wire',
      data: {
        ...approvalCatalog.data,
        additiveData: { capability: 'future-catalog-reader' },
      },
    };
    const extendedInputEnvelope = {
      ...inputEnvelope,
      additiveRoot: 'preserved-on-wire',
      data: {
        ...inputEnvelope.data,
        approvalCatalog: extendedCatalog,
        approvalCatalogHash: hashPersistedReviewEnvelope(extendedCatalog),
        additiveData: { capability: 'future-plan-reader' },
      },
    };
    await database.exec('set session_replication_role = replica');
    try {
      await database.query(`
        update workshop_release_publications
        set input_envelope = $1::jsonb, input_hash = $2
        where release_publication_id = $3
      `, [
        JSON.stringify(extendedInputEnvelope),
        hashPersistedReviewEnvelope(extendedInputEnvelope),
        ids.publication,
      ]);
    } finally {
      await database.exec('set session_replication_role = origin');
    }

    const persistence = createDrizzleWorkshopReviewPersistence();
    await expect(inTransaction((transaction) => persistence.readSubmission(
      transaction,
      ids.submission,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        decision: {
          outcome: 'approved',
          releasePublication: { releasePublicationId: ids.publication },
        },
      },
    });
  });

  it('reads an inherited asset with verified additive release build-plan wire fields', async () => {
    const fixture = await seedInheritedReleaseAssetWithAdditiveBuildPlan();
    const persistence = createDrizzleWorkshopReviewPersistence();

    await expect(inTransaction((transaction) => persistence.readSubmissionAsset(
      transaction,
      ids.submission,
      fixture.assetId,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        submissionId: ids.submission,
        assetId: fixture.assetId,
        source: {
          kind: fixture.inheritedSource.kind,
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

  it('lazily configures an M10 approval into one dispatchable attempt', async () => {
    await expect(persistApproval()).resolves.toMatchObject({ ok: true });
    const legacyEnvelope = releasePublicationInputCodec.encode({
      releasePublicationId: ids.publication,
      approvalDecisionId: ids.decision,
      submissionId: ids.submission,
      packageRecordId: ids.packageRecord,
      workItemId: ids.workItem,
      snapshotId: ids.snapshot,
      snapshotHash,
      validationRunId: ids.run,
      rulesetVersion,
      rulesetManifestHash,
      reportHash: encodedReport.reportHash,
      contentHash: encodedContent.contentHash,
      packageId,
      version: content.package.version,
    });
    await database.exec('set session_replication_role = replica');
    try {
      await database.query(
        'delete from workshop_publication_attempts where release_publication_id = $1',
        [ids.publication],
      );
      await database.query(`
        update workshop_release_publications
        set execution_schema_version = null, planned_release_id = null,
          input_envelope = $1::jsonb, input_hash = $2,
          updated_at = statement_timestamp()
        where release_publication_id = $3
      `, [
        JSON.stringify(legacyEnvelope),
        hashPersistedReviewEnvelope(legacyEnvelope),
        ids.publication,
      ]);
    } finally {
      await database.exec('set session_replication_role = origin');
    }

    const persistence = createDrizzleWorkshopReviewPersistence();
    await expect(inTransaction((transaction) => persistence.readSubmission(
      transaction,
      ids.submission,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        decision: {
          outcome: 'approved',
          releasePublication: {
            releasePublicationId: ids.publication,
            status: 'pending',
          },
        },
      },
    });

    const recovery = createWorkshopLegacyPublicationRetryConfiguration({
      catalog: createStaticWorkshopValidationCatalogPort(
        snapshot.trustedCatalog.data,
      ),
      approvalPublicationPlan,
      generatePlannedReleaseId: () => ids.plannedRelease,
      now: () => '2026-07-19T00:02:00.000Z',
    });
    const first = await inTransaction((transaction) => recovery.configureForRetry({
      actor: reviewer,
      transaction,
      releasePublicationId: ids.publication,
      clientRequestId: ids.initialAttempt,
    }));
    expect(first).toEqual({
      status: 'handled',
      changed: true,
      preparation: { status: 'ready' },
    });
    const replay = await inTransaction((transaction) => recovery.configureForRetry({
      actor: reviewer,
      transaction,
      releasePublicationId: ids.publication,
      clientRequestId: ids.initialAttempt,
    }));
    expect(replay).toEqual({
      status: 'handled',
      changed: false,
      preparation: { status: 'ready' },
    });

    const configured = await database.query<{
      execution_schema_version: number;
      planned_release_id: string;
      configuration: string;
      frozen_at: string;
      approval_catalog_hash: string;
      attempt_id: string;
      attempt_reason: string;
      attempt_status: string;
      attempt_count: number;
    }>(`
      select publication.execution_schema_version,
        publication.planned_release_id,
        publication.input_envelope #>> '{data,configuration}' configuration,
        publication.input_envelope #>> '{data,frozenAt}' frozen_at,
        publication.input_envelope #>> '{data,approvalCatalogHash}' approval_catalog_hash,
        attempt.attempt_id,
        attempt.reason attempt_reason,
        attempt.status attempt_status,
        (select count(*)::int from workshop_publication_attempts
          where release_publication_id = publication.release_publication_id) attempt_count
      from workshop_release_publications publication
      join workshop_publication_attempts attempt
        on attempt.release_publication_id = publication.release_publication_id
      where publication.release_publication_id = $1
    `, [ids.publication]);
    expect(configured.rows).toEqual([{
      execution_schema_version: 2,
      planned_release_id: ids.plannedRelease,
      configuration: 'configured',
      frozen_at: '2026-07-19T00:02:00.000Z',
      approval_catalog_hash: snapshot.catalogHash,
      attempt_id: ids.initialAttempt,
      attempt_reason: 'initial',
      attempt_status: 'pending',
      attempt_count: 1,
    }]);
  });

  it('atomically persists rejection feedback without a publication', async () => {
    const persistence = createDrizzleWorkshopReviewPersistence();
    const decision = await inTransaction(async (transaction) => {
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
    expect(decision).toMatchObject({
      ok: true,
      value: { outcome: 'rejected', feedback: [{ feedbackId: ids.feedback }] },
    });
    const state = await database.query<{
      status: string;
      completed: boolean;
      feedback_count: number;
      publication_count: number;
    }>(`
      select workflow.status, workflow.completed_at is not null completed,
        (select count(*)::int from workshop_review_feedback) feedback_count,
        (select count(*)::int from workshop_release_publications) publication_count
      from workshop_package_version_workflows workflow
      where work_item_id = '${ids.workItem}'
    `);
    expect(state.rows).toEqual([{
      status: 'rejected',
      completed: true,
      feedback_count: 1,
      publication_count: 0,
    }]);
  });
});
