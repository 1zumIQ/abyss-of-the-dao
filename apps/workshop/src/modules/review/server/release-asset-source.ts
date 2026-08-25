import 'server-only';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
} from '@/modules/assets/domain';
import {
  publicationEtagSchema,
  publicationObjectDownloadUrlSchema,
  publicationObjectUrl,
  publicationObjectUrlSchema,
  publicationPublicStoreIdentitySchema,
  publicStoreIdentityForEnvironment,
} from '@/modules/publication/domain';
import type { ValidationAssetSourceV1 } from '@/modules/validation/domain';
import { buildReleaseImageBlobPathname } from '@/platform/blob';

import type { ReviewAssetStorageSource } from './persistence';

type FrozenInheritedAssetSource = Extract<
  ValidationAssetSourceV1,
  Readonly<{ kind: 'inherited_release' }>
>;

export type PersistedPackageReleaseAssetIdentity = Readonly<{
  packageRecordId: string;
  releaseId: string;
  assetId: string;
  blobId: string;
  sha256: string;
  normalizerVersion: string;
  mimeType: string;
  width: number;
  height: number;
  byteLength: number;
  blurDataURL: string;
  storeIdentity: string;
  pathname: string;
  url: string;
  downloadUrl: string;
  etag: string;
  environment: 'preview' | 'production';
  version: string;
}>;

type InheritedReviewAssetStorageSource = Extract<
  ReviewAssetStorageSource,
  Readonly<{ kind: 'inherited_release' }>
>;

/**
 * Reconciles frozen submission evidence with the complete immutable public
 * identity returned by Blob and persisted on PackageRelease. It never derives
 * a provider download URL or accepts a caller-supplied public location.
 */
export function projectInheritedReviewAssetStorageSource(input: Readonly<{
  expectedPackageRecordId: string;
  expectedAssetId: string;
  expectedPublicOrigin: string;
  frozen: FrozenInheritedAssetSource;
  persisted: PersistedPackageReleaseAssetIdentity;
}>): InheritedReviewAssetStorageSource | null {
  const { frozen, persisted } = input;
  let pathname: ReturnType<typeof buildReleaseImageBlobPathname>;
  let expectedUrl: string;
  try {
    pathname = buildReleaseImageBlobPathname({
      packageRecordId: persisted.packageRecordId,
      version: persisted.version,
      sha256: persisted.sha256,
    });
    expectedUrl = publicationObjectUrl(input.expectedPublicOrigin, pathname);
  } catch {
    return null;
  }
  const storeIdentity = publicationPublicStoreIdentitySchema.safeParse(
    persisted.storeIdentity,
  );
  const url = publicationObjectUrlSchema.safeParse(persisted.url);
  const downloadUrl = publicationObjectDownloadUrlSchema.safeParse(
    persisted.downloadUrl,
  );
  const etag = publicationEtagSchema.safeParse(persisted.etag);
  const persistedMetadata = normalizedPrivateImageMetadataSchemaV1.safeParse({
    normalizerVersion: persisted.normalizerVersion,
    blobId: persisted.blobId,
    sha256: persisted.sha256,
    mimeType: persisted.mimeType,
    width: persisted.width,
    height: persisted.height,
    byteLength: persisted.byteLength,
    blurDataURL: persisted.blurDataURL,
  });
  if (
    persisted.packageRecordId !== input.expectedPackageRecordId
    || frozen.assetId !== input.expectedAssetId
    || `asset_${persisted.assetId}` !== input.expectedAssetId
    || persisted.releaseId !== frozen.releaseId
    || persisted.environment !== frozen.environment
    || !persistedMetadata.success
    || !sameNormalizedPrivateImageMetadata(frozen, persistedMetadata.data)
    || persisted.pathname !== pathname
    || !storeIdentity.success
    || storeIdentity.data !== publicStoreIdentityForEnvironment(frozen.environment)
    || !url.success
    || !downloadUrl.success
    || !etag.success
  ) {
    return null;
  }
  const objectUrl = new URL(url.data);
  const providerDownloadUrl = new URL(downloadUrl.data);
  if (
    url.data !== expectedUrl
    || objectUrl.pathname !== `/${pathname}`
    || providerDownloadUrl.origin !== objectUrl.origin
    || providerDownloadUrl.pathname !== objectUrl.pathname
  ) {
    return null;
  }
  return Object.freeze({
    kind: 'inherited_release',
    environment: frozen.environment,
    releaseId: frozen.releaseId,
    assetId: frozen.assetId,
    access: 'public',
    storeIdentity: storeIdentity.data,
    pathname,
    url: url.data,
    downloadUrl: downloadUrl.data,
    etag: etag.data,
    blobId: frozen.blobId,
    sha256: frozen.sha256,
    mimeType: frozen.mimeType,
    byteLength: frozen.byteLength,
    width: frozen.width,
    height: frozen.height,
  });
}
