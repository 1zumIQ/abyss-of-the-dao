import 'server-only';

import { createHash } from 'node:crypto';

import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, lt, not, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import { WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS, workshopEntryWikiKind } from '@daoyuan/domain/entry-content/facts';
import {
  wikiEntries,
  wikiEntryRevisions,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { inTransaction, portStep } from '@daoyuan/effect-kit/ports';

import { wikiEntryContentEquals } from './release-source';

/**
 * The Wiki queues: the character and Worldbook entries of every listed
 * work's highest available release, joined to their Wiki heads, as saved
 * filters with counts, search, filters and cursor pages, and the bulk
 * review mark. Yank fallbacks, which an older release writes, are not
 * part of the queues; each work's own Wiki tab and editor still show them.
 */

type Transaction = Parameters<Parameters<WorkshopDatabase['transaction']>[0]>[0];

export type WikiQueue = 'unreviewed' | 'missing' | 'outdated' | 'hidden' | 'all';

export const WIKI_QUEUES: readonly WikiQueue[] = Object.freeze(['unreviewed', 'missing', 'outdated', 'hidden', 'all']);

export type WikiQueueFilter = Readonly<{
  queue: WikiQueue;
  /** Matches a page title or an entry ID, as a case-insensitive substring. */
  search: string;
  packageRecordId: string | null;
  kind: 'all' | WikiEntryKind;
  model: string | null;
}>;

export type WikiQueueCursor = Readonly<{ sortAt: string; entryId: string }>;

export type WikiQueueRow = Readonly<{
  entryId: string;
  kind: WikiEntryKind;
  packageRecordId: string;
  packageId: string;
  title: string;
  version: string;
  releaseId: string;
  head: Readonly<{
    revisionId: string;
    title: string | null;
    visibility: 'listed' | 'hidden';
    contentAuthor: 'agent' | 'human';
    model: string | null;
    sourceVersion: string;
    sourceCurrent: boolean;
    writtenAt: Date;
    reviewedAt: Date | null;
  }> | null;
  /** The page's time, or its release's while it has none: the newest-first order. */
  sortAt: Date;
}>;

export type WikiQueueWork = Readonly<{
  packageRecordId: string;
  packageId: string;
  title: string;
  /** The owner's display name; null for official DLC, which has no publisher. */
  publisherDisplayName: string | null;
  version: string;
  entries: number;
  /**
   * Entries without a page, and listed pages whose source release holds another
   * content of the entry than this release, before any filter.
   */
  missing: number;
  outdated: number;
}>;

export type WikiQueueCounts = Readonly<Record<WikiQueue, number>>;

export type WikiQueuePage = Readonly<{
  items: readonly WikiQueueRow[];
  total: number;
  counts: WikiQueueCounts;
  works: readonly WikiQueueWork[];
  models: readonly string[];
  nextCursor: WikiQueueCursor | null;
}>;

/** The Work filter offers this many works at most. */
const WORK_OPTIONS_LIMIT = 500;
const MODEL_OPTIONS_LIMIT = 50;

const SNAPSHOT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

/** The CTE of every queued entry. Release versions are canonical X.Y.Z, so numeric arrays order them as SemVer does. */
function queueUniverse(transaction: Transaction) {
  const latest = transaction
    .selectDistinctOn([workshopPackageReleases.packageRecordId], {
      packageRecordId: workshopPackageReleases.packageRecordId,
      releaseId: workshopPackageReleases.releaseId,
      version: workshopPackageReleases.version,
      title: workshopPackageReleases.displayName,
      publishedAt: workshopPackageReleases.publishedAt,
    })
    .from(workshopPackageReleases)
    .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId))
    .where(and(isNull(workshopPackageReleases.yankedAt), isNull(workshopPackages.deletedAt)))
    .orderBy(
      workshopPackageReleases.packageRecordId,
      sql`string_to_array(${workshopPackageReleases.version}, '.')::numeric[] desc`,
    )
    .as('wiki_queue_latest');
  const head = alias(wikiEntryRevisions, 'wiki_queue_head');
  const source = alias(workshopPackageReleases, 'wiki_queue_source');
  return transaction.$with('wiki_queue').as(transaction
    .select({
      entryId: workshopPackageReleaseEntries.entryId,
      kind: workshopPackageReleaseEntries.kind,
      packageRecordId: latest.packageRecordId,
      packageId: workshopPackages.packageId,
      releaseId: latest.releaseId,
      version: latest.version,
      title: latest.title,
      headRevisionId: head.revisionId,
      pageTitle: sql<string | null>`${head.document} -> 'data' ->> 'title'`.as('page_title'),
      visibility: head.visibility,
      contentAuthor: head.contentAuthor,
      contentModel: head.contentModel,
      reviewedAt: head.reviewedAt,
      sourceReleaseId: head.sourceReleaseId,
      // Whether the head's source holds the entry's content of the latest release.
      sourceCurrent: sql<boolean>`${wikiEntryContentEquals(
        workshopPackageReleaseEntries.entryId,
        latest.releaseId,
        head.sourceReleaseId,
      )}`.as('source_current'),
      writtenAt: head.createdAt,
      sourceVersion: sql<string | null>`${source.version}`.as('source_version'),
      sortAt: sql<Date>`date_trunc('milliseconds', coalesce(${head.createdAt}, ${latest.publishedAt}))`
        .mapWith(head.createdAt)
        .as('sort_at'),
    })
    .from(latest)
    .innerJoin(workshopPackageReleaseEntries, and(
      eq(workshopPackageReleaseEntries.releaseId, latest.releaseId),
      inArray(workshopPackageReleaseEntries.kind, WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS),
    ))
    .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, latest.packageRecordId))
    .leftJoin(wikiEntries, eq(wikiEntries.entryId, workshopPackageReleaseEntries.entryId))
    .leftJoin(head, eq(head.revisionId, wikiEntries.headRevisionId))
    .leftJoin(source, eq(source.releaseId, head.sourceReleaseId)));
}

type Universe = ReturnType<typeof queueUniverse>;

function queuePredicate(universe: Universe, queue: WikiQueue): SQL | undefined {
  switch (queue) {
    case 'unreviewed':
      return and(
        isNotNull(universe.headRevisionId),
        eq(universe.contentAuthor, 'agent'),
        eq(universe.visibility, 'listed'),
        isNull(universe.reviewedAt),
      );
    case 'missing':
      return isNull(universe.headRevisionId);
    case 'outdated':
      return and(eq(universe.visibility, 'listed'), not(universe.sourceCurrent));
    case 'hidden':
      return eq(universe.visibility, 'hidden');
    case 'all':
      return undefined;
  }
}

function searchPattern(search: string): string {
  return `%${search.replace(/[\\%_]/gu, '\\$&')}%`;
}

/** The search, Work, Kind and Model filters; the queue is applied apart. */
function filterPredicates(universe: Universe, filter: Omit<WikiQueueFilter, 'queue'>): SQL[] {
  const conditions: SQL[] = [];
  if (filter.search !== '') {
    const pattern = searchPattern(filter.search);
    conditions.push(or(ilike(universe.pageTitle, pattern), ilike(sql`${universe.entryId}::text`, pattern))!);
  }
  if (filter.packageRecordId !== null) conditions.push(eq(universe.packageRecordId, filter.packageRecordId));
  if (filter.kind !== 'all') {
    const kinds = WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS.filter((kind) => workshopEntryWikiKind(kind) === filter.kind);
    conditions.push(inArray(universe.kind, kinds));
  }
  if (filter.model !== null) conditions.push(eq(universe.contentModel, filter.model));
  return conditions;
}

/** How many entries of the universe a queue holds; `all` counts every one. */
function queueTally(universe: Universe, queue: WikiQueue) {
  const predicate = queuePredicate(universe, queue);
  return (predicate === undefined
    ? sql<number>`count(*)::integer`
    : sql<number>`(count(*) filter (where ${predicate}))::integer`).mapWith(Number);
}

/** Every queue's count under these filters, in one statement. */
const readQueueCounts = Effect.fn('wiki-authoring.read-queue-counts')(function* (transaction: Transaction, universe: Universe, filters: readonly SQL[]): Effect.fn.Return<WikiQueueCounts, unknown> {
  const [counts] = yield* portStep(() => transaction.with(universe)
    .select({
      unreviewed: queueTally(universe, 'unreviewed'),
      missing: queueTally(universe, 'missing'),
      outdated: queueTally(universe, 'outdated'),
      hidden: queueTally(universe, 'hidden'),
      all: queueTally(universe, 'all'),
    })
    .from(universe)
    .where(and(...filters)));
  return counts ?? { unreviewed: 0, missing: 0, outdated: 0, hidden: 0, all: 0 };
});

function queueRow(row: Readonly<{
  entryId: string;
  kind: (typeof WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS)[number] | string;
  packageRecordId: string;
  packageId: string;
  title: string;
  version: string;
  releaseId: string;
  headRevisionId: string | null;
  pageTitle: string | null;
  visibility: 'listed' | 'hidden' | null;
  contentAuthor: 'agent' | 'human' | null;
  contentModel: string | null;
  reviewedAt: Date | null;
  sourceReleaseId: string | null;
  sourceCurrent: boolean;
  writtenAt: Date | null;
  sourceVersion: string | null;
  sortAt: Date;
}>): WikiQueueRow {
  const kind = workshopEntryWikiKind(row.kind as (typeof WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS)[number]);
  if (kind === null) throw new Error(`Release entry ${row.entryId} has no Wiki document kind`);
  const head = row.headRevisionId === null || row.visibility === null || row.contentAuthor === null
    || row.writtenAt === null || row.sourceVersion === null
    ? null
    : {
      revisionId: row.headRevisionId,
      title: row.pageTitle,
      visibility: row.visibility,
      contentAuthor: row.contentAuthor,
      model: row.contentModel,
      sourceVersion: row.sourceVersion,
      sourceCurrent: row.sourceCurrent,
      writtenAt: row.writtenAt,
      reviewedAt: row.reviewedAt,
    };
  return {
    entryId: row.entryId,
    kind,
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    title: row.title,
    version: row.version,
    releaseId: row.releaseId,
    head,
    sortAt: row.sortAt,
  };
}

/** One page of a queue, newest first, with every queue's count under the same filters. */
export function listWikiQueue(
  database: WorkshopDatabase,
  query: WikiQueueFilter & Readonly<{ cursor: WikiQueueCursor | null; limit: number }>,
): Promise<WikiQueuePage> {
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const universe = queueUniverse(transaction);
    const filters = filterPredicates(universe, query);
    const cursor = query.cursor === null ? [] : [or(
      lt(universe.sortAt, new Date(query.cursor.sortAt)),
      and(eq(universe.sortAt, new Date(query.cursor.sortAt)), lt(universe.entryId, query.cursor.entryId)),
    )!];
    const rows = yield* portStep(() => transaction.with(universe).select().from(universe)
      .where(and(...filters, queuePredicate(universe, query.queue), ...cursor))
      .orderBy(desc(universe.sortAt), desc(universe.entryId))
      .limit(query.limit + 1));
    const counts = yield* readQueueCounts(transaction, universe, filters);
    const works = yield* portStep(() => transaction.with(universe)
      .select({
        packageRecordId: universe.packageRecordId,
        packageId: universe.packageId,
        title: universe.title,
        publisherDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
        version: universe.version,
        entries: count(),
        missing: queueTally(universe, 'missing'),
        outdated: queueTally(universe, 'outdated'),
      })
      .from(universe)
      .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, universe.packageRecordId))
      .leftJoin(workshopPublisherProfiles, eq(workshopPublisherProfiles.profileId, workshopPackages.ownerProfileId))
      .groupBy(
        universe.packageRecordId,
        universe.packageId,
        universe.title,
        universe.version,
        workshopPublisherProfiles.lastKnownDisplayName,
      )
      .orderBy(asc(universe.title), asc(universe.packageId))
      .limit(WORK_OPTIONS_LIMIT));
    const models = yield* portStep(() => transaction.with(universe)
      .selectDistinct({ model: universe.contentModel })
      .from(universe)
      .where(isNotNull(universe.contentModel))
      .orderBy(asc(universe.contentModel))
      .limit(MODEL_OPTIONS_LIMIT));
    const items = rows.slice(0, query.limit).map(queueRow);
    const last = rows.length > query.limit ? items.at(-1) : undefined;
    return {
      items,
      total: counts[query.queue],
      counts,
      works,
      models: models.flatMap(({ model }) => (model === null ? [] : [model])),
      nextCursor: last === undefined ? null : { sortAt: last.sortAt.toISOString(), entryId: last.entryId },
    };
  }), SNAPSHOT));
}

/** Every queue's count over all queued entries, without the rows or filter options of a page. */
export function countWikiQueues(database: WorkshopDatabase): Promise<WikiQueueCounts> {
  return runPromise(inTransaction(database, (transaction) => (
    readQueueCounts(transaction, queueUniverse(transaction), [])
  ), SNAPSHOT));
}

/** What a bulk action may change: unreviewed Agent pages for a review mark, listed pages for a hide. */
export type WikiQueueTargetScope = 'reviewable' | 'listed' | 'any';

export type WikiQueueTarget = Readonly<{
  entryId: string;
  packageId: string;
  title: string;
  headRevisionId: string | null;
}>;

/**
 * The first entries a queue and its filters match that a bulk action may
 * still change, newest first. A review mark or a hide removes an entry from
 * its scope, so repeating the read reaches every match.
 */
export function readWikiQueueTargets(
  database: WorkshopDatabase,
  filter: WikiQueueFilter,
  scope: WikiQueueTargetScope,
  limit: number,
): Promise<readonly WikiQueueTarget[]> {
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const universe = queueUniverse(transaction);
    const scoped = scope === 'reviewable'
      ? queuePredicate(universe, 'unreviewed')
      : scope === 'listed' ? eq(universe.visibility, 'listed') : undefined;
    return yield* portStep(() => transaction.with(universe)
      .select({
        entryId: universe.entryId,
        packageId: universe.packageId,
        title: universe.title,
        headRevisionId: universe.headRevisionId,
      })
      .from(universe)
      .where(and(...filterPredicates(universe, filter), queuePredicate(universe, filter.queue), scoped))
      .orderBy(desc(universe.sortAt), desc(universe.entryId))
      .limit(limit));
  }), SNAPSHOT));
}

/** The queued entries among these, with their works, for a bulk action that names them. */
export function readWikiQueueEntries(
  database: WorkshopDatabase,
  entryIds: readonly string[],
): Promise<readonly WikiQueueTarget[]> {
  if (entryIds.length === 0) return Promise.resolve([]);
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const universe = queueUniverse(transaction);
    return yield* portStep(() => transaction.with(universe)
      .select({
        entryId: universe.entryId,
        packageId: universe.packageId,
        title: universe.title,
        headRevisionId: universe.headRevisionId,
      })
      .from(universe)
      .where(inArray(universe.entryId, [...entryIds])));
  }), SNAPSHOT));
}

/**
 * Marks these Agent revisions reviewed by the actor. Only a revision that is
 * still its entry's head and not yet reviewed changes, so a page that moved
 * on since it was read keeps its new revision unreviewed. Returns how many
 * changed.
 */
export function markWikiRevisionsReviewed(
  database: WorkshopDatabase,
  input: Readonly<{ revisionIds: readonly string[]; actorProfileId: string }>,
): Promise<number> {
  return runPromise(Effect.gen(function* () {
    if (input.revisionIds.length === 0) return 0;
    const rows = yield* portStep(() => database
      .update(wikiEntryRevisions)
      .set({ reviewedAt: sql`statement_timestamp()`, reviewedByProfileId: input.actorProfileId })
      .where(and(
        inArray(wikiEntryRevisions.revisionId, [...input.revisionIds]),
        eq(wikiEntryRevisions.contentAuthor, 'agent'),
        isNull(wikiEntryRevisions.reviewedAt),
        sql`exists (
          select 1 from ${wikiEntries}
          where ${wikiEntries.headRevisionId} = ${wikiEntryRevisions.revisionId}
        )`,
      ))
      .returning({ revisionId: wikiEntryRevisions.revisionId }));
    return rows.length;
  }));
}

/**
 * The revision ID of one entry's share of a bulk action. It is derived, so a
 * retried request finds the revision an earlier attempt committed.
 */
export function wikiBulkOperationId(operationId: string, entryId: string): string {
  const bytes = createHash('sha256').update(`wiki-bulk:${operationId}:${entryId}`).digest().subarray(0, 16);
  // A version 8 (custom) UUID of the RFC 9562 variant.
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
