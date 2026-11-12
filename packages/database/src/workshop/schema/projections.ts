import { getTableColumns, sql } from 'drizzle-orm';
import { pgView } from 'drizzle-orm/pg-core';

import { workshopPackageVersionWorkflows } from './authoring';
import { workshopPackages } from './packages';
import {
  workshopPackageReleaseAssets,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleases,
  workshopPublicationAttempts,
  workshopPublicationBuilds,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
} from './publication';
import { workshopRegistryHeads, workshopRegistryObjects, workshopRegistrySnapshots } from './registry';
import {
  workshopSubmissions,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from './validation';

/**
 * Read-only projections reconstruct normalized lineage for the few consumers
 * that need more than the owning row. They are deliberately non-materialized:
 * no derived lineage becomes another writable fact.
 */
export const workshopValidationRunLineage = pgView(
  'workshop_validation_run_lineage',
).as((query) => query.select({
  ...getTableColumns(workshopValidationRuns),
  packageRecordId: workshopValidationSnapshots.packageRecordId,
  workItemId: workshopValidationSnapshots.workItemId,
  draftId: workshopValidationSnapshots.draftId,
  revision: workshopValidationSnapshots.revision,
  snapshotHash: sql<string>`${workshopValidationSnapshots.snapshotHash}`
    .as('validation_snapshot_hash'),
}).from(workshopValidationRuns).innerJoin(
  workshopValidationSnapshots,
  sql`${workshopValidationSnapshots.snapshotId} = ${workshopValidationRuns.snapshotId}`,
));

export const workshopSubmissionLineage = pgView(
  'workshop_submission_lineage',
).as((query) => query.select({
  ...getTableColumns(workshopSubmissions),
  draftId: workshopValidationSnapshots.draftId,
  revision: workshopValidationSnapshots.revision,
  snapshotId: workshopValidationRuns.snapshotId,
  snapshotHash: workshopValidationSnapshots.snapshotHash,
  rulesetVersion: workshopValidationRuns.rulesetVersion,
  reportHash: workshopValidationRuns.reportHash,
  reportEnvelope: workshopValidationRuns.reportEnvelope,
  validationStatus: workshopValidationRuns.status,
  contentEnvelope: workshopValidationRuns.submissionCandidateEnvelope,
  payloadBytes: workshopValidationRuns.submissionPayloadBytes,
}).from(workshopSubmissions).innerJoin(
  workshopValidationRuns,
  sql`${workshopValidationRuns.validationRunId}
    = ${workshopSubmissions.validationRunId}`,
).innerJoin(
  workshopValidationSnapshots,
  sql`${workshopValidationSnapshots.snapshotId} = ${workshopValidationRuns.snapshotId}`,
));

const {
  objectPlanCount,
  objectPlanHash,
  objectPlanSealedAt,
  createdAt,
  updatedAt,
  ...publicationFenceColumns
} = getTableColumns(workshopReleasePublications);

export const workshopReleasePublicationLineage = pgView(
  'workshop_release_publication_lineage',
).as((query) => query.select({
  ...publicationFenceColumns,
  activeWorkflowRunId: sql<string | null>`${workshopPublicationAttempts.workflowRunId}`
    .as('active_workflow_run_id'),
  leaseAcquiredAt: workshopPublicationAttempts.leaseAcquiredAt,
  leaseRenewedAt: workshopPublicationAttempts.leaseRenewedAt,
  leaseExpiresAt: workshopPublicationAttempts.leaseExpiresAt,
  objectPlanCount,
  objectPlanHash,
  objectPlanSealedAt,
  createdAt,
  updatedAt,
  workItemId: workshopSubmissions.workItemId,
  snapshotId: workshopValidationRuns.snapshotId,
  snapshotHash: workshopValidationSnapshots.snapshotHash,
  validationRunId: workshopSubmissions.validationRunId,
  rulesetVersion: workshopValidationRuns.rulesetVersion,
  reportHash: workshopValidationRuns.reportHash,
  contentHash: workshopSubmissions.contentHash,
  packageId: workshopSubmissions.packageId,
  baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
}).from(workshopReleasePublications).innerJoin(
  workshopSubmissions,
  sql`${workshopSubmissions.submissionId}
    = ${workshopReleasePublications.submissionId}`,
).innerJoin(
  workshopValidationRuns,
  sql`${workshopValidationRuns.validationRunId}
    = ${workshopSubmissions.validationRunId}`,
).innerJoin(
  workshopValidationSnapshots,
  sql`${workshopValidationSnapshots.snapshotId} = ${workshopValidationRuns.snapshotId}`,
).innerJoin(
  workshopPackageVersionWorkflows,
  sql`${workshopPackageVersionWorkflows.workItemId} = ${workshopSubmissions.workItemId}`,
).leftJoin(
  workshopPublicationAttempts,
  sql`${workshopPublicationAttempts.releasePublicationId}
      = ${workshopReleasePublications.releasePublicationId}
    and ${workshopPublicationAttempts.attemptId} = ${workshopReleasePublications.activeAttemptId}
    and ${workshopPublicationAttempts.generation} = ${workshopReleasePublications.leaseGeneration}
    and ${workshopPublicationAttempts.status} = 'running'`,
));

export const workshopReleasePublicationObjectLineage = pgView(
  'workshop_release_publication_object_lineage',
).as((query) => query.select({
  ...getTableColumns(workshopReleasePublicationObjects),
  packageId: workshopPackages.packageId,
}).from(workshopReleasePublicationObjects).innerJoin(
  workshopPackages,
  sql`${workshopPackages.packageRecordId}
    = ${workshopReleasePublicationObjects.packageRecordId}`,
));

export const workshopPackageReleaseLineage = pgView(
  'workshop_package_release_lineage',
).as((query) => query.select({
  ...getTableColumns(workshopPackageReleases),
  approvalDecisionId: workshopReleasePublications.approvalDecisionId,
  submissionId: workshopReleasePublications.submissionId,
  workItemId: workshopSubmissions.workItemId,
  snapshotId: workshopValidationRuns.snapshotId,
  snapshotHash: sql<string>`${workshopValidationSnapshots.snapshotHash}`
    .as('validation_snapshot_hash'),
  validationRunId: workshopSubmissions.validationRunId,
  rulesetVersion: workshopValidationRuns.rulesetVersion,
  reportHash: workshopValidationRuns.reportHash,
  packageId: workshopPackages.packageId,
  buildPlanEnvelope: workshopReleasePublications.inputEnvelope,
  buildPlanHash: workshopReleasePublications.inputHash,
  buildEnvelope: workshopPublicationBuilds.buildEnvelope,
  buildHash: workshopPublicationBuilds.buildHash,
  buildProfileHash: workshopPublicationBuilds.buildProfileHash,
  authoringSnapshotHash: sql<string>`
    ${workshopPackageReleaseAuthoringSnapshots.snapshotHash}
  `.as('authoring_snapshot_hash'),
  artifactStore: workshopReleasePublicationObjects.store,
  artifactStoreIdentity: workshopReleasePublicationObjects.storeIdentity,
  artifactPathname: workshopReleasePublicationObjects.pathname,
  artifactUrl: sql<string>`${workshopReleasePublicationObjects.url}`.as('artifact_url'),
  artifactDownloadUrl: sql<string>`${workshopReleasePublicationObjects.downloadUrl}`
    .as('artifact_download_url'),
  artifactEtag: sql<string>`${workshopReleasePublicationObjects.etag}`.as('artifact_etag'),
  artifactSha256: sql<string>`${workshopReleasePublicationObjects.sha256}`
    .as('artifact_sha256'),
  artifactByteLength: sql<number>`${workshopReleasePublicationObjects.byteLength}`
    .mapWith(workshopReleasePublicationObjects.byteLength)
    .as('artifact_byte_length'),
  artifactContentType: sql<string>`${workshopReleasePublicationObjects.contentType}`
    .as('artifact_content_type'),
}).from(workshopPackageReleases).innerJoin(
  workshopReleasePublications,
  sql`${workshopReleasePublications.releasePublicationId}
    = ${workshopPackageReleases.releasePublicationId}`,
).innerJoin(
  workshopSubmissions,
  sql`${workshopSubmissions.submissionId}
    = ${workshopReleasePublications.submissionId}`,
).innerJoin(
  workshopValidationRuns,
  sql`${workshopValidationRuns.validationRunId}
    = ${workshopSubmissions.validationRunId}`,
).innerJoin(
  workshopValidationSnapshots,
  sql`${workshopValidationSnapshots.snapshotId} = ${workshopValidationRuns.snapshotId}`,
).innerJoin(
  workshopPublicationBuilds,
  sql`${workshopPublicationBuilds.buildId} = ${workshopPackageReleases.buildId}`,
).innerJoin(
  workshopReleasePublicationObjects,
  sql`${workshopReleasePublicationObjects.objectId}
    = ${workshopPackageReleases.artifactObjectId}`,
).innerJoin(
  workshopPackageReleaseAuthoringSnapshots,
  sql`${workshopPackageReleaseAuthoringSnapshots.releaseId}
    = ${workshopPackageReleases.releaseId}`,
).innerJoin(
  workshopPackages,
  sql`${workshopPackages.packageRecordId} = ${workshopPackageReleases.packageRecordId}`,
));

export const workshopPackageReleaseAssetLineage = pgView(
  'workshop_package_release_asset_lineage',
).as((query) => query.select({
  ...getTableColumns(workshopPackageReleaseAssets),
  blobId: sql<string>`${workshopReleasePublicationObjects.blobId}`.as('blob_id'),
  sha256: sql<string>`${workshopReleasePublicationObjects.sha256}`.as('sha256'),
  normalizerVersion: sql<string>`${workshopReleasePublicationObjects.normalizerVersion}`
    .as('normalizer_version'),
  mimeType: workshopReleasePublicationObjects.mimeType,
  width: sql<number>`${workshopReleasePublicationObjects.width}`.as('width'),
  height: sql<number>`${workshopReleasePublicationObjects.height}`.as('height'),
  byteLength: sql<number>`${workshopReleasePublicationObjects.byteLength}`
    .mapWith(workshopReleasePublicationObjects.byteLength)
    .as('byte_length'),
  blurDataUrl: sql<string>`${workshopReleasePublicationObjects.blurDataUrl}`
    .as('blur_data_url'),
  storeIdentity: workshopReleasePublicationObjects.storeIdentity,
  pathname: workshopReleasePublicationObjects.pathname,
  url: sql<string>`${workshopReleasePublicationObjects.url}`.as('url'),
  downloadUrl: sql<string>`${workshopReleasePublicationObjects.downloadUrl}`
    .as('download_url'),
  etag: sql<string>`${workshopReleasePublicationObjects.etag}`.as('etag'),
}).from(workshopPackageReleaseAssets).innerJoin(
  workshopReleasePublicationObjects,
  sql`${workshopReleasePublicationObjects.objectId}
    = ${workshopPackageReleaseAssets.objectId}`,
));

export const workshopRegistryHeadProjection = pgView(
  'workshop_registry_head_projection',
).as((query) => query.select({
  ...getTableColumns(workshopRegistryHeads),
  environment: workshopRegistrySnapshots.environment,
  generation: workshopRegistrySnapshots.generation,
  indexPathname: sql<string>`${workshopRegistryObjects.pathname}`.as('index_pathname'),
  indexSha256: sql<string>`${workshopRegistryObjects.canonicalSha256}`.as('index_sha256'),
  descriptorHash: workshopRegistrySnapshots.descriptorHash,
  currentEtag: workshopRegistrySnapshots.publishedPointerEtag,
}).from(workshopRegistryHeads).innerJoin(
  workshopRegistrySnapshots,
  sql`${workshopRegistrySnapshots.snapshotId} = ${workshopRegistryHeads.snapshotId}`,
).innerJoin(
  workshopRegistryObjects,
  sql`${workshopRegistryObjects.objectId} = ${workshopRegistrySnapshots.indexObjectId}
    and ${workshopRegistryObjects.environment} = ${workshopRegistrySnapshots.environment}`,
));
