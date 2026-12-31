import 'server-only';

import { readNormalizedImageRow, sameNormalizedPrivateImageMetadata } from '@daoyuan/domain/assets';
import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { workshopAssetId } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseLineage,
  workshopPackageReleaseAssetLineage,
  workshopPackageReleases,
  workshopPackages,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import {
  verifiedReleaseBaselineContent,
  type ReleaseBaselineAddress,
  type ReleaseBaselineRow,
} from '@daoyuan/domain/content-diff/computation/release-baseline';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import { and, asc, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** A verified baseline with the snapshot it was decoded from, for readers that open its Regex/script bodies. */
export type ReleaseDiffBaseline = Readonly<{
  content: StoredSubmissionContentData;
  storedContent: Readonly<{ envelope: unknown; sha256: string }>;
}>;

/**
 * Editor and Review read their comparison baseline from the authoring snapshot of the exact
 * package + release address; Domain verifies the row and decodes its content.
 */
export const readReleaseDiffBaseline = Effect.fn('validation.read-release-diff-baseline')(function* (
  transaction: WorkshopDatabaseTransaction,
  address: ReleaseBaselineAddress,
): Effect.fn.Return<ReleaseDiffBaseline | null, unknown> {
  const [row] = yield* awaitPort(transaction.select({
    releaseId: workshopPackageReleaseAuthoringSnapshots.releaseId,
    packageRecordId: workshopPackageReleaseLineage.packageRecordId,
    sourceSubmissionId:
      workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    sourceContentHash:
      workshopPackageReleaseAuthoringSnapshots.sourceContentHash,
    snapshotEnvelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
    snapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
    releaseSubmissionId: workshopPackageReleaseLineage.submissionId,
    releaseContentHash: workshopPackageReleaseLineage.contentHash,
    releasePackageId: workshopPackageReleaseLineage.packageId,
    releaseVersion: workshopPackageReleaseLineage.version,
    releaseEnvironment: workshopPackageReleaseLineage.environment,
  }).from(workshopPackageReleaseAuthoringSnapshots).innerJoin(
    workshopPackageReleaseLineage,
    eq(
      workshopPackageReleaseLineage.releaseId,
      workshopPackageReleaseAuthoringSnapshots.releaseId,
    ),
  ).where(and(
    eq(
      workshopPackageReleaseLineage.packageRecordId,
      address.packageRecordId,
    ),
    eq(
      workshopPackageReleaseAuthoringSnapshots.releaseId,
      address.baseReleaseId,
    ),
  )));
  const content = verifiedReleaseBaselineContent(row, address);
  return row && content ? { content, storedContent: { envelope: row.snapshotEnvelope, sha256: row.snapshotHash } } : null;
});

/** A Draft and its admission check inherit exactly the assets of this release. */
export type InheritedReleaseAddress = ReleaseBaselineAddress & Readonly<{
  packageId: string;
  packageType: WorkshopPackageType;
}>;

const assetColumns = {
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
  blurDataUrl: workshopPackageReleaseAssetLineage.blurDataUrl,
};

type ReleaseAsset = Pick<typeof workshopPackageReleaseAssetLineage.$inferSelect, keyof typeof assetColumns>;

export function verifiedInheritedContent(
  address: InheritedReleaseAddress,
  row: ReleaseBaselineRow,
  assets: readonly ReleaseAsset[],
): StoredSubmissionContentData | null {
  const content = verifiedReleaseBaselineContent(row, address);
  if (!content || content.package.id !== address.packageId || content.package.type !== address.packageType) return null;
  const byId = new Map(assets.map(asset => [workshopAssetId(asset.assetId), asset]));
  if (byId.size !== assets.length || byId.size !== Object.keys(content.assets).length) return null;
  for (const [assetId, asset] of Object.entries(content.assets)) {
    const released = byId.get(assetId);
    const { source } = asset;
    const image = released && readNormalizedImageRow({ ...released, blurDataURL: released.blurDataUrl });
    // The codec already binds the inherited asset ID, blob and release to the snapshot.
    if (!released || !image?.success || source.kind !== 'inherited_release'
      || source.environment !== row.releaseEnvironment
      || !sameNormalizedPrivateImageMetadata(source, image.data)
      || asset.label !== released.label
      || asset.path !== released.virtualPath) return null;
  }
  return content;
}

/**
 * Validation and submission pin the source and assets under share locks.
 * Draft creation reads the same immutable facts without taking those locks.
 */
export const readInheritedReleaseContent = Effect.fn('validation.read-inherited-release-content')(function* (
  transaction: Pick<WorkshopDatabaseTransaction, 'select'>,
  address: InheritedReleaseAddress,
  admissionEnvironment?: PackageReleaseEnvironment,
) {
  const source = transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    sourceSubmissionId: workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    sourceContentHash: workshopPackageReleaseAuthoringSnapshots.sourceContentHash,
    snapshotEnvelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
    snapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
    releaseSubmissionId: workshopReleasePublications.submissionId,
    releaseContentHash: workshopPackageReleases.contentHash,
    releasePackageId: workshopPackages.packageId,
    releaseVersion: workshopPackageReleases.version,
    releaseEnvironment: workshopPackageReleases.environment,
  }).from(workshopPackageReleases).innerJoin(workshopPackageReleaseAuthoringSnapshots,
    eq(workshopPackageReleaseAuthoringSnapshots.releaseId, workshopPackageReleases.releaseId),
  ).innerJoin(workshopReleasePublications,
    eq(workshopReleasePublications.releasePublicationId, workshopPackageReleases.releasePublicationId),
  ).innerJoin(workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).where(and(
    eq(workshopPackageReleases.releaseId, address.baseReleaseId),
    eq(workshopPackageReleases.packageRecordId, address.packageRecordId),
  ));
  const [row] = yield* awaitPort(admissionEnvironment ? source.for('share', {
    of: [workshopPackageReleases, workshopPackageReleaseAuthoringSnapshots, workshopPackages],
  }) : source);
  if (!row || (admissionEnvironment && row.releaseEnvironment !== admissionEnvironment)) return null;
  const query = transaction.select(assetColumns).from(workshopPackageReleaseAssetLineage).where(and(
    eq(workshopPackageReleaseAssetLineage.releaseId, address.baseReleaseId),
    eq(workshopPackageReleaseAssetLineage.packageRecordId, address.packageRecordId),
  )).orderBy(asc(workshopPackageReleaseAssetLineage.assetId));
  const assets = yield* awaitPort(admissionEnvironment ? query.for('share') : query);
  return verifiedInheritedContent(address, row, assets);
});
