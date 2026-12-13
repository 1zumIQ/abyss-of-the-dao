import 'server-only';

import { and, count, desc, eq, gt, ilike, inArray, isNotNull, lt, ne, notExists, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import {
  wikiEntries,
  wikiEntryRevisions,
  wikiGenerationRunEntries,
  wikiGenerationRuns,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
  workshopRegistryPublicationRequests,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { inTransaction, portStep } from '@daoyuan/effect-kit/ports';

import { wikiGenerationOperationId } from '../generation-operation-id';

/**
 * The record of generation runs. Workflow lanes stay the executor of a run;
 * these rows are what they did: the run is recorded before its first lane
 * starts, and each lane settles its entries as its groups finish, so a run's
 * counters and status follow its entries. Settling locks the run row first,
 * so lanes that finish together settle one after another and the last one
 * finishes the run.
 */

type Transaction = Parameters<Parameters<WorkshopDatabase['transaction']>[0]>[0];

/** What started a run. */
export type WikiGenerationRunOrigin =
  | Readonly<{ trigger: 'manual'; actorProfileId: string; retryOfRunId: string | null }>
  | Readonly<{ trigger: 'source_event'; registryRequestId: string }>;

/**
 * Why a run left an entry alone, as it records it: the automatic rule's
 * reason, or `in_progress`, another run is writing the entry for this release.
 */
export type WikiGenerationSkipReason = 'human' | 'hidden' | 'newer_source' | 'unchanged_source' | 'in_progress';

export type WikiGenerationRunRecord = Readonly<{
  runId: string;
  releaseId: string;
  origin: WikiGenerationRunOrigin;
  /** `entries` when the request named its entries, `release` when the run took every entry of its release. */
  scope: 'release' | 'entries';
  rewrite: boolean;
  fallback: boolean;
  model: string | null;
  sdkRevision: string | null;
  /** The entries of each lane, in lane order. */
  lanes: readonly (readonly string[])[];
  skipped: readonly Readonly<{ entryId: string; reason: WikiGenerationSkipReason }>[];
}>;

/** What a lane came to for one entry. */
export type WikiGenerationEntrySettlement = Readonly<{ entryId: string } & (
  | { status: 'selected'; revisionId: string }
  | { status: 'proposed'; proposal: unknown }
  | { status: 'superseded'; reason: string }
  | { status: 'refused'; problems: readonly string[] }
  | { status: 'failed'; reason: string }
)>;

const PROBLEMS_MAX_CHARS = 8_000;

/**
 * What recording a run came to: recorded, or nothing written because another
 * run is already writing some entries for this release.
 */
export type WikiGenerationRunRecording =
  | Readonly<{ status: 'recorded' }>
  | Readonly<{ status: 'busy'; entryIds: readonly string[] }>;

/**
 * Serializes every run's recording until its transaction ends. The run guard
 * stamps `started_at` with `statement_timestamp()` of the insert, overriding
 * the column's `now()` default, which would be the transaction's start. The
 * insert runs only once this lock is held, and the lock is held to commit, so
 * start times follow the order runs commit in, and the lanes that
 * `admitWikiGenerationLaneWriting` orders by them gain newcomers only at the
 * end. Taken before any package lock: a bulk command records several packages
 * in one transaction, and a single start must not hold a package lock while it
 * waits for this one.
 */
const lockRunOrder = Effect.fn('wiki-authoring.lock-run-order')(function* (transaction: Transaction): Effect.fn.Return<void, unknown> {
  yield* portStep(() => transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended('wiki-generation:run-order', 0))`));
});

/**
 * Serializes the runs a package records, so two starts that read the same
 * entries as free cannot both claim them. Held until the transaction ends.
 */
const lockPackageRuns = Effect.fn('wiki-authoring.lock-package-runs')(function* (transaction: Transaction, packageRecordId: string): Effect.fn.Return<void, unknown> {
  yield* portStep(() => transaction.execute(sql`
    select pg_advisory_xact_lock(hashtextextended(${`wiki-generation:${packageRecordId}`}, 0))
  `));
});

/** Whether a run is already writing the outer release entry. Shared by planning and claiming. */
export function wikiReleaseEntryInProgress(
  database: Pick<WorkshopDatabase, 'select'>,
  exceptRunId?: string,
): SQL<boolean> {
  const pending = database.select({ runId: wikiGenerationRuns.runId })
    .from(wikiGenerationRunEntries)
    .innerJoin(wikiGenerationRuns, eq(wikiGenerationRuns.runId, wikiGenerationRunEntries.runId))
    .where(and(
      eq(wikiGenerationRunEntries.entryId, workshopPackageReleaseEntries.entryId),
      eq(wikiGenerationRuns.releaseId, workshopPackageReleaseEntries.releaseId),
      eq(wikiGenerationRunEntries.outcome, 'pending'),
      eq(wikiGenerationRuns.status, 'running'),
      exceptRunId === undefined ? undefined : ne(wikiGenerationRuns.runId, exceptRunId),
    ));
  return sql<boolean>`exists (${pending})`;
}

/**
 * Records a run and its entries before its lanes start. A release entry has at
 * most one writer: while another running run of this release holds one of the
 * run's entries pending, nothing is written and the start re-plans without
 * them. A replay with the same run ID finds the run it recorded and writes
 * nothing.
 */
export function recordWikiGenerationRun(
  database: WorkshopDatabase,
  record: WikiGenerationRunRecord,
): Promise<WikiGenerationRunRecording> {
  return runPromise(inTransaction(database, (transaction) => recordWikiGenerationRunInTransaction(transaction, record)));
}

export const recordWikiGenerationRunInTransaction = Effect.fn('wiki-authoring.record-wiki-generation-run-in-transaction')(function* (
  transaction: Transaction,
  record: WikiGenerationRunRecord,
): Effect.fn.Return<WikiGenerationRunRecording, unknown> {
  const planned = record.lanes.reduce((total, lane) => total + lane.length, 0);
  if (record.lanes.length === 0 || planned === 0) return yield* Effect.fail(new Error('A Wiki generation run records at least one lane'));
  const [release] = yield* portStep(() => transaction
    .select({ packageRecordId: workshopPackageReleases.packageRecordId })
    .from(workshopPackageReleases)
    .where(eq(workshopPackageReleases.releaseId, record.releaseId)));
  if (release === undefined) return yield* Effect.fail(new Error(`Release ${record.releaseId} does not exist`));
  yield* lockRunOrder(transaction);
  yield* lockPackageRuns(transaction, release.packageRecordId);
  const busy = yield* portStep(() => transaction.select({ entryId: workshopPackageReleaseEntries.entryId })
    .from(workshopPackageReleaseEntries)
    .where(and(
      eq(workshopPackageReleaseEntries.releaseId, record.releaseId),
      inArray(workshopPackageReleaseEntries.entryId, record.lanes.flat()),
      wikiReleaseEntryInProgress(transaction, record.runId),
    )));
  if (busy.length > 0) return { status: 'busy', entryIds: busy.map(({ entryId }) => entryId) };
  const inserted = yield* portStep(() => transaction
    .insert(wikiGenerationRuns)
    .values({
      runId: record.runId,
      packageRecordId: release.packageRecordId,
      releaseId: record.releaseId,
      trigger: record.origin.trigger,
      registryRequestId: record.origin.trigger === 'source_event' ? record.origin.registryRequestId : null,
      actorProfileId: record.origin.trigger === 'manual' ? record.origin.actorProfileId : null,
      retryOfRunId: record.origin.trigger === 'manual' ? record.origin.retryOfRunId : null,
      scope: record.scope,
      rewrite: record.rewrite,
      fallback: record.fallback,
      model: record.model,
      sdkRevision: record.sdkRevision,
      lanes: record.lanes.length,
      planned,
      skipped: record.skipped.length,
    })
    .onConflictDoNothing()
    .returning({ runId: wikiGenerationRuns.runId }));
  if (inserted.length === 0) return { status: 'recorded' };
  const rows = [
    ...record.lanes.flatMap((entryIds, lane) => entryIds.map((entryId) => ({
      runId: record.runId, entryId, lane, outcome: 'pending' as const,
    }))),
    ...record.skipped.map(({ entryId, reason }) => ({
      runId: record.runId, entryId, lane: null, outcome: 'skipped' as const, reason,
    })),
  ];
  for (let start = 0; start < rows.length; start += 500) {
    yield* portStep(() => transaction.insert(wikiGenerationRunEntries).values(rows.slice(start, start + 500)));
  }
  return { status: 'recorded' };
});

function settlementColumns(settlement: WikiGenerationEntrySettlement) {
  switch (settlement.status) {
    case 'selected':
      return { outcome: 'selected' as const, revisionId: settlement.revisionId, reason: null, problems: null };
    case 'proposed':
      return { outcome: 'proposed' as const, proposal: settlement.proposal, revisionId: null, reason: null, problems: null };
    case 'superseded':
      return { outcome: 'superseded' as const, reason: settlement.reason, revisionId: null, problems: null };
    case 'refused': {
      const problems = settlement.problems.join('\n').slice(0, PROBLEMS_MAX_CHARS);
      return { outcome: 'refused' as const, problems: problems === '' ? null : problems, reason: null, revisionId: null };
    }
    case 'failed':
      return { outcome: 'failed' as const, reason: settlement.reason, revisionId: null, problems: null };
  }
}

type SettledOutcome = 'selected' | 'proposed' | 'superseded' | 'refused' | 'failed';

type RunningRun = Pick<typeof wikiGenerationRuns.$inferSelect, 'runId' | 'written' | 'skipped' | 'failed'>;

/** Locks the running row and reads the counters this settlement will advance. */
const lockRunningRun = Effect.fn('wiki-authoring.lock-running-run')(function* (transaction: Transaction, runId: string): Effect.fn.Return<RunningRun | undefined, unknown> {
  const [run] = yield* portStep(() => transaction
    .select({
      runId: wikiGenerationRuns.runId,
      written: wikiGenerationRuns.written,
      skipped: wikiGenerationRuns.skipped,
      failed: wikiGenerationRuns.failed,
    })
    .from(wikiGenerationRuns)
    .where(and(eq(wikiGenerationRuns.runId, runId), eq(wikiGenerationRuns.status, 'running')))
    .for('update'));
  return run;
});

/** Adds what this transaction settled to the locked run and finishes it once nothing is pending. */
const applySettled = Effect.fn('wiki-authoring.apply-settled')(function* (transaction: Transaction, run: RunningRun, settled: readonly SettledOutcome[]) {
  const [pending] = yield* portStep(() => transaction
    .select({ entryId: wikiGenerationRunEntries.entryId })
    .from(wikiGenerationRunEntries)
    .where(and(eq(wikiGenerationRunEntries.runId, run.runId), eq(wikiGenerationRunEntries.outcome, 'pending')))
    .limit(1));
  if (pending && settled.length === 0) return;

  const written = settled.filter((outcome) => outcome === 'selected' || outcome === 'proposed').length;
  const skipped = settled.filter((outcome) => outcome === 'superseded').length;
  const totalWritten = run.written + written;
  const totalFailed = run.failed + settled.length - written - skipped;
  yield* portStep(() => transaction.update(wikiGenerationRuns).set({
    written: totalWritten,
    skipped: run.skipped + skipped,
    failed: totalFailed,
    status: pending ? 'running' : totalFailed === 0 ? 'succeeded' : totalWritten === 0 ? 'failed' : 'partial',
  }).where(eq(wikiGenerationRuns.runId, run.runId)));
});

/**
 * Settles the entries a lane finished. Only pending entries settle, so a
 * replayed step changes nothing it settled before.
 */
export function settleWikiGenerationEntries(
  database: WorkshopDatabase,
  runId: string,
  settlements: readonly WikiGenerationEntrySettlement[],
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    if (settlements.length === 0) return;
    yield* inTransaction(database, (transaction) => Effect.gen(function* () {
      const run = yield* lockRunningRun(transaction, runId);
      if (!run) return;
      const settled: SettledOutcome[] = [];
      for (const settlement of settlements) {
        const columns = settlementColumns(settlement);
        const [row] = yield* portStep(() => transaction
          .update(wikiGenerationRunEntries)
          .set(columns)
          .where(and(
            eq(wikiGenerationRunEntries.runId, runId),
            eq(wikiGenerationRunEntries.entryId, settlement.entryId),
            eq(wikiGenerationRunEntries.outcome, 'pending'),
          ))
          .returning({ outcome: wikiGenerationRunEntries.outcome }));
        if (row !== undefined) settled.push(columns.outcome);
      }
      yield* applySettled(transaction, run, settled);
    }));
  }));
}

/**
 * Settles every entry a lane left pending: the lane could not run, or stopped
 * before it settled them. An entry whose revision the lane already committed
 * is recorded as selected, since its document is written; the rest fail.
 * Returns whether this call settled entries and took ownership of cleanup.
 */
export function failPendingWikiGenerationLane(
  database: WorkshopDatabase,
  input: Readonly<{ runId: string; lane: number; reason: string; inactiveSince?: Date }>,
): Promise<boolean> {
  return runPromise(Effect.gen(function* () {
    return yield* inTransaction(database, (transaction) => Effect.gen(function* () {
      const run = yield* lockRunningRun(transaction, input.runId);
      if (!run) return false;
      const { inactiveSince } = input;
      const lane = and(
        eq(wikiGenerationRunEntries.runId, input.runId),
        eq(wikiGenerationRunEntries.lane, input.lane),
      );
      // An unknown Workflow can still be live. Check its progress under the same lock as settlement.
      const noRecentProgress = inactiveSince && notExists(
        transaction.select({ entryId: wikiGenerationRunEntries.entryId }).from(wikiGenerationRunEntries)
          .where(and(lane, gt(wikiGenerationRunEntries.settledAt, inactiveSince))),
      );
      const lanePending = and(lane, eq(wikiGenerationRunEntries.outcome, 'pending'));
      const pending = yield* portStep(() => transaction
        .select({ entryId: wikiGenerationRunEntries.entryId })
        .from(wikiGenerationRunEntries)
        .where(and(lanePending, noRecentProgress)));
      if (pending.length === 0) return false;
      // A selection commits in its own transaction before the lane records it.
      const operations = pending.map(({ entryId }) => ({
        entryId,
        revisionId: wikiGenerationOperationId(input.runId, entryId),
      }));
      const committed = yield* portStep(() => transaction
        .select({ revisionId: wikiEntryRevisions.revisionId, createdAt: wikiEntryRevisions.createdAt })
        .from(wikiEntryRevisions)
        .where(inArray(wikiEntryRevisions.revisionId, operations.map(({ revisionId }) => revisionId))));
      if (inactiveSince !== undefined && committed.some(({ createdAt }) => createdAt > inactiveSince)) return false;
      const committedIds = new Set(committed.map(({ revisionId }) => revisionId));
      // The run lock fences every pending outcome and generated selection through this transaction.
      const outcomes: SettledOutcome[] = [];
      for (const { entryId, revisionId } of operations) {
        if (committedIds.has(revisionId)) {
          yield* portStep(() => transaction.update(wikiGenerationRunEntries)
            .set(settlementColumns({ entryId, status: 'selected', revisionId }))
            .where(and(lanePending, eq(wikiGenerationRunEntries.entryId, entryId))));
          outcomes.push('selected');
        } else {
          outcomes.push('failed');
        }
      }
      yield* portStep(() => transaction.update(wikiGenerationRunEntries)
        .set({ outcome: 'failed', reason: input.reason })
        .where(lanePending));
      yield* applySettled(transaction, run, outcomes);
      return true;
    }));
  }));
}

/**
 * Whether a lane may start writing: it is among the `limit` oldest lanes,
 * across every run, that still hold pending entries, ordered by their run's
 * start and then by run and lane. A lane leaves the order once it has settled
 * all its entries, by its own groups or by `failPendingWikiGenerationLane`,
 * so no lane releases a place by hand and one that stops releases it when
 * reconciliation settles it. Runs recorded later sort after every lane
 * already in the order (`lockRunOrder`), so at most `limit` admitted lanes
 * write at a time. A lane in the order that is still preparing, refreshing
 * images or waiting to be settled holds its place until it settles.
 */
export function admitWikiGenerationLaneWriting(
  database: Pick<WorkshopDatabase, 'selectDistinct'>,
  input: Readonly<{ runId: string; lane: number }>,
  limit: number,
): Promise<boolean> {
  return runPromise(Effect.gen(function* () {
    const oldest = yield* portStep(() => database
      .selectDistinct({
        startedAt: wikiGenerationRuns.startedAt,
        runId: wikiGenerationRunEntries.runId,
        lane: wikiGenerationRunEntries.lane,
      })
      .from(wikiGenerationRunEntries)
      .innerJoin(wikiGenerationRuns, eq(wikiGenerationRuns.runId, wikiGenerationRunEntries.runId))
      .where(and(eq(wikiGenerationRuns.status, 'running'), eq(wikiGenerationRunEntries.outcome, 'pending')))
      .orderBy(wikiGenerationRuns.startedAt, wikiGenerationRunEntries.runId, wikiGenerationRunEntries.lane)
      .limit(limit));
    return oldest.some(({ runId, lane }) => runId === input.runId && lane === input.lane);
  }));
}

/** A lane of a running run that still holds pending entries. */
export type WikiGenerationUnsettledLane = Readonly<{
  runId: string;
  lane: number;
  /** An unreadable Workflow can be settled only if its lane was inactive since this time. */
  inactiveSince?: Date;
}>;

/**
 * Leave new runs 30 minutes to settle themselves. Sample eligible lanes anew
 * each pass so long-running Workflows cannot monopolize the bounded batch.
 */
export function readUnsettledWikiGenerationLanes(
  database: WorkshopDatabase,
  now = Date.now(),
): Promise<WikiGenerationUnsettledLane[]> {
  return runPromise(Effect.gen(function* () {
    const inactiveSince = new Date(now - 2 * 24 * 60 * 60_000);
    const rows = yield* portStep(() => database
      .select({
        runId: wikiGenerationRunEntries.runId,
        lane: wikiGenerationRunEntries.lane,
        startedAt: wikiGenerationRuns.startedAt,
      })
      .from(wikiGenerationRunEntries)
      .innerJoin(wikiGenerationRuns, eq(wikiGenerationRuns.runId, wikiGenerationRunEntries.runId))
      .where(and(
        eq(wikiGenerationRuns.status, 'running'),
        lt(wikiGenerationRuns.startedAt, new Date(now - 30 * 60_000)),
        eq(wikiGenerationRunEntries.outcome, 'pending'),
      ))
      .groupBy(wikiGenerationRuns.startedAt, wikiGenerationRunEntries.runId, wikiGenerationRunEntries.lane)
      .orderBy(sql`random()`)
      .limit(50));
    // A pending entry always has a lane: only skipped entries have none.
    return rows.flatMap(({ runId, lane, startedAt }) => lane === null ? [] : [{
      runId, lane, inactiveSince: startedAt <= inactiveSince ? inactiveSince : undefined,
    }]);
  }));
}

/** Which entries a previous attempt or correction round already proposed. */
export function readProposedWikiGenerationEntries(
  database: WorkshopDatabase,
  runId: string,
  entryIds: readonly string[],
): Promise<string[]> {
  return runPromise(Effect.gen(function* () {
    if (entryIds.length === 0) return [];
    const rows = yield* portStep(() => database.select({ entryId: wikiGenerationRunEntries.entryId })
      .from(wikiGenerationRunEntries)
      .where(and(
        eq(wikiGenerationRunEntries.runId, runId),
        eq(wikiGenerationRunEntries.outcome, 'proposed'),
        inArray(wikiGenerationRunEntries.entryId, [...entryIds]),
      )));
    return rows.map(({ entryId }) => entryId);
  }));
}

// --- Reads ---

/** What a run's row shows: which status filter it passes. */
export type WikiGenerationRunStatusFilter = 'all' | 'running' | 'failures';

export type WikiGenerationRunCursor = Readonly<{ startedAt: string; runId: string }>;

export type WikiGenerationRunListQuery = Readonly<{
  /** Matches the work's title or its package ID. */
  search: string;
  status: WikiGenerationRunStatusFilter;
  /** Runs a Registry event started, or runs an operator started; `anyone` keeps both. */
  startedBy: 'anyone' | 'automatic' | 'manual';
  cursor: WikiGenerationRunCursor | null;
  limit: number;
}>;

type RegistryRequestKind = (typeof workshopRegistryPublicationRequests.$inferSelect)['kind'];

export type WikiGenerationRunRow = Readonly<{
  runId: string;
  packageRecordId: string;
  packageId: string;
  title: string;
  version: string;
  releaseId: string;
  trigger: 'manual' | 'source_event';
  /** The kind of the Registry event that started an automatic run. */
  event: RegistryRequestKind | null;
  actor: Readonly<{ displayName: string; username: string; publisherId: string }> | null;
  retryOfRunId: string | null;
  scope: 'release' | 'entries';
  rewrite: boolean;
  fallback: boolean;
  model: string | null;
  lanes: number;
  planned: number;
  written: number;
  skipped: number;
  failed: number;
  status: 'running' | 'succeeded' | 'partial' | 'failed';
  startedAt: Date;
  finishedAt: Date | null;
  /** Whether a later run retried this one's failed entries. */
  retried: boolean;
}>;

export type WikiGenerationRunList = Readonly<{
  items: readonly WikiGenerationRunRow[];
  total: number;
  nextCursor: WikiGenerationRunCursor | null;
}>;

const startedAtMilliseconds = sql<Date>`date_trunc('milliseconds', ${wikiGenerationRuns.startedAt})`
  .mapWith(wikiGenerationRuns.startedAt);

const retryRuns = alias(wikiGenerationRuns, 'wiki_generation_retry_runs');

function runFilters(query: Pick<WikiGenerationRunListQuery, 'search' | 'status' | 'startedBy'>): SQL[] {
  const conditions: SQL[] = [];
  if (query.startedBy === 'automatic') conditions.push(eq(wikiGenerationRuns.trigger, 'source_event'));
  if (query.startedBy === 'manual') conditions.push(eq(wikiGenerationRuns.trigger, 'manual'));
  if (query.status === 'running') conditions.push(eq(wikiGenerationRuns.status, 'running'));
  if (query.status === 'failures') conditions.push(inArray(wikiGenerationRuns.status, ['partial', 'failed']));
  if (query.search !== '') {
    const pattern = `%${query.search.replace(/[\\%_]/gu, (character) => `\\${character}`)}%`;
    conditions.push(or(
      ilike(workshopPackageReleases.displayName, pattern),
      ilike(workshopPackages.packageId, pattern),
    )!);
  }
  return conditions;
}

function runRowSelection() {
  return {
    runId: wikiGenerationRuns.runId,
    packageRecordId: wikiGenerationRuns.packageRecordId,
    packageId: workshopPackages.packageId,
    title: workshopPackageReleases.displayName,
    version: workshopPackageReleases.version,
    releaseId: wikiGenerationRuns.releaseId,
    trigger: wikiGenerationRuns.trigger,
    event: workshopRegistryPublicationRequests.kind,
    actorDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
    actorUsername: workshopPublisherProfiles.lastKnownUsername,
    actorPublisherId: workshopPublisherProfiles.publisherId,
    retryOfRunId: wikiGenerationRuns.retryOfRunId,
    scope: wikiGenerationRuns.scope,
    rewrite: wikiGenerationRuns.rewrite,
    fallback: wikiGenerationRuns.fallback,
    model: wikiGenerationRuns.model,
    lanes: wikiGenerationRuns.lanes,
    planned: wikiGenerationRuns.planned,
    written: wikiGenerationRuns.written,
    skipped: wikiGenerationRuns.skipped,
    failed: wikiGenerationRuns.failed,
    status: wikiGenerationRuns.status,
    startedAt: startedAtMilliseconds,
    finishedAt: wikiGenerationRuns.finishedAt,
    // The inner table is aliased, so the run ID names the outer row.
    retried: sql<boolean>`exists (
      select 1 from ${wikiGenerationRuns} as wiki_generation_retry
      where wiki_generation_retry.retry_of_run_id = ${wikiGenerationRuns.runId}
    )`.mapWith(Boolean),
  };
}

/** Runs with their release, package, starting event and actor, ready for a filter. */
function selectRunRows(transaction: Transaction) {
  return transaction
    .select(runRowSelection())
    .from(wikiGenerationRuns)
    .innerJoin(workshopPackageReleases, eq(workshopPackageReleases.releaseId, wikiGenerationRuns.releaseId))
    .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, wikiGenerationRuns.packageRecordId))
    .leftJoin(
      workshopRegistryPublicationRequests,
      eq(workshopRegistryPublicationRequests.requestId, wikiGenerationRuns.registryRequestId),
    )
    .leftJoin(workshopPublisherProfiles, eq(workshopPublisherProfiles.profileId, wikiGenerationRuns.actorProfileId))
    .$dynamic();
}

type SelectedRunRow = Awaited<ReturnType<typeof selectRunRows>>[number];

function runRow(row: SelectedRunRow): WikiGenerationRunRow {
  return {
    runId: row.runId,
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    title: row.title,
    version: row.version,
    releaseId: row.releaseId,
    trigger: row.trigger,
    event: row.event ?? null,
    actor: row.actorDisplayName === null || row.actorUsername === null || row.actorPublisherId === null
      ? null
      : { displayName: row.actorDisplayName, username: row.actorUsername, publisherId: row.actorPublisherId },
    retryOfRunId: row.retryOfRunId,
    scope: row.scope,
    rewrite: row.rewrite,
    fallback: row.fallback,
    model: row.model,
    lanes: row.lanes,
    planned: row.planned,
    written: row.written,
    skipped: row.skipped,
    failed: row.failed,
    status: row.status,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    retried: row.retried,
  };
}

const SNAPSHOT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

/** Runs newest first, with the total the search and status filter match. */
export function listWikiGenerationRuns(
  database: WorkshopDatabase,
  query: WikiGenerationRunListQuery,
): Promise<WikiGenerationRunList> {
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const filters = runFilters(query);
    const cursorFilter = query.cursor === null ? [] : [or(
      lt(startedAtMilliseconds, new Date(query.cursor.startedAt)),
      and(
        eq(startedAtMilliseconds, new Date(query.cursor.startedAt)),
        lt(wikiGenerationRuns.runId, query.cursor.runId),
      ),
    )!];
    const rows = yield* portStep(() => selectRunRows(transaction)
      .where(and(...filters, ...cursorFilter))
      .orderBy(desc(startedAtMilliseconds), desc(wikiGenerationRuns.runId))
      .limit(query.limit + 1));
    const [total] = yield* portStep(() => transaction
      .select({ count: count() })
      .from(wikiGenerationRuns)
      .innerJoin(workshopPackageReleases, eq(workshopPackageReleases.releaseId, wikiGenerationRuns.releaseId))
      .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, wikiGenerationRuns.packageRecordId))
      .where(and(...filters)));
    const items = rows.slice(0, query.limit).map(runRow);
    const last = rows.length > query.limit ? items.at(-1) : undefined;
    return {
      items,
      total: total?.count ?? 0,
      nextCursor: last === undefined ? null : { startedAt: last.startedAt.toISOString(), runId: last.runId },
    };
  }), SNAPSHOT));
}

export type WikiGenerationRunEntryRow = Readonly<{
  entryId: string;
  /** The title of the entry's Wiki page now; null while it has none. */
  title: string | null;
  lane: number | null;
  outcome: typeof wikiGenerationRunEntries.$inferSelect.outcome;
  reason: string | null;
  problems: string | null;
  revisionId: string | null;
  settledAt: Date | null;
  proposal?: Readonly<{
    summary: string;
    currentSummary: string | null;
    base: string | null;
    applied: boolean;
  }>;
}>;

export type WikiGenerationRunDetail = Readonly<{
  run: WikiGenerationRunRow;
  entries: readonly WikiGenerationRunEntryRow[];
}>;

/** One run with every entry it considered, failures first. */
export function readWikiGenerationRun(
  database: WorkshopDatabase,
  runId: string,
): Promise<WikiGenerationRunDetail | null> {
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const [row] = yield* portStep(() => selectRunRows(transaction).where(eq(wikiGenerationRuns.runId, runId)));
    if (row === undefined) return null;
    const order = sql`case ${wikiGenerationRunEntries.outcome}
      when 'failed' then 0 when 'refused' then 1 when 'pending' then 2
      when 'superseded' then 3 when 'skipped' then 4 else 5 end`;
    const entries = yield* portStep(() => transaction
      .select({
        entryId: wikiGenerationRunEntries.entryId,
        title: sql<string | null>`${wikiEntryRevisions.document} -> 'data' ->> 'title'`,
        lane: wikiGenerationRunEntries.lane,
        outcome: wikiGenerationRunEntries.outcome,
        reason: wikiGenerationRunEntries.reason,
        problems: wikiGenerationRunEntries.problems,
        revisionId: wikiGenerationRunEntries.revisionId,
        settledAt: wikiGenerationRunEntries.settledAt,
        base: wikiEntries.headRevisionId,
        proposalSummary: sql<string | null>`${wikiGenerationRunEntries.proposal} -> 'data' ->> 'summary'`,
        acceptedRevisionPruned: wikiGenerationRunEntries.acceptedRevisionPruned,
        currentSummary: sql<string | null>`${wikiEntryRevisions.document} -> 'data' ->> 'summary'`,
      })
      .from(wikiGenerationRunEntries)
      .leftJoin(wikiEntries, eq(wikiEntries.entryId, wikiGenerationRunEntries.entryId))
      .leftJoin(wikiEntryRevisions, eq(wikiEntryRevisions.revisionId, wikiEntries.headRevisionId))
      .where(eq(wikiGenerationRunEntries.runId, runId))
      .orderBy(order, wikiGenerationRunEntries.entryId));
    const approvals = entries
      .filter(({ proposalSummary }) => proposalSummary !== null)
      .map(({ entryId }) => wikiGenerationOperationId(runId, entryId));
    const applied = approvals.length === 0 ? [] : (yield* portStep(() => transaction
      .select({ revisionId: wikiEntryRevisions.revisionId })
      .from(wikiEntryRevisions)
      .where(inArray(wikiEntryRevisions.revisionId, approvals))));
    const appliedIds = new Set(applied.map(({ revisionId }) => revisionId));
    return {
      run: runRow(row),
      entries: entries.map(({ base, proposalSummary, currentSummary, acceptedRevisionPruned, ...entry }) => ({
        ...entry,
        ...(proposalSummary === null ? {} : {
          proposal: {
            summary: proposalSummary, currentSummary, base,
            applied: acceptedRevisionPruned || appliedIds.has(wikiGenerationOperationId(runId, entry.entryId)),
          },
        }),
      })),
    };
  }), SNAPSHOT));
}

/** The package and the failed or refused entries of a finished run, which a retry writes again. */
export function readWikiGenerationRunFailures(
  database: WorkshopDatabase,
  runId: string,
): Promise<Readonly<{ packageId: string; status: WikiGenerationRunRow['status']; entryIds: string[]; rewrite: boolean }> | null> {
  return runPromise(Effect.gen(function* () {
    const [run] = yield* portStep(() => database
      .select({ packageId: workshopPackages.packageId, status: wikiGenerationRuns.status, rewrite: wikiGenerationRuns.rewrite })
      .from(wikiGenerationRuns)
      .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, wikiGenerationRuns.packageRecordId))
      .where(eq(wikiGenerationRuns.runId, runId)));
    if (run === undefined) return null;
    const rows = yield* portStep(() => database
      .select({ entryId: wikiGenerationRunEntries.entryId })
      .from(wikiGenerationRunEntries)
      .where(and(
        eq(wikiGenerationRunEntries.runId, runId),
        inArray(wikiGenerationRunEntries.outcome, ['failed', 'refused']),
      ))
      .orderBy(wikiGenerationRunEntries.entryId));
    return { ...run, entryIds: rows.map(({ entryId }) => entryId) };
  }));
}

/** How long a run with failures counts as waiting for someone. */
export const WIKI_GENERATION_FAILURE_ATTENTION_DAYS = 7;

/**
 * Runs that finished with failures in the last week and that no later run
 * retried: what the management rail counts beside Wiki. Reads at most `limit`.
 */
export function countUnresolvedWikiGenerationFailures(
  database: Pick<WorkshopDatabase, 'select'>,
  now: Date,
  limit: number,
): Promise<number> {
  return runPromise(Effect.gen(function* () {
    const since = new Date(now.getTime() - WIKI_GENERATION_FAILURE_ATTENTION_DAYS * 24 * 60 * 60 * 1000);
    const rows = yield* portStep(() => database
      .select({ runId: wikiGenerationRuns.runId })
      .from(wikiGenerationRuns)
      .where(and(
        inArray(wikiGenerationRuns.status, ['partial', 'failed']),
        isNotNull(wikiGenerationRuns.finishedAt),
        gt(wikiGenerationRuns.finishedAt, since),
        notExists(database
          .select({ runId: retryRuns.runId })
          .from(retryRuns)
          .where(eq(retryRuns.retryOfRunId, wikiGenerationRuns.runId))),
      ))
      .limit(limit));
    return rows.length;
  }));
}
