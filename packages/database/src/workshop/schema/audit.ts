import { index, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

import { workshopPackages } from './packages';
import { workshopPublisherProfiles } from './profiles';

export const workshopPackageAuditEvents = pgTable('workshop_package_audit_events', {
  eventId: uuid('event_id').primaryKey(),
  packageRecordId: uuid('package_record_id').notNull().references(
    () => workshopPackages.packageRecordId,
    { onDelete: 'cascade' },
  ),
  eventType: text('event_type').notNull(),
  actorProfileId: uuid('actor_profile_id').references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'restrict' },
  ),
  detailsEnvelope: jsonb('details_envelope').notNull().$type<unknown>(),
  occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  unique('workshop_package_audit_events_review_actor_unique').on(
    table.eventId,
    table.packageRecordId,
    table.actorProfileId,
  ),
  index('workshop_package_audit_events_package_time_idx')
    .on(table.packageRecordId, table.occurredAt),
]);
