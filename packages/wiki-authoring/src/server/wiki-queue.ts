import 'server-only';

import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, lt, not, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  releaseVersionOrder,
  timestampMilliseconds,
  WORKSHOP_READ_SNAPSHOT,
  workshopContainsPattern,
  type WorkshopDatabase,
  type WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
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

import { derivedRevisionId } from '../generation-operation-id';
import { wikiDocumentedReleaseEntries, wikiEntryContentEquals } from './release-source';

/**
 * The Wiki queues: the character and Worldbook entries of every listed
 * work's highest available release, joined to their Wiki heads, as saved
 * filters with counts, search, filters and cursor pages, and the bulk
 * review mark. Yank fallbacks, which an older release writes, are not
 * part of the queues; each work's own Wiki tab and editor still show them.
 */


export type WikiQueue = 'unreviewed' | 'missing' | 'outdated' | 'hidden' | 'all';

export type WikiQueueFilter = Readonly<{
  queue: WikiQueue;
  /** Matches a page title or an entry ID, as a case-insensitive substring. */
  search: string;
  packageRecordId: string | null;
  kind: 'all' | WikiEntryKind;
  model: string | null;
}>;

export type WikiQueueCursor = Readonly<{ sortAt: string; entryId: string }>;

export type WikiQueueCounts = Readonly<Record<WikiQueue, number>>;

/** The Work filter offers this many works at most. */
const WORK_OPTIONS_LIMIT = 500;
const MODEL_OPTIONS_LIMIT = 50;

/** The CTE of every queued entry. */
function queueUniverse(transaction: WorkshopDatabaseTransaction) {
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
      desc(releaseVersionOrder(workshopPackageReleases.version)),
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
      // Whether the head's source holds the entry's content of the latest release.
      sourceCurrent: sql<boolean>`${wikiEntryContentEquals(
        workshopPackageReleaseEntries.entryId,
        latest.releaseId,
        head.sourceReleaseId,
      )}`.as('source_current'),
      writtenAt: head.createdAt,
      sourceVersion: sql<string | null>`${source.version}`.as('source_version'),
      sortAt: timestampMilliseconds(sql`coalesce(${head.createdAt}, ${latest.publishedAt})`, head.createdAt)
        .as('sort_at'),
    })
    .from(latest)
    .innerJoin(workshopPackageReleaseEntries, and(
      eq(workshopPackageReleaseEntries.releaseId, latest.releaseId),
      wikiDocumentedReleaseEntries(),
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

/** The search, Work, Kind and Model filters; the queue is applied apart. */
function filterPredicates(universe: Universe, filter: Omit<WikiQueueFilter, 'queue'>): SQL[] {
  const conditions: SQL[] = [];
  if (filter.search !== '') {
    const pattern = workshopContainsPattern(filter.search);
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
const readQueueCounts = Effect.fn('wiki-authoring.read-queue-counts')(function* (transaction: WorkshopDatabaseTransaction, universe: Universe, filters: readonly SQL[]): Effect.fn.Return<WikiQueueCounts, unknown> {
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

function selectQueueRows(transaction: WorkshopDatabaseTransaction, universe: Universe) {
  return transaction.with(universe).select().from(universe);
}

function queueRow(row: Awaited<ReturnType<typeof selectQueueRows>>[number]) {
  const kind = workshopEntryWikiKind(row.kind);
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
    head,
    sortAt: row.sortAt,
  };
}

function selectQueueWorks(transaction: WorkshopDatabaseTransaction, universe: Universe) {
  return transaction.with(universe)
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
    .limit(WORK_OPTIONS_LIMIT);
}

/** The generation dialog needs only the unfiltered work options. */
export function listWikiQueueWorks(database: WorkshopDatabase) {
  return runPromise(inTransaction(database, (transaction) => (
    portStep(() => selectQueueWorks(transaction, queueUniverse(transaction)))
  ), WORKSHOP_READ_SNAPSHOT));
}

/** One page of a queue, newest first, with every queue's count under the same filters. */
export function listWikiQueue(
  database: WorkshopDatabase,
  query: WikiQueueFilter & Readonly<{ cursor: WikiQueueCursor | null; limit: number }>,
) {
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const universe = queueUniverse(transaction);
    const filters = filterPredicates(universe, query);
    const cursor = query.cursor === null ? [] : [or(
      lt(universe.sortAt, new Date(query.cursor.sortAt)),
      and(eq(universe.sortAt, new Date(query.cursor.sortAt)), lt(universe.entryId, query.cursor.entryId)),
    )!];
    const rows = yield* portStep(() => selectQueueRows(transaction, universe)
      .where(and(...filters, queuePredicate(universe, query.queue), ...cursor))
      .orderBy(desc(universe.sortAt), desc(universe.entryId))
      .limit(query.limit + 1));
    const counts = yield* readQueueCounts(transaction, universe, filters);
    const works = yield* portStep(() => selectQueueWorks(transaction, universe));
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
  }), WORKSHOP_READ_SNAPSHOT));
}

/** Every queue's count over all queued entries, without the rows or filter options of a page. */
export function countWikiQueues(database: WorkshopDatabase): Promise<WikiQueueCounts> {
  return runPromise(inTransaction(database, (transaction) => (
    readQueueCounts(transaction, queueUniverse(transaction), [])
  ), WORKSHOP_READ_SNAPSHOT));
}

/** What a bulk action may change: unreviewed Agent pages for a review mark, listed pages for a hide. */
export type WikiQueueTargetScope = 'reviewable' | 'listed' | 'any';

function selectQueueTargets(transaction: WorkshopDatabaseTransaction, universe: Universe) {
  return transaction.with(universe).select({
    entryId: universe.entryId,
    packageId: universe.packageId,
    title: universe.title,
    headRevisionId: universe.headRevisionId,
  }).from(universe);
}

type WikiQueueTarget = Readonly<Awaited<ReturnType<typeof selectQueueTargets>>[number]>;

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
    return yield* portStep(() => selectQueueTargets(transaction, universe)
      .where(and(...filterPredicates(universe, filter), queuePredicate(universe, filter.queue), scoped))
      .orderBy(desc(universe.sortAt), desc(universe.entryId))
      .limit(limit));
  }), WORKSHOP_READ_SNAPSHOT));
}

/** The queued entries among these, with their works, for a bulk action that names them. */
export function readWikiQueueEntries(
  database: WorkshopDatabase,
  entryIds: readonly string[],
): Promise<readonly WikiQueueTarget[]> {
  if (entryIds.length === 0) return Promise.resolve([]);
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const universe = queueUniverse(transaction);
    return yield* portStep(() => selectQueueTargets(transaction, universe)
      .where(inArray(universe.entryId, [...entryIds])));
  }), WORKSHOP_READ_SNAPSHOT));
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

/** The stable revision ID of one entry's share of a bulk action. */
export function wikiBulkOperationId(operationId: string, entryId: string): string {
  return derivedRevisionId(`wiki-bulk:${operationId}:${entryId}`);
}
