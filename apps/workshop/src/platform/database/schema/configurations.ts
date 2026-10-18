import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopPublisherProfiles } from './profiles';
import {
  jsSafeNonnegativeIntegerCheck,
  packageVersionCheck,
  sha256Check,
  uuidV7Check,
  versionedObjectEnvelopeCheck,
} from './shared';

export const workshopConfigurations = pgTable('workshop_configurations', {
  configurationId: uuid('configuration_id').primaryKey(),
  ownerProfileId: uuid('owner_profile_id').notNull().references(
    () => workshopPublisherProfiles.profileId,
    { onDelete: 'cascade' },
  ),
  revision: bigint('revision', { mode: 'number' }).notNull().default(0),
  coreVersion: text('core_version').notNull(),
  cardManifestHash: text('card_manifest_hash').notNull(),
  rootIntentEnvelope: jsonb('root_intent_envelope').notNull().$type<unknown>(),
  rootIntentHash: text('root_intent_hash').notNull(),
  rootIntentBytes: bigint('root_intent_bytes', { mode: 'number' }).notNull(),
  lastValidClosureEnvelope: jsonb('last_valid_closure_envelope').notNull().$type<unknown>(),
  closureHash: text('closure_hash').notNull(),
  closureBytes: bigint('closure_bytes', { mode: 'number' }).notNull(),
  catalogHash: text('catalog_hash').notNull(),
  enabledComponentCount: integer('enabled_component_count').notNull(),
  activePackageCount: integer('active_package_count').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
}, (table) => [
  check('workshop_configurations_id_v7', uuidV7Check(table.configurationId)),
  check(
    'workshop_configurations_revision_range',
    jsSafeNonnegativeIntegerCheck(table.revision),
  ),
  check(
    'workshop_configurations_core_version_format',
    packageVersionCheck(table.coreVersion),
  ),
  check(
    'workshop_configurations_card_manifest_hash_format',
    sql`${table.cardManifestHash} ~ '^sha256:[0-9a-f]{64}$'`,
  ),
  check(
    'workshop_configurations_root_intent_envelope',
    sql`(
      ${versionedObjectEnvelopeCheck(table.rootIntentEnvelope)}
      and ${table.rootIntentEnvelope} ->> 'schemaVersion' = '1'
    ) is true`,
  ),
  check(
    'workshop_configurations_last_valid_closure_envelope',
    sql`(
      ${versionedObjectEnvelopeCheck(table.lastValidClosureEnvelope)}
      and ${table.lastValidClosureEnvelope} ->> 'schemaVersion' = '1'
      and ${table.lastValidClosureEnvelope} #>> '{data,status}' = 'resolved'
    ) is true`,
  ),
  check('workshop_configurations_root_hash_format', sha256Check(table.rootIntentHash)),
  check('workshop_configurations_closure_hash_format', sha256Check(table.closureHash)),
  check('workshop_configurations_catalog_hash_format', sha256Check(table.catalogHash)),
  check(
    'workshop_configurations_enabled_component_count_range',
    sql`${table.enabledComponentCount} between 0 and 10000`,
  ),
  check(
    'workshop_configurations_active_package_count_range',
    sql`${table.activePackageCount} between 0 and 10000`,
  ),
  check(
    'workshop_configurations_root_bytes_range',
    sql`${table.rootIntentBytes} between 1 and 1048576`,
  ),
  check(
    'workshop_configurations_closure_bytes_range',
    sql`${table.closureBytes} between 1 and 1048576`,
  ),
  check(
    'workshop_configurations_updated_after_created',
    sql`${table.updatedAt} >= ${table.createdAt}`,
  ),
  index('workshop_configurations_owner_updated_idx')
    .on(table.ownerProfileId, table.updatedAt.desc(), table.configurationId),
]);
