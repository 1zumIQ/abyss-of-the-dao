import 'server-only';

import type { DraftAssetV1 } from '@/modules/content/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  workshopPackageReleaseAssets,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleases,
} from '@/platform/database/schema';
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
    packageType: 'dlc' | 'mod';
    blobEnvironment: 'preview' | 'production';
    draftAssets: Readonly<Record<string, DraftAssetV1>>;
  }>,
  releaseAuthoringSnapshotDecoder: ValidationReleaseAuthoringSnapshotDecoder,
): Promise<InheritedReleaseValidationProjection | null> {
  const [base] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    submissionId: workshopPackageReleases.submissionId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackageReleases.packageId,
    version: workshopPackageReleases.version,
    environment: workshopPackageReleases.environment,
    contentHash: workshopPackageReleases.contentHash,
    authoringSnapshotHash: workshopPackageReleases.authoringSnapshotHash,
    snapshotReleaseId: workshopPackageReleaseAuthoringSnapshots.releaseId,
    snapshotPackageRecordId: workshopPackageReleaseAuthoringSnapshots.packageRecordId,
    sourceSubmissionId: workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    sourceContentHash: workshopPackageReleaseAuthoringSnapshots.sourceContentHash,
    snapshotEnvelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
    snapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackageReleaseAuthoringSnapshots,
    and(
      eq(
        workshopPackageReleaseAuthoringSnapshots.releaseId,
        workshopPackageReleases.releaseId,
      ),
      eq(
        workshopPackageReleaseAuthoringSnapshots.packageRecordId,
        workshopPackageReleases.packageRecordId,
      ),
    ),
  ).where(and(
    eq(workshopPackageReleases.releaseId, input.baseReleaseId),
    eq(workshopPackageReleases.packageRecordId, input.packageRecordId),
  )).for('share');
  if (!base) return null;

  const releaseAssets = await transaction.select({
    assetId: workshopPackageReleaseAssets.assetId,
    label: workshopPackageReleaseAssets.label,
    virtualPath: workshopPackageReleaseAssets.virtualPath,
    blobId: workshopPackageReleaseAssets.blobId,
    sha256: workshopPackageReleaseAssets.sha256,
    normalizerVersion: workshopPackageReleaseAssets.normalizerVersion,
    mimeType: workshopPackageReleaseAssets.mimeType,
    width: workshopPackageReleaseAssets.width,
    height: workshopPackageReleaseAssets.height,
    byteLength: workshopPackageReleaseAssets.byteLength,
  }).from(workshopPackageReleaseAssets).where(and(
    eq(workshopPackageReleaseAssets.releaseId, input.baseReleaseId),
    eq(workshopPackageReleaseAssets.packageRecordId, input.packageRecordId),
  )).orderBy(asc(workshopPackageReleaseAssets.assetId)).for('share');

  return projectInheritedReleaseValidationSources({
    packageRecordId: input.packageRecordId,
    packageId: input.packageId,
    packageType: input.packageType,
    blobEnvironment: input.blobEnvironment,
    draftAssets: input.draftAssets,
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
