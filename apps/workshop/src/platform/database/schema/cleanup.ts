import {
  check,
  index,
  jsonb,
  pgTable,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopCleanupOutboxTopic } from './enums';
import { uuidV7Check, versionedObjectEnvelopeCheck } from './shared';

/**
 * Commit-to-Queue handoff only. Domain state remains authoritative for every
 * cleanup lifecycle and this row disappears as soon as Queue.send succeeds.
 */
export const workshopCleanupOutbox = pgTable('workshop_cleanup_outbox', {
  outboxId: uuid('outbox_id').primaryKey(),
  topic: workshopCleanupOutboxTopic('topic').notNull(),
  aggregateId: uuid('aggregate_id').notNull(),
  payload: jsonb('payload').notNull().$type<unknown>(),
  availableAt: timestamp('available_at', {
    withTimezone: true,
    mode: 'date',
  }).notNull(),
  createdAt: timestamp('created_at', {
    withTimezone: true,
    mode: 'date',
  }).notNull().defaultNow(),
}, (table) => [
  check('workshop_cleanup_outbox_id_v7', uuidV7Check(table.outboxId)),
  check('workshop_cleanup_outbox_aggregate_id_v7', uuidV7Check(table.aggregateId)),
  check(
    'workshop_cleanup_outbox_payload_envelope',
    versionedObjectEnvelopeCheck(table.payload),
  ),
  unique('workshop_cleanup_outbox_aggregate_unique')
    .on(table.topic, table.aggregateId),
  index('workshop_cleanup_outbox_pending_idx')
    .on(table.topic, table.createdAt, table.outboxId),
]);
