import 'server-only';

import { projectSubmissionContentToAuthoringDraft } from '@daoyuan/editor/authoring/domain';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content';
import { hasLegacyEntryContentMarkers } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { packageReleaseAuthoringSnapshotCodec } from '@daoyuan/publication/domain';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';

type AuthoringPackageReleaseRow = Readonly<{
  releaseId: string;
  submissionId: string;
  packageId: string;
  version: string;
  environment: 'preview' | 'production';
  contentHash: string;
  authoringSnapshotHash: string;
}>;

type AuthoringPackageReleaseSnapshotRow = Readonly<{
  releaseId: string;
  packageRecordId: string;
  sourceSubmissionId: string;
  sourceContentHash: string;
  snapshotEnvelope: unknown;
  snapshotHash: string;
}>;

type AuthoringPackageReleaseAssetRow = Readonly<{
  assetId: string;
  label: string;
  virtualPath: string;
  blobId: string;
  sha256: string;
  normalizerVersion: string;
  mimeType: string;
  width: number;
  height: number;
  byteLength: number;
}>;

/**
 * Decodes a PackageRelease-owned snapshot without trusting denormalized JSONB.
 * Every identity is checked against relational release facts before the strict
 * submission projection is allowed to become mutable authoring state.
 */
export function projectPackageReleaseSnapshotToDraft(input: Readonly<{
  packageRecordId: string;
  packageId: string;
  packageType: 'dlc' | 'mod';
  release: AuthoringPackageReleaseRow;
  snapshot: AuthoringPackageReleaseSnapshotRow;
  assets: readonly AuthoringPackageReleaseAssetRow[];
}>): AuthoringDraftData | null {
  const {
    packageRecordId,
    packageId,
    packageType,
    release,
    snapshot,
    assets,
  } = input;
  try {
    if (
      snapshot.releaseId !== release.releaseId
      || snapshot.packageRecordId !== packageRecordId
      || snapshot.sourceSubmissionId !== release.submissionId
      || snapshot.sourceContentHash !== release.contentHash
      || snapshot.snapshotHash !== release.authoringSnapshotHash
      || (
        canonicalJsonSha256(snapshot.snapshotEnvelope) !== snapshot.snapshotHash
        && !hasLegacyEntryContentMarkers(snapshot.snapshotEnvelope)
      )
    ) {
      return null;
    }

    const decoded = packageReleaseAuthoringSnapshotCodec.decode(snapshot.snapshotEnvelope).data;
    if (
      decoded.releaseId !== release.releaseId
      || decoded.packageRecordId !== packageRecordId
      || decoded.packageId !== packageId
      || decoded.version !== release.version
      || decoded.sourceSubmissionId !== release.submissionId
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
    if (
      releaseAssets.size !== assets.length
      || releaseAssets.size !== Object.keys(snapshotAssets).length
    ) {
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
}
