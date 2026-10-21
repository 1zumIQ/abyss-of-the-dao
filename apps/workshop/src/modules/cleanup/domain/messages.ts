import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

const WorkshopCleanupMessageSchemaVersion = 1 as const;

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

export const assetExpiryMessageCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupMessageSchemaVersion,
  dataSchema: assetExpiryMessageDataSchemaV1,
});

const assetGcMessageDataSchemaV1 = z.object({
  outboxId: z.uuidv7(),
  privateObjectId: z.uuidv7(),
});

export const assetGcMessageCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupMessageSchemaVersion,
  dataSchema: assetGcMessageDataSchemaV1,
});

const publicationCleanupMessageDataSchemaV1 = z.object({
  outboxId: z.uuidv7(),
  cleanupBatchId: z.uuidv7(),
});

export const publicationCleanupMessageCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupMessageSchemaVersion,
  dataSchema: publicationCleanupMessageDataSchemaV1,
});
