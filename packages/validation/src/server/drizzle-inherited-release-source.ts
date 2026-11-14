import 'server-only';

import type { DraftAssetV1 } from '@daoyuan/domain/mod-content';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleases,
  workshopPackages,
} from '@daoyuan/database/workshop/schema';
import { and, asc, eq } from 'drizzle-orm';

import {
  projectInheritedReleaseValidationSources,
  type InheritedReleaseValidationProjection,
  type ValidationReleaseAuthoringSnapshotDecoder,
} from './inherited-release-source';

/** Reads and share-locks the immutable facts required by both validation and submission. */
export async function loadInheritedReleaseValidationProjection(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    baseReleaseId: string;
    packageRecordId: string;
    packageId: string;
    packageType: WorkshopPackageType;
    blobEnvironment: 'preview' | 'production';
    draftAssets: Readonly<Record<string, DraftAssetV1>>;
    draftEntries: Readonly<Record<string, Readonly<{ type: string }>>>;
  }>,
  releaseAuthoringSnapshotDecoder: ValidationReleaseAuthoringSnapshotDecoder,
): Promise<InheritedReleaseValidationProjection | null> {
  const [base] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    submissionId: workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    environment: workshopPackageReleases.environment,
    contentHash: workshopPackageReleases.contentHash,
    authoringSnapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
    snapshotReleaseId: workshopPackageReleaseAuthoringSnapshots.releaseId,
    snapshotPackageRecordId: workshopPackageReleases.packageRecordId,
    sourceSubmissionId: workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    sourceContentHash: workshopPackageReleaseAuthoringSnapshots.sourceContentHash,
    snapshotEnvelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
    snapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackageReleaseAuthoringSnapshots,
    eq(
      workshopPackageReleaseAuthoringSnapshots.releaseId,
      workshopPackageReleases.releaseId,
    ),
  ).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).where(and(
    eq(workshopPackageReleases.releaseId, input.baseReleaseId),
    eq(workshopPackageReleases.packageRecordId, input.packageRecordId),
  )).for('share');
  if (!base) return null;

  const releaseAssets = await transaction.select({
    assetId: workshopPackageReleaseAssetLineage.assetId,
    label: workshopPackageReleaseAssetLineage.label,
    virtualPath: workshopPackageReleaseAssetLineage.virtualPath,
    blobId: workshopPackageReleaseAssetLineage.blobId,
    sha256: workshopPackageReleaseAssetLineage.sha256,
    normalizerVersion: workshopPackageReleaseAssetLineage.normalizerVersion,
    mimeType: workshopPackageReleaseAssetLineage.mimeType,
    width: workshopPackageReleaseAssetLineage.width,
    height: workshopPackageReleaseAssetLineage.height,
    byteLength: workshopPackageReleaseAssetLineage.byteLength,
    blurDataURL: workshopPackageReleaseAssetLineage.blurDataUrl,
  }).from(workshopPackageReleaseAssetLineage).where(and(
    eq(workshopPackageReleaseAssetLineage.releaseId, input.baseReleaseId),
    eq(workshopPackageReleaseAssetLineage.packageRecordId, input.packageRecordId),
  )).orderBy(asc(workshopPackageReleaseAssetLineage.assetId)).for('share');

  return projectInheritedReleaseValidationSources({
    packageRecordId: input.packageRecordId,
    packageId: input.packageId,
    packageType: input.packageType,
    blobEnvironment: input.blobEnvironment,
    draftAssets: input.draftAssets,
    draftEntries: input.draftEntries,
    release: {
      releaseId: base.releaseId,
      submissionId: base.submissionId,
      packageRecordId: base.packageRecordId,
      packageId: base.packageId,
      version: base.version,
      environment: base.environment,
      contentHash: base.contentHash,
      authoringSnapshotHash: base.authoringSnapshotHash,
    },
    snapshot: {
      releaseId: base.snapshotReleaseId,
      packageRecordId: base.snapshotPackageRecordId,
      sourceSubmissionId: base.sourceSubmissionId,
      sourceContentHash: base.sourceContentHash,
      snapshotEnvelope: base.snapshotEnvelope,
      snapshotHash: base.snapshotHash,
    },
    releaseAssets,
    releaseAuthoringSnapshotDecoder,
  });
}
