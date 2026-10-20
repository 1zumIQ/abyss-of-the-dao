import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WorkshopCleanupMessageSchemaVersion = 1 as const;

export const WORKSHOP_CLEANUP_OUTBOX_TOPICS = [
  'asset_expiry',
  'asset_gc',
  'publication_cleanup',
] as const;

export type WorkshopCleanupOutboxTopic = (
  typeof WORKSHOP_CLEANUP_OUTBOX_TOPICS[number]
);

/** The module that owns each topic's cleanup work and its failure reports. */
export const WORKSHOP_CLEANUP_TOPIC_OWNERS = Object.freeze({
  asset_expiry: 'assets',
  asset_gc: 'assets',
  publication_cleanup: 'publication',
} as const satisfies Readonly<Record<WorkshopCleanupOutboxTopic, 'assets' | 'publication'>>);

const assetExpiryMessageDataSchemaV1 = z.object({
  outboxId: z.uuidv7(),
  uploadIntentId: z.uuidv7(),
});

export const assetExpiryMessageSchemaV1 = createEnvelopeSchema(
  WorkshopCleanupMessageSchemaVersion,
  assetExpiryMessageDataSchemaV1,
);

export const assetExpiryMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopCleanupMessageSchemaVersion,
  dataSchema: assetExpiryMessageDataSchemaV1,
  persistedSchema: assetExpiryMessageSchemaV1,
  migrate: (persisted) => persisted.data,
});

const assetGcMessageDataSchemaV1 = z.object({
  outboxId: z.uuidv7(),
  privateObjectId: z.uuidv7(),
});

export const assetGcMessageSchemaV1 = createEnvelopeSchema(
  WorkshopCleanupMessageSchemaVersion,
  assetGcMessageDataSchemaV1,
);

export const assetGcMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopCleanupMessageSchemaVersion,
  dataSchema: assetGcMessageDataSchemaV1,
  persistedSchema: assetGcMessageSchemaV1,
  migrate: (persisted) => persisted.data,
});

const publicationCleanupMessageDataSchemaV1 = z.object({
  outboxId: z.uuidv7(),
  cleanupBatchId: z.uuidv7(),
});

export const publicationCleanupMessageSchemaV1 = createEnvelopeSchema(
  WorkshopCleanupMessageSchemaVersion,
  publicationCleanupMessageDataSchemaV1,
);

export const publicationCleanupMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopCleanupMessageSchemaVersion,
  dataSchema: publicationCleanupMessageDataSchemaV1,
  persistedSchema: publicationCleanupMessageSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type AssetExpiryMessageV1 = z.infer<typeof assetExpiryMessageSchemaV1>;
export type AssetGcMessageV1 = z.infer<typeof assetGcMessageSchemaV1>;
export type PublicationCleanupMessageV1 = z.infer<
  typeof publicationCleanupMessageSchemaV1
>;
