import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopPackageEntryIdentities } from './packages';
import { workshopPublisherProfiles } from './profiles';
import { workshopPackageReleases } from './publication';

export const wikiEntryVisibility = pgEnum('workshop_wiki_entry_visibility', ['listed', 'hidden']);

export const wikiEntryContentAuthor = pgEnum('workshop_wiki_entry_content_author', ['agent', 'human']);

/**
 * The selected immutable manifest of each builtin Dataset. A publication reads
 * these references to rebuild the complete catalog without reading KV.
 */
export const wikiBuiltinDatasets = pgTable('workshop_wiki_builtin_datasets', {
  datasetId: text('dataset_id').primaryKey(),
  manifestRevision: text('manifest_revision').notNull(),
  selectedAt: timestamp('selected_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
});

/**
 * Permanent editorial history. The revision ID is the operation ID of the
 * selection that committed it, so a retried request finds its own revision.
 * The document is validated by the Wiki entry document codec, not by SQL.
 */
export const wikiEntryRevisions = pgTable(
  'workshop_wiki_entry_revisions',
  {
    revisionId: uuid('revision_id').primaryKey(),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => workshopPackageEntryIdentities.entryId, { onDelete: 'restrict' }),
    parentRevisionId: uuid('parent_revision_id'),
    sourceReleaseId: uuid('source_release_id')
      .notNull()
      .references(() => workshopPackageReleases.releaseId, { onDelete: 'restrict' }),
    document: jsonb('document').notNull().$type<unknown>(),
    contentAuthor: wikiEntryContentAuthor('content_author').notNull(),
    /** The human editor of the content; null for Agent content. */
    contentAuthorProfileId: uuid('content_author_profile_id')
      .references(() => workshopPublisherProfiles.profileId, { onDelete: 'restrict' }),
    /** Model and writing-rule revision of Agent content; null for human content. */
    contentModel: text('content_model'),
    contentWritingRuleRevision: text('content_writing_rule_revision'),
    /** Who performed this operation; null for an automatic run. */
    actorProfileId: uuid('actor_profile_id')
      .references(() => workshopPublisherProfiles.profileId, { onDelete: 'restrict' }),
    visibility: wikiEntryVisibility('visibility').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'workshop_wiki_entry_revisions_parent_fk',
      columns: [table.parentRevisionId, table.entryId],
      foreignColumns: [table.revisionId, table.entryId],
    }).onDelete('restrict'),
    // Target of the composite keys that bind a head or parent to its entry.
    unique('workshop_wiki_entry_revisions_revision_entry_unique').on(table.revisionId, table.entryId),
    index('workshop_wiki_entry_revisions_entry_idx').on(table.entryId, table.createdAt),
    check(
      'workshop_wiki_entry_revisions_content_author_shape',
      sql`(
        ${table.contentAuthor} = 'agent'
        and ${table.contentAuthorProfileId} is null
        and ${table.contentModel} is not null
        and ${table.contentWritingRuleRevision} is not null
      ) or (
        ${table.contentAuthor} = 'human'
        and ${table.contentAuthorProfileId} is not null
        and ${table.contentModel} is null
        and ${table.contentWritingRuleRevision} is null
      )`,
    ),
  ],
);

/**
 * One Workshop entry's editorial head. The head is selected by one conditional
 * update in the caller's transaction; a null head means no revision has been
 * selected yet.
 */
export const wikiEntries = pgTable(
  'workshop_wiki_entries',
  {
    entryId: uuid('entry_id')
      .primaryKey()
      .references(() => workshopPackageEntryIdentities.entryId, { onDelete: 'restrict' }),
    headRevisionId: uuid('head_revision_id'),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // The head must be a revision of this entry.
    foreignKey({
      name: 'workshop_wiki_entries_head_revision_fk',
      columns: [table.headRevisionId, table.entryId],
      foreignColumns: [wikiEntryRevisions.revisionId, wikiEntryRevisions.entryId],
    }).onDelete('restrict'),
  ],
);
