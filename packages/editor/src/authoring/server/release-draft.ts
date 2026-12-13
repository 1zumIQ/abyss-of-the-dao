import 'server-only';

import { projectSubmissionContentToAuthoringDraft } from '@daoyuan/editor/authoring/domain';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { frozenRecordHashMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/domain/submission/published-authoring-snapshot';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopPackageReleases, workshopPackageReleaseAuthoringSnapshots, workshopPackageReleaseAssetLineage } from '@daoyuan/database/workshop/schema';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** Reads one exact immutable release, never choosing a newer baseline. */
export const readPackageReleaseDraft = Effect.fn('editor.read-package-release-draft')(function* (
  transaction: Pick<WorkshopDatabaseTransaction, 'select'>,
  target: Readonly<{ packageRecordId: string; packageId: string; packageType: WorkshopPackageType; releaseId: string }>,
): Effect.fn.Return<AuthoringDraftData | null, unknown> {
  const [release] = yield* awaitPort(transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    version: workshopPackageReleases.version,
    environment: workshopPackageReleases.environment,
    contentHash: workshopPackageReleases.contentHash,
    sourceSubmissionId: workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    sourceContentHash: workshopPackageReleaseAuthoringSnapshots.sourceContentHash,
    snapshotEnvelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
    snapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
  }).from(workshopPackageReleases).innerJoin(workshopPackageReleaseAuthoringSnapshots,
    eq(workshopPackageReleaseAuthoringSnapshots.releaseId, workshopPackageReleases.releaseId),
  ).where(and(
    eq(workshopPackageReleases.packageRecordId, target.packageRecordId),
    eq(workshopPackageReleases.releaseId, target.releaseId),
  )).limit(1));
  if (!release) return null;
  const assets = yield* awaitPort(transaction.select({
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
  }).from(workshopPackageReleaseAssetLineage).where(and(
    eq(workshopPackageReleaseAssetLineage.packageRecordId, target.packageRecordId),
    eq(workshopPackageReleaseAssetLineage.releaseId, target.releaseId),
  )));
  const { packageRecordId, packageId, packageType } = target;
  try {
    if (
      release.sourceContentHash !== release.contentHash
      || !frozenRecordHashMatches(
        release.snapshotEnvelope,
        canonicalJsonSha256(release.snapshotEnvelope),
        release.snapshotHash,
      )
    ) {
      return null;
    }

    const decoded = packageReleaseAuthoringSnapshotCodec.decode(release.snapshotEnvelope).data;
    if (
      decoded.releaseId !== release.releaseId
      || decoded.packageRecordId !== packageRecordId
      || decoded.packageId !== packageId
      || decoded.version !== release.version
      || decoded.sourceSubmissionId !== release.sourceSubmissionId
      || decoded.sourceContentHash !== release.contentHash
      || decoded.environment !== release.environment
      || decoded.content.data.package.id !== packageId
      || decoded.content.data.package.type !== packageType
      || decoded.content.data.package.version !== release.version
    ) {
      return null;
    }

    const releaseAssets = new Map(assets.map((asset) => [`asset_${asset.assetId}`, asset]));
    const snapshotAssets = decoded.content.data.assets;
    if (releaseAssets.size !== Object.keys(snapshotAssets).length) {
      return null;
    }
    for (const [assetId, asset] of Object.entries(snapshotAssets)) {
      const releaseAsset = releaseAssets.get(assetId);
      const source = asset.source;
      if (
        !releaseAsset
        || source.kind !== 'inherited_release'
        || source.environment !== release.environment
        || source.releaseId !== release.releaseId
        || source.assetId !== assetId
        || source.blobId !== releaseAsset.blobId
        || source.sha256 !== releaseAsset.sha256
        || source.normalizerVersion !== releaseAsset.normalizerVersion
        || source.mimeType !== releaseAsset.mimeType
        || source.width !== releaseAsset.width
        || source.height !== releaseAsset.height
        || source.byteLength !== releaseAsset.byteLength
        || asset.label !== releaseAsset.label
        || asset.path !== releaseAsset.virtualPath
        || asset.blobId !== releaseAsset.blobId
      ) {
        return null;
      }
    }

    return projectSubmissionContentToAuthoringDraft(decoded.content);
  } catch {
    return null;
  }
});
