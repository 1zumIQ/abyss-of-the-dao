import { z } from 'zod';

import { wikiEntryKindSchema } from '@daoyuan/content/wiki-dataset/identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { workshopAdminSearchSchemaV1 } from '@daoyuan/workshop-governance/identity/domain';
import { workshopModerationPackageRecordIdSchema } from '@daoyuan/workshop-governance/moderation/domain';

import { WIKI_ENTRY_ADMIN_SCHEMA_VERSION, wikiAuthoringUuidSchema } from './wiki-entries';

/**
 * HTTP contract of the Wiki destination: the queues of every work's entries,
 * their bulk actions and generation runs. Page reads are first-party
 * projections (schema evolution §2.1). The generation reply also serves
 * the independently invoked operator CLI.
 */

const uuidSchema = wikiAuthoringUuidSchema;
const countSchema = z.number().int().nonnegative();

/** Rows a queue or run page shows. */
export const WIKI_ADMINISTRATION_PAGE_SIZE = 50;

/** The most entries one bulk regeneration plans or starts. */
export const WIKI_REGENERATE_MAX_ENTRIES = 1_000;

// --- Queues ---

/**
 * Saved filters over the character and Worldbook entries of every listed
 * work's highest available release: Agent pages nobody reviewed, entries
 * without a page, listed pages written for an older release, hidden pages,
 * and everything.
 */
export const wikiQueueSchema = z.enum(['unreviewed', 'missing', 'outdated', 'hidden', 'all']);
export type WikiQueue = z.infer<typeof wikiQueueSchema>;

export const wikiQueueFilterSchema = z.object({
  queue: wikiQueueSchema.default('unreviewed'),
  /** Matches a page title or an entry ID. */
  search: workshopAdminSearchSchemaV1.default(''),
  packageRecordId: workshopModerationPackageRecordIdSchema.nullable().default(null),
  kind: z.enum(['all', 'character', 'lore']).default('all'),
  /** The Agent model that wrote the page. */
  model: z.string().min(1).max(200).nullable().default(null),
});
export type WikiQueueFilter = z.infer<typeof wikiQueueFilterSchema>;

export const wikiQueueCursorSchema = z.strictObject({ sortAt: z.iso.datetime(), entryId: uuidSchema });
export type WikiQueueCursor = z.infer<typeof wikiQueueCursorSchema>;

export const wikiQueueQuerySchema = wikiQueueFilterSchema.extend({
  cursor: wikiQueueCursorSchema.nullable().default(null),
});
export type WikiQueueQuery = z.infer<typeof wikiQueueQuerySchema>;

const wikiQueueItemSchema = z.strictObject({
  entryId: uuidSchema,
  kind: wikiEntryKindSchema,
  /** The entry's name in its release; null when the release document cannot be read now. */
  name: z.string().nullable(),
  work: z.strictObject({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    packageId: packageIdSchemaV1,
    title: z.string().min(1),
    version: z.string().min(1),
  }),
  head: z.strictObject({
    revisionId: uuidSchema,
    title: z.string().nullable(),
    visibility: z.enum(['listed', 'hidden']),
    contentAuthor: z.enum(['agent', 'human']),
    model: z.string().nullable(),
    sourceVersion: z.string().min(1),
    /** False when the page was written for an older release. */
    sourceCurrent: z.boolean(),
    writtenAt: z.iso.datetime(),
    reviewedAt: z.iso.datetime().nullable(),
  }).nullable(),
});
export type WikiQueueItem = z.infer<typeof wikiQueueItemSchema>;

export const wikiQueueResponseSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.strictObject({
    items: z.array(wikiQueueItemSchema).max(WIKI_ADMINISTRATION_PAGE_SIZE),
    /** Entries the current queue and filters match. */
    total: countSchema,
    /** Each queue's count under the same search and filters. */
    counts: z.strictObject({
      unreviewed: countSchema,
      missing: countSchema,
      outdated: countSchema,
      hidden: countSchema,
      all: countSchema,
    }),
    /** Generation runs with failures nobody retried; the runs tab's count. */
    failedRuns: countSchema,
    /** The works the Work filter offers, by title. */
    works: z.array(z.strictObject({
      packageRecordId: workshopModerationPackageRecordIdSchema,
      packageId: packageIdSchemaV1,
      title: z.string().min(1),
      /** The publisher's display name; null for official DLC. */
      publisherDisplayName: z.string().min(1).nullable(),
      version: z.string().min(1),
      entries: countSchema,
      /** Entries without a page and listed pages written for an older release, whatever the filters. */
      missing: countSchema,
      outdated: countSchema,
    })),
    /** The Agent models of the pages, for the Model filter. */
    models: z.array(z.string().min(1)),
    nextCursor: wikiQueueCursorSchema.nullable(),
  }),
});
export type WikiQueueView = z.infer<typeof wikiQueueResponseSchema>['data'];

// --- Bulk actions ---

export const wikiBulkTargetSchema = z.discriminatedUnion('type', [
  /** Rows of one page, each with the head revision the page showed. */
  z.strictObject({
    type: z.literal('entries'),
    entries: z.array(z.strictObject({ entryId: uuidSchema, revisionId: uuidSchema.nullable() }))
      .min(1)
      .max(WIKI_ADMINISTRATION_PAGE_SIZE),
  }),
  /** Every entry a queue and its filters match. */
  z.strictObject({ type: z.literal('filter'), filter: wikiQueueFilterSchema }),
]);
export type WikiBulkTarget = z.infer<typeof wikiBulkTargetSchema>;

export const WIKI_HIDE_REASON_MAX_CHARS = 1_000;

export const wikiBulkCommandSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.strictObject({
    /** One per confirmed action; each entry's revision ID derives from it, so a retry repeats nothing. */
    operationId: uuidSchema,
    target: wikiBulkTargetSchema,
    action: z.discriminatedUnion('type', [
      z.strictObject({ type: z.literal('mark_reviewed') }),
      z.strictObject({
        type: z.literal('hide'),
        reason: z.string().trim().min(1).max(WIKI_HIDE_REASON_MAX_CHARS),
      }),
      /** Plans, and with `apply` starts, runs that propose updates for the target's entries. */
      z.strictObject({ type: z.literal('regenerate'), apply: z.boolean() }),
    ]),
  }),
});
export type WikiBulkCommand = z.infer<typeof wikiBulkCommandSchema>;

/** What one round of a bulk action did; a filter target repeats while `remaining`. */
const wikiBulkRoundSchema = z.strictObject({
  /** Entries this round changed. */
  changed: countSchema,
  /** Entries this round left as they were: already done, or changed since the page was read. */
  unchanged: countSchema,
  remaining: z.boolean(),
});

const generationKeptSchema = z.strictObject({
  human: countSchema,
  hidden: countSchema,
  newer_source: countSchema,
  unchanged_source: countSchema,
  /** Already being written by another running run. */
  in_progress: countSchema,
});

const generationUnavailableReasonSchema = z.enum([
  'disabled', 'unconfigured', 'settings_invalid', 'credential_missing', 'sdk_unavailable',
]);

/** One work's share of a regeneration. */
const wikiRegenerationWorkSchema = z.strictObject({
  packageId: packageIdSchemaV1,
  title: z.string().min(1),
  status: z.enum(['ready', 'unavailable', 'not_found']),
  reason: generationUnavailableReasonSchema.nullable(),
  entries: countSchema,
  kept: generationKeptSchema,
  lanes: countSchema,
  runIds: z.array(uuidSchema),
});

/** A confirmed regeneration can replay its per-work result from the operation receipt. */
export const wikiRegenerationResultSchema = z.strictObject({
  action: z.literal('regenerate'),
  /** The target matched more entries than the limit. Nothing was planned for them. */
  overflow: z.boolean(),
  works: z.array(wikiRegenerationWorkSchema),
});

export const wikiBulkResponseSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.discriminatedUnion('action', [
    wikiBulkRoundSchema.extend({ action: z.literal('mark_reviewed') }),
    wikiBulkRoundSchema.extend({
      action: z.literal('hide'),
      /** `not_started` means the hidden pages leave the Wiki with the scheduled publication. */
      publication: z.enum(['started', 'not_started', 'none']),
    }),
    wikiRegenerationResultSchema,
  ]),
});
export type WikiBulkResult = z.infer<typeof wikiBulkResponseSchema>['data'];

/** The target is too large for one regeneration. */
export const WIKI_REGENERATE_TOO_MANY_CODE = 'WIKI_REGENERATE_TOO_MANY';

// --- Generation (one work) ---

const generationRevisionSchema = z.string().regex(/^[0-9a-f]{40}$/u);

export const WIKI_GENERATION_MAX_ENTRY_IDS = 1_000;

export const wikiGenerationCommandSchema = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({
    packageId: packageIdSchemaV1,
    /** Only these entries; by default every entry the automatic rule would write. */
    entryIds: z.array(uuidSchema).min(1).max(WIKI_GENERATION_MAX_ENTRY_IDS).optional(),
    /** Explicit regeneration. Its results are proposals that an editor must accept. */
    rewrite: z.boolean().optional(),
    /** False plans: it reports what a run would write and starts nothing. */
    apply: z.boolean(),
  }),
});
export type WikiGenerationCommand = z.infer<typeof wikiGenerationCommandSchema>;

/**
 * What a generation request came to: the runs that were planned or started,
 * one per release, or why none can start. A `runId` is null for a plan and
 * for a release with nothing to write.
 */
const generationUnavailable = z.strictObject({
  status: z.literal('unavailable'),
  reason: generationUnavailableReasonSchema,
  problems: z.array(z.string()).readonly(),
});
const generationPlanV1 = z.strictObject({
  release: z.strictObject({ releaseId: uuidSchema, version: z.string().min(1) }),
  fallback: z.boolean(),
  entries: countSchema,
  kept: generationKeptSchema,
  runId: uuidSchema.nullable(),
  lanes: z.array(z.strictObject({
    lane: z.number().int().nonnegative(),
    groups: z.number().int().positive(),
    entries: z.number().int().positive(),
    workflowRunId: z.string().nullable(),
  })).readonly(),
});
const generationReadyV1 = z.strictObject({
  status: z.literal('ready'),
  packageId: packageIdSchemaV1,
  model: z.string().min(1),
  sdkRevision: generationRevisionSchema,
  runs: z.array(generationPlanV1).readonly(),
});
const generationEnvelopeV1 = createEnvelopeSchema(1, z.discriminatedUnion('status', [
  generationUnavailable, generationReadyV1,
]));
const generationResponse = z.discriminatedUnion('status', [
  generationUnavailable,
  generationReadyV1.extend({
    model: generationReadyV1.shape.model.nullable(),
    sdkRevision: generationRevisionSchema.nullable(),
  }),
]);

export const wikiGenerationResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: generationResponse,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    generationEnvelopeV1, createEnvelopeSchema(2, generationResponse),
  ]),
  migrate: ({ data }): z.output<typeof generationResponse> => data,
  downlevel: [{ schemaVersion: 1, envelopeSchema: generationEnvelopeV1, lower: (data) => data }],
});

export type WikiGenerationView = z.infer<typeof generationResponse>;

const generationSkipReasons = generationKeptSchema.keyof().options;

/** Bulk responses count a work's lanes; single-work responses list each run's lanes. */
export function wikiGenerationTotals(rows: readonly (z.infer<typeof generationPlanV1> | z.infer<typeof wikiRegenerationWorkSchema>)[]) {
  let entries = 0;
  let lanes = 0;
  const kept = { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 };
  for (const row of rows) {
    entries += row.entries;
    lanes += typeof row.lanes === 'number' ? row.lanes : row.lanes.length;
    for (const reason of generationSkipReasons) kept[reason] += row.kept[reason];
  }
  return { entries, kept, lanes };
}

// --- Runs ---

export const wikiRunStatusFilterSchema = z.enum(['all', 'running', 'failures']);

/** Who started the runs a list shows: a Registry event, an operator, or either. */
export const wikiRunStartedBySchema = z.enum(['anyone', 'automatic', 'manual']);

export const wikiRunCursorSchema = z.strictObject({ startedAt: z.iso.datetime(), runId: uuidSchema });
export type WikiRunCursor = z.infer<typeof wikiRunCursorSchema>;

export const wikiRunsQuerySchema = z.object({
  search: workshopAdminSearchSchemaV1.default(''),
  status: wikiRunStatusFilterSchema.default('all'),
  startedBy: wikiRunStartedBySchema.default('anyone'),
  cursor: wikiRunCursorSchema.nullable().default(null),
});
export type WikiRunsQuery = z.infer<typeof wikiRunsQuerySchema>;

const registryEventSchema = z.enum([
  'release_published',
  'package_withdrawn',
  'package_restored',
  'release_yanked',
  'release_restored',
  'publisher_profile_changed',
  'card_manifests_changed',
  'snapshot_renewal',
]);

const wikiRunSchema = z.strictObject({
  runId: uuidSchema,
  work: z.strictObject({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    packageId: packageIdSchemaV1,
    title: z.string().min(1),
    version: z.string().min(1),
  }),
  /** An operator's run, or the Registry event an automatic run followed. */
  trigger: z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('manual'),
      actor: z.strictObject({
        displayName: z.string().min(1),
        username: z.string().min(1),
        publisherId: z.string().min(1),
      }).nullable(),
      retryOfRunId: uuidSchema.nullable(),
    }),
    z.strictObject({ type: z.literal('event'), event: registryEventSchema.nullable() }),
  ]),
  scope: z.enum(['release', 'entries']),
  rewrite: z.boolean(),
  fallback: z.boolean(),
  model: z.string().min(1).nullable(),
  lanes: z.number().int().positive(),
  planned: countSchema,
  written: countSchema,
  skipped: countSchema,
  failed: countSchema,
  status: z.enum(['running', 'succeeded', 'partial', 'failed']),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  retried: z.boolean(),
});
export type WikiRunView = z.infer<typeof wikiRunSchema>;

export const wikiRunsResponseSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.strictObject({
    items: z.array(wikiRunSchema).max(WIKI_ADMINISTRATION_PAGE_SIZE),
    total: countSchema,
    /** The queue counts, for the tabs the runs share with the queues. */
    counts: wikiQueueResponseSchema.shape.data.shape.counts,
    failedRuns: countSchema,
    nextCursor: wikiRunCursorSchema.nullable(),
  }),
});
export type WikiRunsView = z.infer<typeof wikiRunsResponseSchema>['data'];

export const wikiRunResponseSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.strictObject({
    run: wikiRunSchema,
    entries: z.array(z.strictObject({
      entryId: uuidSchema,
      /** The page title now, else the entry's name in the run's release; null when neither can be read. */
      name: z.string().nullable(),
      kind: wikiEntryKindSchema.nullable(),
      outcome: z.enum(['pending', 'skipped', 'selected', 'superseded', 'refused', 'failed', 'proposed']),
      reason: z.string().nullable(),
      problems: z.string().nullable(),
      proposal: z.strictObject({
        summary: z.string(),
        currentSummary: z.string().nullable(),
        base: uuidSchema.nullable(),
        applied: z.boolean(),
      }).optional(),
    })),
  }),
});
export type WikiRunDetailView = z.infer<typeof wikiRunResponseSchema>['data'];

/**
 * The run is still running, or nothing of it failed; there is nothing to retry. A retry that
 * starts answers as a generation request does.
 */
export const WIKI_RUN_NOT_RETRYABLE_CODE = 'WIKI_RUN_NOT_RETRYABLE';
