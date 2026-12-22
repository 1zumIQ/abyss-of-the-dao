import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { describe, expect, it } from 'vitest';

import {
  projectVerifiedPackageReleaseAssetIdentity,
  type PersistedPackageReleaseAssetIdentity,
} from '@daoyuan/publication/server/release-asset-identity';
import {
  projectValidationSnapshotToSubmissionContent,
} from '@daoyuan/domain/submission/content';

import {
  projectReviewReleaseAssetStorageSource,
} from './release-asset-source';
import { createReviewTestSnapshot, reviewTestIds } from './__fixtures__/review';

const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac37801';
const releasePublicationId = '019b1022-8a8e-7a86-96e8-3d458ac37803';
const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac37804';
const projected = projectValidationSnapshotToSubmissionContent(
  createReviewTestSnapshot(),
);
if (!projected.success) throw new TypeError('Expected a valid release asset fixture');
const assetId = reviewTestIds.assetId;
const sha256 = 'b'.repeat(64);
const frozen = {
  kind: 'inherited_release' as const,
  environment: 'preview' as const,
  releaseId,
  assetId,
  blobId: `sha256:${sha256}`,
  sha256,
  mimeType: 'image/webp' as const,
  normalizerVersion: 'static-lossless-webp-v3' as const,
  byteLength: 4,
  width: 1,
  height: 1,
  blurDataURL: 'data:image/webp;base64,AAAA',
};
const pathname = buildWorkshopDymodReleaseAssetPathnameV1({
  packageRecordId: reviewTestIds.packageRecordId,
  version: projected.data.package.version,
  sha256: frozen.sha256,
});
const publicOrigin = 'https://workshop-preview.public.blob.example.test';
const url = `${publicOrigin}/${pathname}`;
const persisted: PersistedPackageReleaseAssetIdentity = {
  packageRecordId: reviewTestIds.packageRecordId,
  releaseId,
  releasePublicationId,
  submissionId,
  assetId: assetId.slice('asset_'.length),
  blobId: frozen.blobId,
  sha256: frozen.sha256,
  normalizerVersion: frozen.normalizerVersion,
  mimeType: frozen.mimeType,
  width: frozen.width,
  height: frozen.height,
  byteLength: frozen.byteLength,
  blurDataURL: frozen.blurDataURL,
  storeIdentity: 'workshop-preview-blob-public',
  pathname,
  url,
  downloadUrl: `${url}?download=1`,
  etag: 'review-release-etag-v1',
  environment: 'preview',
  version: projected.data.package.version,
  publicationStatus: 'succeeded',
  plannedReleaseId: releaseId,
};

/** Releases frozen with compiler profile v4 publish images at the package-shared key. */
const sharedPathname = buildWorkshopDymodReleaseAssetPathnameV2({
  packageRecordId: reviewTestIds.packageRecordId,
  sha256: frozen.sha256,
});
const sharedUrl = `${publicOrigin}/${sharedPathname}`;
const sharedPersisted: PersistedPackageReleaseAssetIdentity = {
  ...persisted,
  pathname: sharedPathname,
  url: sharedUrl,
  downloadUrl: `${sharedUrl}?download=1`,
};

function project(
  overrides: Partial<PersistedPackageReleaseAssetIdentity> = {},
  expectedPathnameVersion: 1 | 2 = 1,
  base: PersistedPackageReleaseAssetIdentity = persisted,
) {
  return projectVerifiedPackageReleaseAssetIdentity({
    expectedPackageRecordId: reviewTestIds.packageRecordId,
    expectedReleaseId: releaseId,
    expectedAssetId: assetId,
    expectedEnvironment: 'preview',
    expectedPublicOrigin: publicOrigin,
    expectedPathnameVersion,
    frozen,
    persisted: { ...base, ...overrides },
  });
}

describe('inherited PackageRelease review asset source', () => {
  it('returns the complete persisted public identity without synthesizing it', () => {
    const source = project();
    if (!source) throw new TypeError('Expected verified release asset identity');
    expect(projectReviewReleaseAssetStorageSource(source)).toEqual({
      kind: 'release_asset',
      environment: 'preview',
      releaseId,
      assetId,
      access: 'public',
      storeIdentity: persisted.storeIdentity,
      pathname,
      url,
      downloadUrl: persisted.downloadUrl,
      etag: persisted.etag,
      blobId: frozen.blobId,
      sha256: frozen.sha256,
      mimeType: frozen.mimeType,
      byteLength: frozen.byteLength,
      width: frozen.width,
      height: frozen.height,
    });
  });

  it.each([
    ['release ID', { releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37802' }],
    ['blob identity', { sha256: 'f'.repeat(64) }],
    ['blur metadata', { blurDataURL: 'data:image/webp;base64,AAAB' }],
    ['publication status', { publicationStatus: 'running' }],
    ['planned release', { plannedReleaseId: null }],
    ['environment', { environment: 'production' }],
    ['store identity', { storeIdentity: 'workshop-blob-public' }],
    ['provider pathname', { pathname: `${pathname}-other` }],
    ['provider URL', { url: 'https://other.example.test/asset.webp' }],
    ['download URL', { downloadUrl: 'https://other.example.test/asset.webp?download=1' }],
  ] as const)('fails closed on a mismatched %s', (_label, override) => {
    expect(project(override)).toBeNull();
  });

  it('returns the package-shared identity of a release whose profile publishes shared images', () => {
    const source = project({}, 2, sharedPersisted);
    if (!source) throw new TypeError('Expected verified shared release asset identity');
    expect(projectReviewReleaseAssetStorageSource(source)).toMatchObject({
      kind: 'release_asset',
      releaseId,
      assetId,
      pathname: sharedPathname,
      url: sharedUrl,
      downloadUrl: sharedPersisted.downloadUrl,
    });
  });

  const otherPackagePathname = buildWorkshopDymodReleaseAssetPathnameV2({
    packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac37899',
    sha256: frozen.sha256,
  });

  it.each([
    ['a release-keyed pathname under the shared layout', {}, 2, persisted],
    ['a shared pathname under the release-keyed layout', {}, 1, sharedPersisted],
    ["another package's shared pathname", {
      pathname: otherPackagePathname,
      url: `${publicOrigin}/${otherPackagePathname}`,
      downloadUrl: `${publicOrigin}/${otherPackagePathname}?download=1`,
    }, 2, sharedPersisted],
  ] as const)('fails closed on %s', (_case, overrides, pathnameVersion, base) => {
    expect(project(overrides, pathnameVersion, base)).toBeNull();
  });
});
