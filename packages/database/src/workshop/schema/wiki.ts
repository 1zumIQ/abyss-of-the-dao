import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { workshopPackageEntryIdentities } from './packages';
import { workshopPublisherProfiles } from './profiles';
import { workshopPackageReleases } from './publication';
import { workshopRegistryPublicationRequests } from './registry';

export const wikiEntryVisibility = pgEnum('workshop_wiki_entry_visibility', ['listed', 'hidden']);

export const wikiEntryContentAuthor = pgEnum('workshop_wiki_entry_content_author', ['agent', 'human']);

/** A manual command's original result and the lane starts still awaiting delivery. */
export const wikiGenerationOperations = pgTable('workshop_wiki_generation_operations', {
  // Hash of the authenticated actor, command kind and client request ID.
  key: text('key').primaryKey(),
  receipt: jsonb('receipt').notNull(),
});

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
 * Editorial history retained until operator pruning. The revision ID is the operation ID of the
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
    /**
     * SHA-256 of what the Agent read of the entry when it wrote the content
     * (`wikiSourceMaterialHash`): a later release with the same hash needs no
     * new writing. Null for human content and for Agent content written
     * before it was recorded.
     */
    sourceMaterialHash: text('source_material_hash'),
    /** Who performed this operation; null for an automatic run. */
    actorProfileId: uuid('actor_profile_id')
      .references(() => workshopPublisherProfiles.profileId, { onDelete: 'restrict' }),
    visibility: wikiEntryVisibility('visibility').notNull(),
    /** Why an editor hid the entry, when they gave a reason; null for every other revision. */
    visibilityReason: text('visibility_reason'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    /**
     * When a person reviewed this Agent revision, and who. Marking reviewed is the one change a
     * revision accepts after its insert, and it changes nothing on the Wiki.
     */
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'date' }),
    reviewedByProfileId: uuid('reviewed_by_profile_id')
      .references(() => workshopPublisherProfiles.profileId, { onDelete: 'restrict' }),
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
    check(
      'workshop_wiki_entry_revisions_source_material_hash_shape',
      sql`${table.sourceMaterialHash} is null or (
        ${table.contentAuthor} = 'agent' and ${table.sourceMaterialHash} ~ '^[0-9a-f]{64}$'
      )`,
    ),
    check(
      'workshop_wiki_entry_revisions_review_shape',
      sql`(${table.reviewedAt} is null) = (${table.reviewedByProfileId} is null)
        and (${table.reviewedAt} is null or (
          ${table.contentAuthor} = 'agent' and ${table.reviewedAt} >= ${table.createdAt}
        ))`,
    ),
    check(
      'workshop_wiki_entry_revisions_visibility_reason_shape',
      sql`${table.visibilityReason} is null or (
        ${table.visibility} = 'hidden' and char_length(${table.visibilityReason}) between 1 and 1000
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

/** What started a generation run: an operator, or a Registry event the run follows. */
export const wikiGenerationRunTrigger = pgEnum('workshop_wiki_generation_run_trigger', ['manual', 'source_event']);

/** Which entries a run considered: every entry of its release, or the ones a request named. */
export const wikiGenerationRunScope = pgEnum('workshop_wiki_generation_run_scope', ['release', 'entries']);

export const wikiGenerationRunStatus = pgEnum(
  'workshop_wiki_generation_run_status',
  ['running', 'succeeded', 'partial', 'failed'],
);

export const wikiGenerationEntryOutcome = pgEnum(
  'workshop_wiki_generation_entry_outcome',
  ['pending', 'skipped', 'selected', 'superseded', 'refused', 'failed', 'proposed'],
);

/**
 * The record of one generation run: one release of one package, written by
 * its lanes' Workflows, which stay its executor. The run is recorded before
 * its first lane starts, and the lanes settle its entries as they finish, so
 * the counters and the status follow the entry outcomes. Rows are retained
 * history.
 */
export const wikiGenerationRuns = pgTable(
  'workshop_wiki_generation_runs',
  {
    runId: uuid('run_id').primaryKey(),
    packageRecordId: uuid('package_record_id').notNull(),
    releaseId: uuid('release_id').notNull(),
    trigger: wikiGenerationRunTrigger('trigger').notNull(),
    /** The Registry request whose event started an automatic run. */
    registryRequestId: uuid('registry_request_id')
      .references(() => workshopRegistryPublicationRequests.requestId, { onDelete: 'restrict' }),
    /** The operator who started a manual run; null for an automatic one. */
    actorProfileId: uuid('actor_profile_id')
      .references(() => workshopPublisherProfiles.profileId, { onDelete: 'restrict' }),
    /** The run whose failed entries this one retries. */
    retryOfRunId: uuid('retry_of_run_id'),
    scope: wikiGenerationRunScope('scope').notNull(),
    /** Whether the run may replace Agent pages written from its own release. */
    rewrite: boolean('rewrite').notNull(),
    /** True when the run is a yank fallback that writes from an older release. */
    fallback: boolean('fallback').notNull(),
    // A run can refresh images even when no writing settings are available.
    model: text('model'),
    sdkRevision: text('sdk_revision'),
    lanes: smallint('lanes').notNull(),
    /** Entries the lanes write; skipped entries are counted apart. */
    planned: integer('planned').notNull(),
    written: integer('written').notNull().default(0),
    skipped: integer('skipped').notNull().default(0),
    failed: integer('failed').notNull().default(0),
    status: wikiGenerationRunStatus('status').notNull().default('running'),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    foreignKey({
      name: 'workshop_wiki_generation_runs_release_fk',
      columns: [table.packageRecordId, table.releaseId],
      foreignColumns: [workshopPackageReleases.packageRecordId, workshopPackageReleases.releaseId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'workshop_wiki_generation_runs_retry_fk',
      columns: [table.retryOfRunId],
      foreignColumns: [table.runId],
    }).onDelete('restrict'),
    index('workshop_wiki_generation_runs_started_idx').on(table.startedAt, table.runId),
    index('workshop_wiki_generation_runs_package_idx').on(table.packageRecordId, table.startedAt),
    index('workshop_wiki_generation_runs_retry_idx')
      .on(table.retryOfRunId)
      .where(sql`${table.retryOfRunId} is not null`),
    check(
      'workshop_wiki_generation_runs_trigger_shape',
      sql`(${table.trigger} = 'manual'
          and ${table.actorProfileId} is not null and ${table.registryRequestId} is null)
        or (${table.trigger} = 'source_event'
          and ${table.actorProfileId} is null and ${table.registryRequestId} is not null
          and ${table.retryOfRunId} is null)`,
    ),
    check(
      'workshop_wiki_generation_runs_counts',
      sql`${table.lanes} between 1 and 4
        and ${table.planned} >= 1
        and ${table.written} >= 0 and ${table.skipped} >= 0 and ${table.failed} >= 0
        and ${table.written} + ${table.failed} <= ${table.planned} + ${table.skipped}`,
    ),
    check(
      'workshop_wiki_generation_runs_status_shape',
      sql`(${table.status} = 'running') = (${table.finishedAt} is null)
        and (${table.finishedAt} is null or ${table.finishedAt} >= ${table.startedAt})
        and char_length(${table.model}) between 1 and 200
        and char_length(${table.sdkRevision}) between 1 and 64`,
    ),
  ],
);

/**
 * What a run came to for each entry it considered. A lane's entries start
 * pending and settle once; an entry the automatic rule kept is recorded
 * skipped, with the rule's reason, when the run starts.
 */
export const wikiGenerationRunEntries = pgTable(
  'workshop_wiki_generation_run_entries',
  {
    runId: uuid('run_id')
      .notNull()
      .references(() => wikiGenerationRuns.runId, { onDelete: 'restrict' }),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => workshopPackageEntryIdentities.entryId, { onDelete: 'restrict' }),
    /** The lane that writes the entry; null for a skipped one. */
    lane: smallint('lane'),
    outcome: wikiGenerationEntryOutcome('outcome').notNull(),
    /** Why an entry was skipped, superseded or failed, as the generation core names it. */
    reason: text('reason'),
    /** The gate's problems with a refused answer, one per line. */
    problems: text('problems'),
    /** The revision a selected entry committed. */
    revisionId: uuid('revision_id'),
    /** The generated Wiki document awaiting an administrator's approval. */
    proposal: jsonb('proposal').$type<unknown>(),
    /** Preserves approval when maintenance removes the revision that applied it. */
    acceptedRevisionPruned: boolean('accepted_revision_pruned').notNull().default(false),
    settledAt: timestamp('settled_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    primaryKey({ name: 'workshop_wiki_generation_run_entries_pk', columns: [table.runId, table.entryId] }),
    foreignKey({
      name: 'workshop_wiki_generation_run_entries_revision_fk',
      columns: [table.revisionId, table.entryId],
      foreignColumns: [wikiEntryRevisions.revisionId, wikiEntryRevisions.entryId],
    }).onDelete('restrict'),
    index('workshop_wiki_generation_run_entries_entry_idx').on(table.entryId),
    check(
      'workshop_wiki_generation_run_entries_outcome_shape',
      sql`(${table.lane} is null) = (${table.outcome} = 'skipped')
        and (${table.lane} is null or ${table.lane} between 0 and 3)
        and (${table.settledAt} is null) = (${table.outcome} = 'pending')
        and (${table.revisionId} is null or ${table.outcome} = 'selected')
        and (${table.reason} is not null) = (${table.outcome} in ('skipped', 'superseded', 'failed'))
        and (${table.problems} is null or ${table.outcome} = 'refused')
        and (${table.reason} is null or char_length(${table.reason}) between 1 and 64)
        and (${table.problems} is null or char_length(${table.problems}) between 1 and 8000)`,
    ),
    check(
      'workshop_wiki_generation_run_entries_proposal_shape',
      sql`(${table.proposal} is not null) = (${table.outcome}::text = 'proposed')
        and (not ${table.acceptedRevisionPruned} or ${table.outcome}::text = 'proposed')`,
    ),
  ],
);
