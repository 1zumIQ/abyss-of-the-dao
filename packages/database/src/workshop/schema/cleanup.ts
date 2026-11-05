import { index, jsonb, pgTable, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

import { workshopCleanupOutboxTopic } from './enums';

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
  unique('workshop_cleanup_outbox_aggregate_unique')
    .on(table.topic, table.aggregateId),
  index('workshop_cleanup_outbox_pending_idx')
    .on(table.topic, table.createdAt, table.outboxId),
]);
