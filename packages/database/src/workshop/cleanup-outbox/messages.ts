import 'server-only';

import { workshopCleanupOutboxTopic } from '@daoyuan/database/workshop/schema';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

const WorkshopCleanupMessageSchemaVersion = 1 as const;

/** Every cleanup topic, in the database enum's order; the enum is the one list. */
export const WORKSHOP_CLEANUP_OUTBOX_TOPICS = workshopCleanupOutboxTopic.enumValues;

export type WorkshopCleanupOutboxTopic = (typeof WORKSHOP_CLEANUP_OUTBOX_TOPICS)[number];

/** Cloudflare Queues delay a message by at most 24 hours. */
const MAX_QUEUE_DELAY_SECONDS = 24 * 60 * 60;

/** A wait as whole Queue delay seconds, rounded up and capped; a due wait is zero or less. */
export function workshopQueueDelaySeconds(waitMs: number): number {
  return Math.min(MAX_QUEUE_DELAY_SECONDS, Math.ceil(waitMs / 1_000));
}

/** The module that owns each topic's cleanup work and its failure reports. */
export const WORKSHOP_CLEANUP_TOPIC_OWNERS = Object.freeze({
  asset_expiry: 'assets',
  asset_gc: 'assets',
  publication_cleanup: 'publication',
  script_review_report_cleanup: 'script_review',
} as const satisfies Readonly<Record<
  WorkshopCleanupOutboxTopic,
  'assets' | 'publication' | 'script_review'
>>);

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

const scriptReviewReportCleanupMessageDataSchemaV1 = z.object({
  outboxId: z.uuidv7(),
  packageRecordId: z.uuidv7(),
});

export const scriptReviewReportCleanupMessageCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupMessageSchemaVersion,
  dataSchema: scriptReviewReportCleanupMessageDataSchemaV1,
});
