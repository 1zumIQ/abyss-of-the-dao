import 'server-only';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import {
  publicationEtagSchema,
  publicationObjectDownloadUrlSchema,
  publicationObjectUrl,
  publicationObjectUrlSchema,
  publicationPublicStoreIdentitySchema,
  publicStoreIdentityForEnvironment,
  type PublicationImagePathnameVersion,
} from '@daoyuan/publication/domain/shared';
import {
  publicationBuildPlanWithoutCatalogWireSchema,
  publicationImagePathnameVersion,
} from '@daoyuan/publication/domain/build-plan';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleases,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import {
  buildPackageImageBlobPathname,
  buildReleaseImageBlobPathname,
} from '@daoyuan/blob/workshop';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export type PersistedPackageReleaseAssetIdentity = Readonly<{
  packageRecordId: string;
  releaseId: string;
  releasePublicationId: string;
  submissionId: string;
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
  publicationStatus: string;
  plannedReleaseId: string | null;
}>;

export type VerifiedPackageReleaseAssetIdentity = Readonly<{
  releasePublicationId: string;
  submissionId: string;
  environment: 'preview' | 'production';
  releaseId: string;
  assetId: string;
  storeIdentity: 'workshop-blob-public' | 'workshop-preview-blob-public';
  pathname: ReturnType<typeof buildReleaseImageBlobPathname>;
  url: string;
  downloadUrl: string;
  etag: string;
  normalizerVersion: NormalizedPrivateImageMetadataV1['normalizerVersion'];
  blobId: string;
  sha256: string;
  mimeType: NormalizedPrivateImageMetadataV1['mimeType'];
  byteLength: number;
  width: number;
  height: number;
  blurDataURL: string;
}>;

/**
 * Reconciles immutable Submission evidence with the complete public identity
 * persisted by publication. No provider location or image metadata is derived
 * from the caller or accepted from the public row in isolation.
 */
export function projectVerifiedPackageReleaseAssetIdentity(input: Readonly<{
  expectedPackageRecordId: string;
  expectedReleaseId: string;
  expectedAssetId: string;
  expectedEnvironment: 'preview' | 'production';
  expectedPublicOrigin: string;
  /** The layout the release's frozen build profile published its images in. */
  expectedPathnameVersion: PublicationImagePathnameVersion;
  frozen: NormalizedPrivateImageMetadataV1;
  persisted: PersistedPackageReleaseAssetIdentity;
}>): VerifiedPackageReleaseAssetIdentity | null {
  const { frozen, persisted } = input;
  let pathname: ReturnType<typeof buildReleaseImageBlobPathname>;
  let expectedUrl: string;
  try {
    pathname = input.expectedPathnameVersion === 2
      ? buildPackageImageBlobPathname({
          packageRecordId: persisted.packageRecordId,
          sha256: persisted.sha256,
        })
      : buildReleaseImageBlobPathname({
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
    || `asset_${persisted.assetId}` !== input.expectedAssetId
    || persisted.releaseId !== input.expectedReleaseId
    || persisted.plannedReleaseId !== input.expectedReleaseId
    || persisted.publicationStatus !== 'succeeded'
    || persisted.environment !== input.expectedEnvironment
    || !persistedMetadata.success
    || !sameNormalizedPrivateImageMetadata(frozen, persistedMetadata.data)
    || persisted.pathname !== pathname
    || !storeIdentity.success
    || storeIdentity.data !== publicStoreIdentityForEnvironment(input.expectedEnvironment)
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
    releasePublicationId: persisted.releasePublicationId,
    submissionId: persisted.submissionId,
    environment: input.expectedEnvironment,
    releaseId: input.expectedReleaseId,
    assetId: input.expectedAssetId,
    storeIdentity: storeIdentity.data,
    pathname,
    url: url.data,
    downloadUrl: downloadUrl.data,
    etag: etag.data,
    normalizerVersion: persistedMetadata.data.normalizerVersion,
    blobId: frozen.blobId,
    sha256: frozen.sha256,
    mimeType: frozen.mimeType,
    byteLength: frozen.byteLength,
    width: frozen.width,
    height: frozen.height,
    blurDataURL: frozen.blurDataURL,
  });
}

export const readVerifiedPackageReleaseAssetIdentity = Effect.fn('publication.read-verified-package-release-asset-identity')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    packageRecordId: string;
    releaseId: string;
    assetId: string;
    environment: 'preview' | 'production';
    frozen: NormalizedPrivateImageMetadataV1;
  }>,
): Effect.fn.Return<VerifiedPackageReleaseAssetIdentity | null, unknown> {
  const [releaseAsset] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackageReleaseAssetLineage.packageRecordId,
    releaseId: workshopPackageReleaseAssetLineage.releaseId,
    releasePublicationId: workshopPackageReleases.releasePublicationId,
    submissionId: workshopReleasePublications.submissionId,
    assetId: workshopPackageReleaseAssetLineage.assetId,
    blobId: workshopPackageReleaseAssetLineage.blobId,
    sha256: workshopPackageReleaseAssetLineage.sha256,
    normalizerVersion: workshopPackageReleaseAssetLineage.normalizerVersion,
    mimeType: workshopPackageReleaseAssetLineage.mimeType,
    width: workshopPackageReleaseAssetLineage.width,
    height: workshopPackageReleaseAssetLineage.height,
    byteLength: workshopPackageReleaseAssetLineage.byteLength,
    blurDataURL: workshopPackageReleaseAssetLineage.blurDataUrl,
    storeIdentity: workshopPackageReleaseAssetLineage.storeIdentity,
    pathname: workshopPackageReleaseAssetLineage.pathname,
    url: workshopPackageReleaseAssetLineage.url,
    downloadUrl: workshopPackageReleaseAssetLineage.downloadUrl,
    etag: workshopPackageReleaseAssetLineage.etag,
    environment: workshopPackageReleases.environment,
    version: workshopPackageReleases.version,
    publicationStatus: workshopReleasePublications.status,
    plannedReleaseId: workshopReleasePublications.plannedReleaseId,
    // One expression, so PostgreSQL detoasts the plan once and returns only the
    // few-KB remainder; separate `->`/`#>` paths would each detoast it again.
    // Plan v5 names its CardManifests but keeps its catalog packages inline.
    buildPlan: sql<unknown>`${workshopReleasePublications.inputEnvelope} #- '{data,approvalCatalog}' #- '{data,approvalCatalogReference}'`,
  }).from(workshopPackageReleaseAssetLineage).innerJoin(
    workshopPackageReleases,
    and(
      eq(
        workshopPackageReleases.releaseId,
        workshopPackageReleaseAssetLineage.releaseId,
      ),
      eq(
        workshopPackageReleases.packageRecordId,
        workshopPackageReleaseAssetLineage.packageRecordId,
      ),
    ),
  ).innerJoin(
    workshopReleasePublications,
    eq(
      workshopReleasePublications.releasePublicationId,
      workshopPackageReleases.releasePublicationId,
    ),
  ).where(and(
    eq(workshopPackageReleaseAssetLineage.packageRecordId, input.packageRecordId),
    eq(workshopPackageReleaseAssetLineage.releaseId, input.releaseId),
    eq(
      workshopPackageReleaseAssetLineage.assetId,
      input.assetId.slice('asset_'.length),
    ),
  )).limit(1));
  if (
    !releaseAsset
    || !releaseAsset.blobId
    || !releaseAsset.sha256
    || !releaseAsset.normalizerVersion
    || releaseAsset.width === null
    || releaseAsset.height === null
    || releaseAsset.byteLength === null
    || releaseAsset.blurDataURL === null
    || releaseAsset.url === null
    || releaseAsset.downloadUrl === null
    || releaseAsset.etag === null
  ) return null;

  const { buildPlan: buildPlanEnvelope, ...persistedRow } = releaseAsset;
  // The image needs the plan's lineage, origin and profile, never its catalog.
  const decodedPlan = publicationBuildPlanWithoutCatalogWireSchema.safeParse(buildPlanEnvelope);
  if (!decodedPlan.success) return null;
  const buildPlan = decodedPlan.data.data;
  if (
    buildPlan.configuration !== 'configured'
    || buildPlan.plannedReleaseId !== releaseAsset.releaseId
    || buildPlan.sourceLineage.releasePublicationId
      !== releaseAsset.releasePublicationId
    || buildPlan.sourceLineage.submissionId !== releaseAsset.submissionId
    || buildPlan.sourceLineage.packageRecordId !== input.packageRecordId
    || buildPlan.sourceLineage.version !== releaseAsset.version
    || buildPlan.environment !== releaseAsset.environment
    || buildPlan.publicStoreIdentity !== releaseAsset.storeIdentity
  ) return null;
  const expectedPublicOrigin = buildPlan.publicOrigin;
  const expectedPathnameVersion = publicationImagePathnameVersion(buildPlan.buildProfile);
  return projectVerifiedPackageReleaseAssetIdentity({
    expectedPackageRecordId: input.packageRecordId,
    expectedReleaseId: input.releaseId,
    expectedAssetId: input.assetId,
    expectedEnvironment: input.environment,
    expectedPublicOrigin,
    expectedPathnameVersion,
    frozen: input.frozen,
    persisted: {
      ...persistedRow,
      blobId: releaseAsset.blobId,
      sha256: releaseAsset.sha256,
      normalizerVersion: releaseAsset.normalizerVersion,
      width: releaseAsset.width,
      height: releaseAsset.height,
      byteLength: releaseAsset.byteLength,
      blurDataURL: releaseAsset.blurDataURL,
      url: releaseAsset.url,
      downloadUrl: releaseAsset.downloadUrl,
      etag: releaseAsset.etag,
    },
  });
});
