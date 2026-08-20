import { z } from 'zod';

import {
  normalizedPrivateImageMetadataSchema,
  type NormalizedPrivateImageMetadata,
} from '@/modules/assets/domain';
import {
  assetIdSchema,
  sha256Schema,
} from '@/modules/content/domain';
import { DYMOD_MAX_ARTIFACT_BYTES } from '@/modules/dymod/domain';
import {
  isCanonicalWorkshopObjectUrl,
  isCanonicalWorkshopPrivateObjectUrl,
} from '@/platform/blob/url-policy';

import { releasePublicationIdSchema } from './release-publication';
import {
  PUBLICATION_MAX_OBJECTS,
  publicationEnvironmentSchema,
  publicationEtagSchema,
  publicationDownloadUrlMatchesObjectUrl,
  publicationObjectDownloadUrlSchema,
  publicationObjectIdSchema,
  publicationObjectOwnerSchemaV1,
  publicationObjectPathnameSchema,
  publicationObjectUrl,
  publicationObjectUrlSchema,
  publicationPublicOriginSchema,
  publicationStoreIdentityForEnvironment,
  publicationStoreIdentitySchema,
  publicationStoreSchema,
  releaseArtifactPathname,
  releaseAssetPathname,
} from './shared';

export const PUBLICATION_ASSET_CONTENT_TYPE = 'image/webp' as const;
export const PUBLICATION_ARTIFACT_CONTENT_TYPE = 'application/octet-stream' as const;

/** One logical asset maps to one physical Blob within a release. */
export const publicationAssetObjectDescriptorSchema = z.strictObject({
  kind: z.literal('asset'),
  assetId: assetIdSchema,
  ...normalizedPrivateImageMetadataSchema.shape,
});

export const publicationArtifactObjectDescriptorSchema = z.strictObject({
  kind: z.literal('artifact'),
  sha256: sha256Schema,
  byteLength: z.number()
    .int()
    .positive()
    .max(DYMOD_MAX_ARTIFACT_BYTES)
    .safe(),
});

export const publicationObjectDescriptorSchema = z.discriminatedUnion('kind', [
  publicationAssetObjectDescriptorSchema,
  publicationArtifactObjectDescriptorSchema,
]);

export const publicationPublicObjectDestinationSchema = z.strictObject({
  store: z.literal('public'),
  url: publicationObjectUrlSchema,
  downloadUrl: publicationObjectDownloadUrlSchema,
  etag: publicationEtagSchema,
  contentType: z.enum([
    PUBLICATION_ASSET_CONTENT_TYPE,
    PUBLICATION_ARTIFACT_CONTENT_TYPE,
  ]),
}).superRefine((destination, context) => {
  if (!publicationDownloadUrlMatchesObjectUrl(destination.url, destination.downloadUrl)) {
    context.addIssue({
      code: 'custom',
      path: ['downloadUrl'],
      message: 'Public publication URL pair must identify one immutable object',
    });
  }
});

export const publicationPrivateObjectDestinationSchema = z.strictObject({
  store: z.literal('private'),
  /** Provider object metadata only; this is not a signed read capability. */
  url: publicationObjectUrlSchema,
  etag: publicationEtagSchema,
  contentType: z.literal(PUBLICATION_ARTIFACT_CONTENT_TYPE),
});

export const publicationObjectDestinationSchema = z.discriminatedUnion('store', [
  publicationPublicObjectDestinationSchema,
  publicationPrivateObjectDestinationSchema,
]);

const publicationObjectIdentityShape = {
  objectId: publicationObjectIdSchema,
  releasePublicationId: releasePublicationIdSchema,
  ordinal: z.number().int().nonnegative().max(PUBLICATION_MAX_OBJECTS - 1).safe(),
  buildPlanHash: sha256Schema,
  objectInventoryHash: sha256Schema,
  owner: publicationObjectOwnerSchemaV1,
  environment: publicationEnvironmentSchema,
  store: publicationStoreSchema,
  storeIdentity: publicationStoreIdentitySchema,
  publicOrigin: publicationPublicOriginSchema,
  pathname: publicationObjectPathnameSchema,
  object: publicationObjectDescriptorSchema,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

export const publicationObjectLedgerSchema = z.discriminatedUnion('status', [
  z.object({
    ...publicationObjectIdentityShape,
    status: z.literal('planned'),
    destination: z.null(),
    writtenAt: z.null(),
    verifiedAt: z.null(),
  }),
  z.object({
    ...publicationObjectIdentityShape,
    status: z.literal('written'),
    destination: publicationObjectDestinationSchema,
    writtenAt: z.iso.datetime({ offset: true }),
    verifiedAt: z.null(),
  }),
  z.object({
    ...publicationObjectIdentityShape,
    status: z.literal('verified'),
    destination: publicationObjectDestinationSchema,
    writtenAt: z.iso.datetime({ offset: true }),
    verifiedAt: z.iso.datetime({ offset: true }),
  }),
]).superRefine((ledger, context) => {
  const expectedPathname = ledger.object.kind === 'artifact'
    ? releaseArtifactPathname(ledger.owner.packageRecordId, ledger.owner.version)
    : releaseAssetPathname(
        ledger.owner.packageRecordId,
        ledger.owner.version,
        ledger.object.sha256,
      );
  if (ledger.pathname !== expectedPathname) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Publication object pathname must derive from immutable content identity',
    });
  }
  const storeMatchesObject = ledger.object.kind === 'artifact'
    ? ledger.store === 'public' || ledger.store === 'private'
    : ledger.store === 'public';
  if (
    !storeMatchesObject
    || ledger.storeIdentity !== publicationStoreIdentityForEnvironment(
      ledger.environment,
      ledger.store,
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['store'],
      message: 'Publication object Store must match its kind and deployment environment',
    });
  }
  if (ledger.object.kind === 'artifact' && ledger.store !== 'private') {
    context.addIssue({
      code: 'custom',
      path: ['store'],
      message: 'Publication artifacts must use the private Store',
    });
  }
  if (ledger.destination !== null) {
    const expectedContentType = ledger.object.kind === 'asset'
      ? PUBLICATION_ASSET_CONTENT_TYPE
      : PUBLICATION_ARTIFACT_CONTENT_TYPE;
    const destinationMatchesPathname = ledger.destination.store === 'private'
      ? isCanonicalWorkshopPrivateObjectUrl(
          ledger.destination.url,
          ledger.pathname,
        )
      : isCanonicalWorkshopObjectUrl(
          ledger.destination.url,
          ledger.pathname,
        );
    if (
      ledger.destination.store !== ledger.store
      || ledger.destination.contentType !== expectedContentType
      || !destinationMatchesPathname
      || (
        ledger.destination.store === 'public'
        && ledger.destination.url !== publicationObjectUrl(
          ledger.publicOrigin,
          ledger.pathname,
        )
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['destination'],
        message: 'Publication destination must match its frozen store and object identity',
      });
    }
  }

  const createdAt = Date.parse(ledger.createdAt);
  const updatedAt = Date.parse(ledger.updatedAt);
  const writtenAt = ledger.writtenAt === null ? null : Date.parse(ledger.writtenAt);
  const verifiedAt = ledger.verifiedAt === null ? null : Date.parse(ledger.verifiedAt);
  if (
    updatedAt < createdAt
    || (writtenAt !== null && writtenAt < createdAt)
    || (verifiedAt !== null && verifiedAt < (writtenAt ?? createdAt))
    || updatedAt < (verifiedAt ?? writtenAt ?? createdAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Publication object lifecycle timestamps must be monotonic',
    });
  }
});

export type PublicationAssetObjectDescriptor = z.infer<
  typeof publicationAssetObjectDescriptorSchema
>;

export function publicationAssetImageMetadata(
  descriptor: PublicationAssetObjectDescriptor,
): NormalizedPrivateImageMetadata {
  return normalizedPrivateImageMetadataSchema.parse({
    normalizerVersion: descriptor.normalizerVersion,
    blobId: descriptor.blobId,
    sha256: descriptor.sha256,
    mimeType: descriptor.mimeType,
    width: descriptor.width,
    height: descriptor.height,
    byteLength: descriptor.byteLength,
    blurDataURL: descriptor.blurDataURL,
  });
}
export type PublicationArtifactObjectDescriptor = z.infer<
  typeof publicationArtifactObjectDescriptorSchema
>;
export type PublicationObjectDescriptor = z.infer<
  typeof publicationObjectDescriptorSchema
>;
export type PublicationObjectDestination = z.infer<
  typeof publicationObjectDestinationSchema
>;
export type PublicationObjectLedger = z.infer<
  typeof publicationObjectLedgerSchema
>;
export type VerifiedPublicationObjectLedger = Extract<
  PublicationObjectLedger,
  { status: 'verified' }
>;
