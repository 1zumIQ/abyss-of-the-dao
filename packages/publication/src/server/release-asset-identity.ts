import 'server-only';

import { workshopAssetUuid, workshopAssetId } from '@daoyuan/content/workshop-identity';
import {
  readNormalizedImageRow,
  sameNormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import {
  publicationDownloadUrlMatchesObjectUrl,
  publicationEtagSchema,
  publicationObjectDownloadUrlSchema,
  publicationObjectUrl,
  publicStoreIdentityForEnvironment,
  releaseAssetPathname,
  type PublicationEnvironment,
  type PublicationImagePathnameVersion,
  type PublicationPublicStoreIdentity,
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
  asServerOwnedPathname,
  type ServerOwnedBlobPathname,
} from '@daoyuan/blob/workshop';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export type PersistedPackageReleaseAssetIdentity = Readonly<Omit<
  Awaited<ReturnType<typeof selectReleaseAsset>>[number],
  'buildPlan'
>>;

export type VerifiedPackageReleaseAssetIdentity = Readonly<NormalizedPrivateImageMetadataV1 & {
  releasePublicationId: string;
  submissionId: string;
  environment: PublicationEnvironment;
  releaseId: string;
  assetId: string;
  storeIdentity: PublicationPublicStoreIdentity;
  pathname: ServerOwnedBlobPathname;
  url: string;
  downloadUrl: string;
  etag: string;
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
  expectedEnvironment: PublicationEnvironment;
  expectedPublicOrigin: string;
  /** The layout the release's frozen build profile published its images in. */
  expectedPathnameVersion: PublicationImagePathnameVersion;
  frozen: NormalizedPrivateImageMetadataV1;
  persisted: PersistedPackageReleaseAssetIdentity;
}>): VerifiedPackageReleaseAssetIdentity | null {
  const { frozen, persisted } = input;
  const metadata = readNormalizedImageRow(persisted);
  if (!metadata.success || !sameNormalizedPrivateImageMetadata(frozen, metadata.data)) return null;
  let pathname: ServerOwnedBlobPathname;
  try {
    pathname = asServerOwnedPathname(releaseAssetPathname(
      input.expectedPathnameVersion,
      persisted.packageRecordId,
      persisted.version,
      metadata.data.sha256,
    ));
  } catch {
    // The stored row's version or digest names no object, so nothing proves the image is this release's.
    return null;
  }
  const url = publicationObjectUrl(input.expectedPublicOrigin, pathname);
  const storeIdentity = publicStoreIdentityForEnvironment(input.expectedEnvironment);
  const downloadUrl = publicationObjectDownloadUrlSchema.safeParse(persisted.downloadUrl);
  const etag = publicationEtagSchema.safeParse(persisted.etag);
  if (
    persisted.packageRecordId !== input.expectedPackageRecordId
    || workshopAssetId(persisted.assetId) !== input.expectedAssetId
    || persisted.releaseId !== input.expectedReleaseId
    || persisted.plannedReleaseId !== input.expectedReleaseId
    || persisted.publicationStatus !== 'succeeded'
    || persisted.environment !== input.expectedEnvironment
    || persisted.storeIdentity !== storeIdentity
    || persisted.pathname !== pathname
    || persisted.url !== url
    || !downloadUrl.success
    || !publicationDownloadUrlMatchesObjectUrl(url, downloadUrl.data)
    || !etag.success
  ) return null;
  return Object.freeze({
    ...metadata.data,
    releasePublicationId: persisted.releasePublicationId,
    submissionId: persisted.submissionId,
    environment: input.expectedEnvironment,
    releaseId: input.expectedReleaseId,
    assetId: input.expectedAssetId,
    storeIdentity,
    pathname,
    url,
    downloadUrl: downloadUrl.data,
    etag: etag.data,
  });
}

/** One release image's stored row, its publication lineage and the plan that placed it. */
function selectReleaseAsset(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{ packageRecordId: string; releaseId: string; assetId: string }>,
) {
  return transaction.select({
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
      workshopAssetUuid(input.assetId),
    ),
  )).limit(1);
}

export const readVerifiedPackageReleaseAssetIdentity = Effect.fn('publication.read-verified-package-release-asset-identity')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    packageRecordId: string;
    releaseId: string;
    assetId: string;
    environment: PublicationEnvironment;
    frozen: NormalizedPrivateImageMetadataV1;
  }>,
): Effect.fn.Return<VerifiedPackageReleaseAssetIdentity | null, unknown> {
  const [releaseAsset] = yield* awaitPort(selectReleaseAsset(transaction, input));
  if (!releaseAsset) return null;

  const { buildPlan: buildPlanEnvelope, ...persisted } = releaseAsset;
  // The image needs the plan's lineage, origin and profile, never its catalog.
  const decodedPlan = publicationBuildPlanWithoutCatalogWireSchema.safeParse(buildPlanEnvelope);
  if (!decodedPlan.success) return null;
  const buildPlan = decodedPlan.data.data;
  if (
    buildPlan.plannedReleaseId !== releaseAsset.releaseId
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
    persisted,
  });
});
