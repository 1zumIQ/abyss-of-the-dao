import 'server-only';

import type {
  VerifiedPackageReleaseAssetIdentity,
} from '@/modules/publication/server/release-asset-identity';

import type { ReviewAssetStorageSource } from './persistence';

type ReviewReleaseAssetStorageSource = Extract<
  ReviewAssetStorageSource,
  Readonly<{ kind: 'release_asset' }>
>;

export function projectReviewReleaseAssetStorageSource(
  source: VerifiedPackageReleaseAssetIdentity,
): ReviewReleaseAssetStorageSource {
  return Object.freeze({
    kind: 'release_asset',
    environment: source.environment,
    releaseId: source.releaseId,
    assetId: source.assetId,
    access: 'public',
    storeIdentity: source.storeIdentity,
    pathname: source.pathname,
    url: source.url,
    downloadUrl: source.downloadUrl,
    etag: source.etag,
    blobId: source.blobId,
    sha256: source.sha256,
    mimeType: source.mimeType,
    byteLength: source.byteLength,
    width: source.width,
    height: source.height,
  });
}
