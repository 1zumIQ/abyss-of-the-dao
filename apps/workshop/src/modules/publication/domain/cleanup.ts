import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { sha256Schema } from '@/modules/content/domain';
import { releasePublicationIdSchema } from '@/modules/review/domain';

import {
  PUBLICATION_ARTIFACT_CONTENT_TYPE,
  PUBLICATION_ASSET_CONTENT_TYPE,
  publicationObjectDescriptorSchemaV1,
  publicationObjectDestinationSchemaV1,
} from './object-ledger';
import {
  PUBLICATION_MAX_OBJECTS,
  blobCleanupBatchIdSchema,
  blobCleanupItemIdSchema,
  publicationEnvironmentSchema,
  publicationFailureEnvelopeSchemaV1,
  publicationDownloadUrlMatchesObjectUrl,
  publicationEtagSchema,
  publicationObjectDownloadUrlSchema,
  publicationObjectIdSchema,
  publicationObjectOwnerSchemaV1,
  publicationObjectPathnameSchema,
  publicationObjectUrlSchema,
  publicationPublicOriginSchema,
  publicationPublicStoreIdentitySchema,
  publicationStoreIdentityForEnvironment,
  publicationStoreIdentitySchema,
  publicationStoreSchema,
  publicationWorkflowRunIdSchema,
  publicStoreIdentityForEnvironment,
  releaseArtifactPathname,
  releaseAssetPathname,
} from './shared';

export const BlobCleanupWorkflowRunSchemaVersion = 1 as const;
export const BlobCleanupBatchSchemaVersion = 2 as const;
export const BlobCleanupItemSchemaVersion = 3 as const;
export const REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE = 'application/json' as const;
export const BLOB_CLEANUP_MAX_ITEMS_V1 = PUBLICATION_MAX_OBJECTS;
export const BLOB_CLEANUP_MAX_ITEMS = PUBLICATION_MAX_OBJECTS + 1;

export const blobCleanupWorkflowRunDataSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    cleanupBatchId: blobCleanupBatchIdSchema,
    sourceReleasePublicationId: releasePublicationIdSchema,
    workflowRunId: publicationWorkflowRunIdSchema,
    status: z.literal('active'),
    registeredAt: z.iso.datetime({ offset: true }),
    terminalAt: z.null(),
  }),
  z.object({
    cleanupBatchId: blobCleanupBatchIdSchema,
    sourceReleasePublicationId: releasePublicationIdSchema,
    workflowRunId: publicationWorkflowRunIdSchema,
    status: z.literal('terminal'),
    registeredAt: z.iso.datetime({ offset: true }),
    terminalAt: z.iso.datetime({ offset: true }),
  }),
]).superRefine((run, context) => {
  if (
    run.terminalAt !== null
    && Date.parse(run.terminalAt) < Date.parse(run.registeredAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['terminalAt'],
      message: 'Workflow terminal evidence cannot predate run registration',
    });
  }
});

export const blobCleanupWorkflowRunEnvelopeSchemaV1 = createEnvelopeSchema(
  BlobCleanupWorkflowRunSchemaVersion,
  blobCleanupWorkflowRunDataSchemaV1,
);

export const blobCleanupWorkflowRunCodec = createVersionedEnvelopeCodec({
  schemaVersion: BlobCleanupWorkflowRunSchemaVersion,
  dataSchema: blobCleanupWorkflowRunDataSchemaV1,
  persistedSchema: blobCleanupWorkflowRunEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const blobCleanupBatchStatusSchema = z.enum([
  'waiting_for_workflows',
  'pending',
  'running',
  'failed',
  'succeeded',
]);

function createBlobCleanupBatchDataSchema(maxItems: number) {
  const identityShape = {
    cleanupBatchId: blobCleanupBatchIdSchema,
    sourcePackageRecordId: z.uuidv7(),
    sourceReleasePublicationIds: z.array(releasePublicationIdSchema)
      .min(1)
      .refine(
        (ids) => ids.every((id, index) => index === 0 || ids[index - 1] < id),
        'Cleanup source publication IDs must be unique and canonical',
      ),
    environment: publicationEnvironmentSchema,
    publicStoreIdentity: publicationPublicStoreIdentitySchema,
    workflowRuns: z.array(blobCleanupWorkflowRunDataSchemaV1)
      .refine(
        (runs) => runs.every((run, index) => (
          index === 0 || runs[index - 1].workflowRunId < run.workflowRunId
        )),
        'Cleanup Workflow runs must be unique and canonical',
      ),
    itemCount: z.number().int().nonnegative().max(maxItems).safe(),
    deletedItemCount: z.number().int().nonnegative().max(maxItems).safe(),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  } as const;
  return z.discriminatedUnion('status', [
    z.object({
      ...identityShape,
      status: z.literal('waiting_for_workflows'),
      startedAt: z.null(),
      finishedAt: z.null(),
      failure: z.null(),
    }),
    z.object({
      ...identityShape,
      status: z.literal('pending'),
      startedAt: z.null(),
      finishedAt: z.null(),
      failure: z.null(),
    }),
    z.object({
      ...identityShape,
      status: z.literal('running'),
      startedAt: z.iso.datetime({ offset: true }),
      finishedAt: z.null(),
      failure: z.null(),
    }),
    z.object({
      ...identityShape,
      status: z.literal('failed'),
      startedAt: z.iso.datetime({ offset: true }),
      finishedAt: z.iso.datetime({ offset: true }),
      failure: publicationFailureEnvelopeSchemaV1,
    }),
    z.object({
      ...identityShape,
      status: z.literal('succeeded'),
      startedAt: z.iso.datetime({ offset: true }),
      finishedAt: z.iso.datetime({ offset: true }),
      failure: z.null(),
    }),
  ]).superRefine((batch, context) => {
  if (batch.deletedItemCount > batch.itemCount) {
    context.addIssue({
      code: 'custom',
      path: ['deletedItemCount'],
      message: 'Deleted cleanup item count cannot exceed the batch inventory',
    });
  }
  if (batch.status === 'succeeded' && batch.deletedItemCount !== batch.itemCount) {
    context.addIssue({
      code: 'custom',
      path: ['deletedItemCount'],
      message: 'A succeeded cleanup batch must confirm every object absent',
    });
  }
  if (batch.publicStoreIdentity !== publicStoreIdentityForEnvironment(batch.environment)) {
    context.addIssue({
      code: 'custom',
      path: ['publicStoreIdentity'],
      message: 'Cleanup Store must match its isolated environment',
    });
  }
  const publicationIds = new Set(batch.sourceReleasePublicationIds);
  if (batch.workflowRuns.some((run) => (
    run.cleanupBatchId !== batch.cleanupBatchId
    || !publicationIds.has(run.sourceReleasePublicationId)
  ))) {
    context.addIssue({
      code: 'custom',
      path: ['workflowRuns'],
      message: 'Cleanup Workflow runs must belong to this batch and source publication set',
    });
  }
  const hasActiveRun = batch.workflowRuns.some((run) => run.status === 'active');
  if (
    (batch.status === 'waiting_for_workflows' && !hasActiveRun)
    || (batch.status !== 'waiting_for_workflows' && hasActiveRun)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['workflowRuns'],
      message: 'Cleanup may leave its waiting state only after every Workflow run is terminal',
    });
  }

  const createdAt = Date.parse(batch.createdAt);
  const updatedAt = Date.parse(batch.updatedAt);
  const startedAt = batch.startedAt === null ? null : Date.parse(batch.startedAt);
  const finishedAt = batch.finishedAt === null ? null : Date.parse(batch.finishedAt);
  if (updatedAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Cleanup batch update cannot predate creation',
    });
  }
  if (startedAt !== null && startedAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['startedAt'],
      message: 'Cleanup cannot start before its durable batch is created',
    });
  }
  if (finishedAt !== null && finishedAt < (startedAt ?? createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['finishedAt'],
      message: 'Cleanup cannot finish before it starts',
    });
  }
  if (updatedAt < (finishedAt ?? startedAt ?? createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Cleanup batch update must include its latest transition',
    });
  }
  });
}

export const blobCleanupBatchDataSchemaV1 = createBlobCleanupBatchDataSchema(
  BLOB_CLEANUP_MAX_ITEMS_V1,
);

export const blobCleanupBatchDataSchemaV2 = createBlobCleanupBatchDataSchema(
  BLOB_CLEANUP_MAX_ITEMS,
);

export const blobCleanupBatchEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  blobCleanupBatchDataSchemaV1,
);

export const blobCleanupBatchEnvelopeSchemaV2 = createEnvelopeSchema(
  BlobCleanupBatchSchemaVersion,
  blobCleanupBatchDataSchemaV2,
);

export const blobCleanupBatchCodec = createVersionedEnvelopeCodec({
  schemaVersion: BlobCleanupBatchSchemaVersion,
  dataSchema: blobCleanupBatchDataSchemaV2,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    blobCleanupBatchEnvelopeSchemaV1,
    blobCleanupBatchEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => persisted.data,
});

export const blobCleanupItemStatusSchema = z.enum([
  'pending',
  'deleting',
  'failed',
  'deleted',
]);

const blobCleanupItemIdentityShapeV1 = {
  cleanupItemId: blobCleanupItemIdSchema,
  cleanupBatchId: blobCleanupBatchIdSchema,
  sourceReleasePublicationId: releasePublicationIdSchema,
  sourceObjectId: publicationObjectIdSchema,
  ordinal: z.number().int().nonnegative().max(PUBLICATION_MAX_OBJECTS - 1).safe(),
  buildPlanHash: sha256Schema,
  objectInventoryHash: sha256Schema,
  environment: publicationEnvironmentSchema,
  publicStoreIdentity: publicationPublicStoreIdentitySchema,
  publicOrigin: publicationPublicOriginSchema,
  owner: publicationObjectOwnerSchemaV1,
  pathname: publicationObjectPathnameSchema,
  object: publicationObjectDescriptorSchemaV1,
  destination: publicationObjectDestinationSchemaV1.nullable(),
  attemptCount: z.number().int().nonnegative().safe(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

export const blobCleanupItemDataSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    ...blobCleanupItemIdentityShapeV1,
    status: z.literal('pending'),
    nextAttemptAt: z.iso.datetime({ offset: true }).nullable(),
    deletedAt: z.null(),
    failure: z.null(),
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV1,
    status: z.literal('deleting'),
    nextAttemptAt: z.null(),
    deletedAt: z.null(),
    failure: z.null(),
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV1,
    status: z.literal('failed'),
    nextAttemptAt: z.iso.datetime({ offset: true }).nullable(),
    deletedAt: z.null(),
    failure: publicationFailureEnvelopeSchemaV1,
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV1,
    status: z.literal('deleted'),
    nextAttemptAt: z.null(),
    deletedAt: z.iso.datetime({ offset: true }),
    failure: z.null(),
  }),
]).superRefine((item, context) => {
  const expectedPathname = item.object.kind === 'artifact'
    ? releaseArtifactPathname(item.owner.packageRecordId, item.owner.version)
    : releaseAssetPathname(
        item.owner.packageRecordId,
        item.owner.version,
        item.object.sha256,
      );
  if (item.pathname !== expectedPathname) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Cleanup item must preserve the exact publication object pathname',
    });
  }
  if (item.publicStoreIdentity !== publicStoreIdentityForEnvironment(item.environment)) {
    context.addIssue({
      code: 'custom',
      path: ['publicStoreIdentity'],
      message: 'Cleanup item Store must match its isolated environment',
    });
  }
  if (item.destination !== null) {
    const actualUrl = new URL(item.destination.url);
    const expectedContentType = item.object.kind === 'asset'
      ? PUBLICATION_ASSET_CONTENT_TYPE
      : PUBLICATION_ARTIFACT_CONTENT_TYPE;
    if (
      actualUrl.pathname !== `/${item.pathname}`
      || !publicationDownloadUrlMatchesObjectUrl(
        item.destination.url,
        item.destination.downloadUrl,
      )
      || item.destination.contentType !== expectedContentType
      || (item.object.kind === 'artifact' && item.object.sha256 === null)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['destination'],
        message: 'Cleanup must preserve the complete verified public object identity',
      });
    }
  }
  if (
    item.status === 'deleting'
    && (
      item.destination === null
      || (item.object.kind === 'artifact' && item.object.sha256 === null)
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['destination'],
      message: 'Conditional deletion requires a complete verified identity and ETag',
    });
  }
  if (item.status !== 'pending' && item.attemptCount === 0) {
    context.addIssue({
      code: 'custom',
      path: ['attemptCount'],
      message: 'A cleanup transition requires at least one recorded attempt',
    });
  }

  const createdAt = Date.parse(item.createdAt);
  const updatedAt = Date.parse(item.updatedAt);
  const deletedAt = item.deletedAt === null ? null : Date.parse(item.deletedAt);
  if (updatedAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Cleanup item update time cannot precede creation',
    });
  }
  if (deletedAt !== null && deletedAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['deletedAt'],
      message: 'Cleanup deletion confirmation cannot precede item creation',
    });
  }
  if (updatedAt < (deletedAt ?? createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Cleanup item update must include its latest transition',
    });
  }
});

const registryReleaseDocumentPathnameSchema = z.string().regex(
  /^packages\/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/releases\/(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\/release-document\.json$/u,
  'Registry ReleaseDocument cleanup pathname must be canonical',
);

export const blobCleanupObjectPathnameSchemaV2 = z.union([
  publicationObjectPathnameSchema,
  registryReleaseDocumentPathnameSchema,
]);

export function blobCleanupObjectUrlV2(origin: string, pathname: string): string {
  const parsedOrigin = publicationPublicOriginSchema.parse(origin);
  const parsedPathname = blobCleanupObjectPathnameSchemaV2.parse(pathname);
  return publicationObjectUrlSchema.parse(`${parsedOrigin}/${parsedPathname}`);
}

export const registryReleaseDocumentCleanupObjectSchemaV2 = z.strictObject({
  kind: z.literal('registry_release_document'),
  sha256: sha256Schema,
  byteLength: z.number().int().positive().safe(),
  mediaType: z.literal(REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE),
});

export const blobCleanupObjectDescriptorSchemaV2 = z.discriminatedUnion('kind', [
  ...publicationObjectDescriptorSchemaV1.options,
  registryReleaseDocumentCleanupObjectSchemaV2,
]);

export const blobCleanupObjectDestinationSchemaV2 = z.strictObject({
  url: publicationObjectUrlSchema,
  downloadUrl: publicationObjectDownloadUrlSchema,
  etag: publicationEtagSchema,
  contentType: z.enum([
    PUBLICATION_ASSET_CONTENT_TYPE,
    PUBLICATION_ARTIFACT_CONTENT_TYPE,
    REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  ]),
}).superRefine((destination, context) => {
  if (!publicationDownloadUrlMatchesObjectUrl(destination.url, destination.downloadUrl)) {
    context.addIssue({
      code: 'custom',
      path: ['downloadUrl'],
      message: 'Cleanup download URL must identify the same immutable public object',
    });
  }
});

const blobCleanupItemIdentityShapeV2 = {
  cleanupItemId: blobCleanupItemIdSchema,
  cleanupBatchId: blobCleanupBatchIdSchema,
  sourceReleasePublicationId: releasePublicationIdSchema,
  sourceObjectId: publicationObjectIdSchema,
  ordinal: z.number().int().nonnegative().max(PUBLICATION_MAX_OBJECTS).safe(),
  buildPlanHash: sha256Schema.nullable(),
  objectInventoryHash: sha256Schema.nullable(),
  environment: publicationEnvironmentSchema,
  publicStoreIdentity: publicationPublicStoreIdentitySchema,
  publicOrigin: publicationPublicOriginSchema,
  owner: publicationObjectOwnerSchemaV1,
  pathname: blobCleanupObjectPathnameSchemaV2,
  object: blobCleanupObjectDescriptorSchemaV2,
  destination: blobCleanupObjectDestinationSchemaV2.nullable(),
  attemptCount: z.number().int().nonnegative().safe(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

export const blobCleanupItemDataSchemaV2 = z.discriminatedUnion('status', [
  z.object({
    ...blobCleanupItemIdentityShapeV2,
    status: z.literal('pending'),
    nextAttemptAt: z.iso.datetime({ offset: true }).nullable(),
    deletedAt: z.null(),
    failure: z.null(),
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV2,
    status: z.literal('deleting'),
    nextAttemptAt: z.null(),
    deletedAt: z.null(),
    failure: z.null(),
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV2,
    status: z.literal('failed'),
    nextAttemptAt: z.iso.datetime({ offset: true }).nullable(),
    deletedAt: z.null(),
    failure: publicationFailureEnvelopeSchemaV1,
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV2,
    status: z.literal('deleted'),
    nextAttemptAt: z.null(),
    deletedAt: z.iso.datetime({ offset: true }),
    failure: z.null(),
  }),
]).superRefine((item, context) => {
  const releaseDocument = item.object.kind === 'registry_release_document';
  const expectedPathname = item.object.kind === 'artifact'
    ? releaseArtifactPathname(item.owner.packageRecordId, item.owner.version)
    : item.object.kind === 'asset'
      ? releaseAssetPathname(
          item.owner.packageRecordId,
          item.owner.version,
          item.object.sha256,
        )
      : `packages/${item.owner.packageRecordId}/releases/${item.owner.version}/release-document.json`;
  if (item.pathname !== expectedPathname) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Cleanup item must preserve the exact public object pathname',
    });
  }
  if (
    releaseDocument
      ? item.buildPlanHash !== null || item.objectInventoryHash !== null
      : item.buildPlanHash === null || item.objectInventoryHash === null
  ) {
    context.addIssue({
      code: 'custom',
      path: ['buildPlanHash'],
      message: 'Only publication objects carry publication build identities',
    });
  }
  if (item.publicStoreIdentity !== publicStoreIdentityForEnvironment(item.environment)) {
    context.addIssue({
      code: 'custom',
      path: ['publicStoreIdentity'],
      message: 'Cleanup item Store must match its isolated environment',
    });
  }
  if (item.destination !== null) {
    const actualUrl = new URL(item.destination.url);
    const expectedContentType = item.object.kind === 'asset'
      ? PUBLICATION_ASSET_CONTENT_TYPE
      : item.object.kind === 'artifact'
        ? PUBLICATION_ARTIFACT_CONTENT_TYPE
        : REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE;
    if (
      actualUrl.pathname !== `/${item.pathname}`
      || !publicationDownloadUrlMatchesObjectUrl(
        item.destination.url,
        item.destination.downloadUrl,
      )
      || item.destination.contentType !== expectedContentType
      || (item.object.kind === 'artifact' && item.object.sha256 === null)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['destination'],
        message: 'Cleanup must preserve the complete verified public object identity',
      });
    }
  }
  if (
    item.status === 'deleting'
    && (
      item.destination === null
      || (item.object.kind === 'artifact' && item.object.sha256 === null)
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['destination'],
      message: 'Conditional deletion requires a complete verified identity and ETag',
    });
  }
  if (item.status !== 'pending' && item.attemptCount === 0) {
    context.addIssue({
      code: 'custom',
      path: ['attemptCount'],
      message: 'A cleanup transition requires at least one recorded attempt',
    });
  }

  const createdAt = Date.parse(item.createdAt);
  const updatedAt = Date.parse(item.updatedAt);
  const deletedAt = item.deletedAt === null ? null : Date.parse(item.deletedAt);
  if (updatedAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Cleanup item update time cannot precede creation',
    });
  }
  if (deletedAt !== null && deletedAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['deletedAt'],
      message: 'Cleanup deletion confirmation cannot precede item creation',
    });
  }
  if (updatedAt < (deletedAt ?? createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Cleanup item update must include its latest transition',
    });
  }
});

export const blobCleanupItemEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  blobCleanupItemDataSchemaV1,
);

export const blobCleanupItemEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  blobCleanupItemDataSchemaV2,
);

export const blobCleanupPublicObjectDestinationSchemaV3 = z.strictObject({
  store: z.literal('public'),
  url: publicationObjectUrlSchema,
  downloadUrl: publicationObjectDownloadUrlSchema,
  etag: publicationEtagSchema,
  contentType: z.enum([
    PUBLICATION_ASSET_CONTENT_TYPE,
    PUBLICATION_ARTIFACT_CONTENT_TYPE,
    REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  ]),
}).superRefine((destination, context) => {
  if (!publicationDownloadUrlMatchesObjectUrl(destination.url, destination.downloadUrl)) {
    context.addIssue({
      code: 'custom',
      path: ['downloadUrl'],
      message: 'Public cleanup URL pair must identify one immutable object',
    });
  }
});

export const blobCleanupPrivateObjectDestinationSchemaV3 = z.strictObject({
  store: z.literal('private'),
  url: publicationObjectUrlSchema,
  etag: publicationEtagSchema,
  contentType: z.literal(PUBLICATION_ARTIFACT_CONTENT_TYPE),
});

export const blobCleanupObjectDestinationSchemaV3 = z.discriminatedUnion('store', [
  blobCleanupPublicObjectDestinationSchemaV3,
  blobCleanupPrivateObjectDestinationSchemaV3,
]);

const blobCleanupItemIdentityShapeV3 = {
  cleanupItemId: blobCleanupItemIdSchema,
  cleanupBatchId: blobCleanupBatchIdSchema,
  sourceReleasePublicationId: releasePublicationIdSchema,
  sourceObjectId: publicationObjectIdSchema,
  ordinal: z.number().int().nonnegative().max(PUBLICATION_MAX_OBJECTS).safe(),
  buildPlanHash: sha256Schema.nullable(),
  objectInventoryHash: sha256Schema.nullable(),
  environment: publicationEnvironmentSchema,
  store: publicationStoreSchema,
  storeIdentity: publicationStoreIdentitySchema,
  publicOrigin: publicationPublicOriginSchema,
  owner: publicationObjectOwnerSchemaV1,
  pathname: blobCleanupObjectPathnameSchemaV2,
  object: blobCleanupObjectDescriptorSchemaV2,
  destination: blobCleanupObjectDestinationSchemaV3.nullable(),
  attemptCount: z.number().int().nonnegative().safe(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

export const blobCleanupItemDataSchemaV3 = z.discriminatedUnion('status', [
  z.object({
    ...blobCleanupItemIdentityShapeV3,
    status: z.literal('pending'),
    nextAttemptAt: z.iso.datetime({ offset: true }).nullable(),
    deletedAt: z.null(),
    failure: z.null(),
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV3,
    status: z.literal('deleting'),
    nextAttemptAt: z.null(),
    deletedAt: z.null(),
    failure: z.null(),
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV3,
    status: z.literal('failed'),
    nextAttemptAt: z.iso.datetime({ offset: true }).nullable(),
    deletedAt: z.null(),
    failure: publicationFailureEnvelopeSchemaV1,
  }),
  z.object({
    ...blobCleanupItemIdentityShapeV3,
    status: z.literal('deleted'),
    nextAttemptAt: z.null(),
    deletedAt: z.iso.datetime({ offset: true }),
    failure: z.null(),
  }),
]).superRefine((item, context) => {
  const releaseDocument = item.object.kind === 'registry_release_document';
  const expectedPathname = item.object.kind === 'artifact'
    ? releaseArtifactPathname(item.owner.packageRecordId, item.owner.version)
    : item.object.kind === 'asset'
      ? releaseAssetPathname(
          item.owner.packageRecordId,
          item.owner.version,
          item.object.sha256,
        )
      : `packages/${item.owner.packageRecordId}/releases/${item.owner.version}/release-document.json`;
  if (item.pathname !== expectedPathname) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Cleanup item must preserve the exact object pathname',
    });
  }
  if (
    releaseDocument
      ? item.buildPlanHash !== null || item.objectInventoryHash !== null
      : item.buildPlanHash === null || item.objectInventoryHash === null
  ) {
    context.addIssue({
      code: 'custom',
      path: ['buildPlanHash'],
      message: 'Only publication objects carry publication build identities',
    });
  }
  if (
    (item.object.kind !== 'artifact' && item.store !== 'public')
    || item.storeIdentity !== publicationStoreIdentityForEnvironment(
      item.environment,
      item.store,
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['store'],
      message: 'Cleanup Store must match its object kind and isolated environment',
    });
  }
  if (item.destination !== null) {
    const actualUrl = new URL(item.destination.url);
    const expectedContentType = item.object.kind === 'asset'
      ? PUBLICATION_ASSET_CONTENT_TYPE
      : item.object.kind === 'artifact'
        ? PUBLICATION_ARTIFACT_CONTENT_TYPE
        : REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE;
    if (
      item.destination.store !== item.store
      || actualUrl.pathname !== `/${item.pathname}`
      || item.destination.contentType !== expectedContentType
      || (item.object.kind === 'artifact' && item.object.sha256 === null)
      || (
        item.destination.store === 'public'
        && !publicationDownloadUrlMatchesObjectUrl(
          item.destination.url,
          item.destination.downloadUrl,
        )
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['destination'],
        message: 'Cleanup must preserve one complete immutable object identity',
      });
    }
  }
  if (
    item.status === 'deleting'
    && (
      item.destination === null
      || (item.object.kind === 'artifact' && item.object.sha256 === null)
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['destination'],
      message: 'Conditional deletion requires a complete verified identity and ETag',
    });
  }
  if (item.status !== 'pending' && item.attemptCount === 0) {
    context.addIssue({
      code: 'custom',
      path: ['attemptCount'],
      message: 'A cleanup transition requires at least one recorded attempt',
    });
  }

  const createdAt = Date.parse(item.createdAt);
  const updatedAt = Date.parse(item.updatedAt);
  const deletedAt = item.deletedAt === null ? null : Date.parse(item.deletedAt);
  if (
    updatedAt < createdAt
    || (deletedAt !== null && deletedAt < createdAt)
    || updatedAt < (deletedAt ?? createdAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Cleanup item lifecycle timestamps must be monotonic',
    });
  }
});

export const blobCleanupItemEnvelopeSchemaV3 = createEnvelopeSchema(
  BlobCleanupItemSchemaVersion,
  blobCleanupItemDataSchemaV3,
);

function migrateCleanupItemToV3(
  item: z.infer<typeof blobCleanupItemDataSchemaV1>
    | z.infer<typeof blobCleanupItemDataSchemaV2>,
): z.infer<typeof blobCleanupItemDataSchemaV3> {
  const { publicStoreIdentity, destination, ...shared } = item;
  return blobCleanupItemDataSchemaV3.parse({
    ...shared,
    store: 'public',
    storeIdentity: publicStoreIdentity,
    destination: destination === null
      ? null
      : { ...destination, store: 'public' },
  });
}

export const blobCleanupItemCodec = createVersionedEnvelopeCodec({
  schemaVersion: BlobCleanupItemSchemaVersion,
  dataSchema: blobCleanupItemDataSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    blobCleanupItemEnvelopeSchemaV1,
    blobCleanupItemEnvelopeSchemaV2,
    blobCleanupItemEnvelopeSchemaV3,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 3
    ? persisted.data
    : migrateCleanupItemToV3(persisted.data),
});

export type BlobCleanupWorkflowRunDataV1 = z.infer<
  typeof blobCleanupWorkflowRunDataSchemaV1
>;
export type BlobCleanupBatchDataV1 = z.infer<typeof blobCleanupBatchDataSchemaV1>;
export type BlobCleanupBatchDataV2 = z.infer<typeof blobCleanupBatchDataSchemaV2>;
export type BlobCleanupItemDataV1 = z.infer<typeof blobCleanupItemDataSchemaV1>;
export type BlobCleanupItemDataV2 = z.infer<typeof blobCleanupItemDataSchemaV2>;
export type BlobCleanupItemDataV3 = z.infer<typeof blobCleanupItemDataSchemaV3>;
export type BlobCleanupObjectDestinationV3 = z.infer<
  typeof blobCleanupObjectDestinationSchemaV3
>;
