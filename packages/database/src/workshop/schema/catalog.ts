import { sql } from 'drizzle-orm';
import { bigint, boolean, check, pgSequence, pgTable, uuid } from 'drizzle-orm/pg-core';

// Unlike a transactional counter, sequence values are never reused on rollback.
export const workshopTrustedCatalogRevisionSequence = pgSequence(
  'workshop_trusted_catalog_revision_seq',
  { startWith: '1', minValue: '1', increment: '1', cycle: false },
);

/** Transactional identity of the six tables read by the trusted catalog loader. */
export const workshopTrustedCatalogIdentity = pgTable('workshop_trusted_catalog_identity', {
  singleton: boolean('singleton').primaryKey().default(true),
  databaseId: uuid('database_id').notNull().defaultRandom(),
  revision: bigint('revision', { mode: 'bigint' }).notNull()
    .default(sql`nextval('workshop_trusted_catalog_revision_seq')`),
}, (table) => [
  check('workshop_trusted_catalog_identity_singleton', sql`${table.singleton}`),
  check('workshop_trusted_catalog_identity_revision', sql`${table.revision} > 0`),
]);
