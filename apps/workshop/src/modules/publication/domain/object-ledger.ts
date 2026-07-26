import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  normalizedPrivateImageMetadataSchemaV1,
  workshopImageBlurDataUrlSchema,
} from '@/modules/assets/domain';
import {
  assetIdSchema,
  sha256Schema,
} from '@/modules/content/domain';
import { DYMOD_MAX_ARTIFACT_BYTES } from '@/modules/dymod/domain';
import { releasePublicationIdSchema } from '@/modules/review/domain';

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
  publicationPublicStoreIdentitySchema,
  publicationStoreIdentityForEnvironment,
  publicationStoreIdentitySchema,
  publicationStoreSchema,
  publicStoreIdentityForEnvironment,
  releaseArtifactPathname,
  releaseAssetPathname,
} from './shared';

export const PublicationObjectLedgerSchemaVersion = 2 as const;
export const PUBLICATION_ASSET_CONTENT_TYPE = 'image/webp' as const;
export const PUBLICATION_ARTIFACT_CONTENT_TYPE = 'application/octet-stream' as const;

/** V1 has one logical asset per physical blob within a release. */
export const publicationAssetObjectDescriptorSchemaV1 = z.strictObject({
  kind: z.literal('asset'),
  assetId: assetIdSchema,
  ...normalizedPrivateImageMetadataSchemaV1.shape,
  blurDataURL: workshopImageBlurDataUrlSchema.optional(),
});

export const publicationArtifactObjectDescriptorSchemaV1 = z.strictObject({
  kind: z.literal('artifact'),
  sha256: sha256Schema.nullable(),
  byteLength: z.number()
    .int()
    .positive()
    .max(DYMOD_MAX_ARTIFACT_BYTES)
    .safe()
    .nullable(),
}).superRefine((artifact, context) => {
  if ((artifact.sha256 === null) !== (artifact.byteLength === null)) {
    context.addIssue({
      code: 'custom',
      path: ['sha256'],
      message: 'Artifact hash and byte length must be frozen together',
    });
  }
});

export const publicationObjectDescriptorSchemaV1 = z.discriminatedUnion('kind', [
  publicationAssetObjectDescriptorSchemaV1,
  publicationArtifactObjectDescriptorSchemaV1,
]);

export const publicationObjectDestinationSchemaV1 = z.strictObject({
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
      message: 'Publication download URL must identify the same immutable public object',
    });
  }
});

const publicationObjectIdentityShapeV1 = {
  objectId: publicationObjectIdSchema,
  releasePublicationId: releasePublicationIdSchema,
  ordinal: z.number().int().nonnegative().max(PUBLICATION_MAX_OBJECTS - 1).safe(),
  buildPlanHash: sha256Schema,
  objectInventoryHash: sha256Schema,
  owner: publicationObjectOwnerSchemaV1,
  environment: publicationEnvironmentSchema,
  publicStoreIdentity: publicationPublicStoreIdentitySchema,
  publicOrigin: publicationPublicOriginSchema,
  pathname: publicationObjectPathnameSchema,
  object: publicationObjectDescriptorSchemaV1,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

export const publicationObjectLedgerDataSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    ...publicationObjectIdentityShapeV1,
    status: z.literal('planned'),
    destination: z.null(),
    writtenAt: z.null(),
    verifiedAt: z.null(),
  }),
  z.object({
    ...publicationObjectIdentityShapeV1,
    status: z.literal('written'),
    destination: publicationObjectDestinationSchemaV1,
    writtenAt: z.iso.datetime({ offset: true }),
    verifiedAt: z.null(),
  }),
  z.object({
    ...publicationObjectIdentityShapeV1,
    status: z.literal('verified'),
    destination: publicationObjectDestinationSchemaV1,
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
      message: 'Publication object pathname must derive from its immutable content identity',
    });
  }
  if (ledger.publicStoreIdentity !== publicStoreIdentityForEnvironment(ledger.environment)) {
    context.addIssue({
      code: 'custom',
      path: ['publicStoreIdentity'],
      message: 'Publication object Store must match its deployment environment',
    });
  }
  if (
    ledger.status !== 'planned'
    && ledger.object.kind === 'artifact'
    && (ledger.object.sha256 === null || ledger.object.byteLength === null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['object'],
      message: 'Artifact content identity must be frozen before it is written',
    });
  }

  if (ledger.destination !== null) {
    const expectedUrl = publicationObjectUrl(ledger.publicOrigin, ledger.pathname);
    if (ledger.destination.url !== expectedUrl) {
      context.addIssue({
        code: 'custom',
        path: ['destination', 'url'],
        message: 'Publication object URL must derive from the frozen origin and pathname',
      });
    }
    const expectedContentType = ledger.object.kind === 'asset'
      ? PUBLICATION_ASSET_CONTENT_TYPE
      : PUBLICATION_ARTIFACT_CONTENT_TYPE;
    if (ledger.destination.contentType !== expectedContentType) {
      context.addIssue({
        code: 'custom',
        path: ['destination', 'contentType'],
        message: 'Publication object MIME type must match its immutable object kind',
      });
    }
  }

  const createdAt = Date.parse(ledger.createdAt);
  const updatedAt = Date.parse(ledger.updatedAt);
  const writtenAt = ledger.writtenAt === null ? null : Date.parse(ledger.writtenAt);
  const verifiedAt = ledger.verifiedAt === null ? null : Date.parse(ledger.verifiedAt);
  if (updatedAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Publication object update time cannot precede creation',
    });
  }
  if (writtenAt !== null && writtenAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['writtenAt'],
      message: 'Publication object write time cannot precede creation',
    });
  }
  if (verifiedAt !== null && verifiedAt < (writtenAt ?? createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['verifiedAt'],
      message: 'Publication object verification cannot precede its write',
    });
  }
  if (updatedAt < (verifiedAt ?? writtenAt ?? createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Publication object update time must include its latest state transition',
    });
  }
});

export const publicationObjectLedgerEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  publicationObjectLedgerDataSchemaV1,
);

export const publicationPublicObjectDestinationSchemaV2 = z.strictObject({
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

export const publicationPrivateObjectDestinationSchemaV2 = z.strictObject({
  store: z.literal('private'),
  /** Provider object metadata only; this is not a signed read capability. */
  url: publicationObjectUrlSchema,
  etag: publicationEtagSchema,
  contentType: z.literal(PUBLICATION_ARTIFACT_CONTENT_TYPE),
});

export const publicationObjectDestinationSchemaV2 = z.discriminatedUnion('store', [
  publicationPublicObjectDestinationSchemaV2,
  publicationPrivateObjectDestinationSchemaV2,
]);

const publicationObjectIdentityShapeV2 = {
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
  object: publicationObjectDescriptorSchemaV1,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

export const publicationObjectLedgerDataSchemaV2 = z.discriminatedUnion('status', [
  z.object({
    ...publicationObjectIdentityShapeV2,
    status: z.literal('planned'),
    destination: z.null(),
    writtenAt: z.null(),
    verifiedAt: z.null(),
  }),
  z.object({
    ...publicationObjectIdentityShapeV2,
    status: z.literal('written'),
    destination: publicationObjectDestinationSchemaV2,
    writtenAt: z.iso.datetime({ offset: true }),
    verifiedAt: z.null(),
  }),
  z.object({
    ...publicationObjectIdentityShapeV2,
    status: z.literal('verified'),
    destination: publicationObjectDestinationSchemaV2,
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
  if (
    ledger.status !== 'planned'
    && ledger.object.kind === 'artifact'
    && (ledger.object.sha256 === null || ledger.object.byteLength === null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['object'],
      message: 'Artifact content identity must be frozen before it is written',
    });
  }
  if (ledger.destination !== null) {
    const expectedContentType = ledger.object.kind === 'asset'
      ? PUBLICATION_ASSET_CONTENT_TYPE
      : PUBLICATION_ARTIFACT_CONTENT_TYPE;
    let destinationPathname = '';
    try {
      destinationPathname = new URL(ledger.destination.url).pathname;
    } catch {
      // The URL schema reports the primary issue.
    }
    if (
      ledger.destination.store !== ledger.store
      || ledger.destination.contentType !== expectedContentType
      || destinationPathname !== `/${ledger.pathname}`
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

/**
 * V2 readers retain historical public artifact ledgers so cleanup and
 * migration can use the durable object identity. New writers are stricter:
 * assets remain public while every newly planned artifact is private.
 */
export const publicationObjectLedgerCurrentDataSchemaV2 =
  publicationObjectLedgerDataSchemaV2.superRefine((ledger, context) => {
    if (ledger.object.kind === 'artifact' && ledger.store !== 'private') {
      context.addIssue({
        code: 'custom',
        path: ['store'],
        message: 'Current publication writers must store artifacts privately',
      });
    }
    if (ledger.object.kind === 'asset' && ledger.object.blurDataURL === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['object', 'blurDataURL'],
        message: 'Current publication assets must freeze a valid blurDataURL',
      });
    }
  });

export const publicationObjectLedgerEnvelopeSchemaV2 = createEnvelopeSchema(
  PublicationObjectLedgerSchemaVersion,
  publicationObjectLedgerCurrentDataSchemaV2,
);

function migratePublicationObjectLedgerV1(
  ledger: z.infer<typeof publicationObjectLedgerDataSchemaV1>,
): z.infer<typeof publicationObjectLedgerDataSchemaV2> {
  const { publicStoreIdentity, destination, ...shared } = ledger;
  return publicationObjectLedgerDataSchemaV2.parse({
    ...shared,
    store: 'public',
    storeIdentity: publicStoreIdentity,
    destination: destination === null
      ? null
      : { ...destination, store: 'public' },
  });
}

const publicationObjectLedgerReadCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationObjectLedgerSchemaVersion,
  dataSchema: publicationObjectLedgerDataSchemaV2,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    publicationObjectLedgerEnvelopeSchemaV1,
    publicationObjectLedgerEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? migratePublicationObjectLedgerV1(persisted.data)
    : persisted.data,
});

const publicationObjectLedgerWriterCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationObjectLedgerSchemaVersion,
  dataSchema: publicationObjectLedgerCurrentDataSchemaV2,
  persistedSchema: publicationObjectLedgerEnvelopeSchemaV2,
  migrate: (persisted) => persisted.data,
});

export const publicationObjectLedgerCodec = Object.freeze({
  ...publicationObjectLedgerReadCodec,
  currentSchema: publicationObjectLedgerWriterCodec.currentSchema,
  encode: publicationObjectLedgerWriterCodec.encode,
  encodeJson: publicationObjectLedgerWriterCodec.encodeJson,
});

export type PublicationAssetObjectDescriptorV1 = z.infer<
  typeof publicationAssetObjectDescriptorSchemaV1
>;
export type PublicationArtifactObjectDescriptorV1 = z.infer<
  typeof publicationArtifactObjectDescriptorSchemaV1
>;
export type PublicationObjectDescriptorV1 = z.infer<
  typeof publicationObjectDescriptorSchemaV1
>;
export type PublicationObjectDestinationV1 = z.infer<
  typeof publicationObjectDestinationSchemaV1
>;
export type PublicationObjectLedgerDataV1 = z.infer<
  typeof publicationObjectLedgerDataSchemaV1
>;
export type VerifiedPublicationObjectLedgerDataV1 = Extract<
  PublicationObjectLedgerDataV1,
  { status: 'verified' }
>;
export type PublicationObjectDestinationV2 = z.infer<
  typeof publicationObjectDestinationSchemaV2
>;
export type PublicationObjectLedgerDataV2 = z.infer<
  typeof publicationObjectLedgerDataSchemaV2
>;
export type VerifiedPublicationObjectLedgerDataV2 = Extract<
  PublicationObjectLedgerDataV2,
  { status: 'verified' }
>;
