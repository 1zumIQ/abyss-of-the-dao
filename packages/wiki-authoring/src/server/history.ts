import 'server-only';

import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';

import { WORKSHOP_READ_SNAPSHOT, type WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import {
  wikiEntries,
  wikiEntryRevisions,
  wikiGenerationRunEntries,
  wikiGenerationRuns,
  workshopPackageReleases,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { inTransaction, portStep } from '@daoyuan/effect-kit/ports';

import { wikiGenerationOperationId } from '../generation-operation-id';
import { wikiReleaseEdition } from './release-source';

type PruneRequest = Readonly<{
  runIds: readonly string[];
  revisionIds: readonly string[];
  apply: boolean;
}>;

type Revision = Pick<typeof wikiEntryRevisions.$inferSelect,
  'entryId' | 'revisionId' | 'parentRevisionId' | 'sourceReleaseId' | 'visibility' | 'contentAuthor'
> & { version: string; yankedAt: Date | null };

type Blocker = Readonly<{
  kind: 'current_revision' | 'published_edition' | 'yank_fallback' | 'running_generation';
  id: string;
}>;

/** Reports changes to old editions and to the source facts used for yank fallback. */
function revisionBlockers(
  history: readonly Revision[],
  heads: ReadonlySet<string>,
  removing: ReadonlySet<string>,
): Blocker[] {
  const headVersions = new Map(history.filter(({ revisionId }) => heads.has(revisionId))
    .map(({ entryId, version }) => [entryId, version]));
  const bySource = new Map<string, Revision[]>();
  for (const revision of history) {
    const key = `${revision.entryId}:${revision.sourceReleaseId}`;
    const group = bySource.get(key) ?? [];
    group.push(revision);
    bySource.set(key, group);
  }
  const blockers: Blocker[] = [];
  for (const revisions of bySource.values()) {
    const newest = revisions[0]!;
    const headVersion = headVersions.get(newest.entryId);
    const release = { version: newest.version, available: newest.yankedAt === null };
    const edition = wikiReleaseEdition(revisions, release, headVersion);
    const remaining = wikiReleaseEdition(revisions.filter(({ revisionId }) => !removing.has(revisionId)), release, headVersion);
    // Removing the newest revision changes the edition, also when it hid one.
    if (edition?.revisionId !== remaining?.revisionId) blockers.push({ kind: 'published_edition', id: newest.revisionId });
    if (newest.yankedAt !== null) {
      const evidence = revisions.filter(({ visibility, contentAuthor }) => visibility === 'listed' && contentAuthor === 'agent');
      if (evidence.length > 0 && evidence.every(({ revisionId }) => removing.has(revisionId))) {
        blockers.push({ kind: 'yank_fallback', id: evidence[0]!.revisionId });
      }
    }
  }
  return blockers;
}

/** Deletes exactly the named history. Both sets are planned and changed in one transaction. */
export function pruneWikiHistory(database: WorkshopDatabase, request: PruneRequest) {
  const wantedRuns = new Set(request.runIds);
  const wantedRevisions = new Set(request.revisionIds);
  const runIds = [...wantedRuns];
  const revisionIds = [...wantedRevisions];
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const selectingEntries = transaction.selectDistinct({ entryId: wikiEntryRevisions.entryId })
      .from(wikiEntryRevisions).where(inArray(wikiEntryRevisions.revisionId, revisionIds));
    // Revision writers and prune both lock the entry before locking a generation run.
    const headQuery = transaction.select({ revisionId: wikiEntries.headRevisionId })
      .from(wikiEntries).where(inArray(wikiEntries.entryId, selectingEntries)).orderBy(wikiEntries.entryId);
    const editorial = revisionIds.length === 0 ? [] : (yield* portStep(() => (request.apply ? headQuery.for('update') : headQuery)));

    const historyQuery = transaction.select({
      entryId: wikiEntryRevisions.entryId,
      revisionId: wikiEntryRevisions.revisionId,
      parentRevisionId: wikiEntryRevisions.parentRevisionId,
      sourceReleaseId: wikiEntryRevisions.sourceReleaseId,
      contentAuthor: wikiEntryRevisions.contentAuthor,
      visibility: wikiEntryRevisions.visibility,
      version: workshopPackageReleases.version,
      yankedAt: workshopPackageReleases.yankedAt,
    }).from(wikiEntryRevisions)
      .innerJoin(workshopPackageReleases, eq(workshopPackageReleases.releaseId, wikiEntryRevisions.sourceReleaseId))
      .where(inArray(wikiEntryRevisions.entryId, selectingEntries))
      .orderBy(desc(wikiEntryRevisions.createdAt), desc(wikiEntryRevisions.revisionId));
    const history = revisionIds.length === 0 ? [] : (yield* portStep(() => (
      request.apply ? historyQuery.for('share', { of: workshopPackageReleases }) : historyQuery
    )));

    const affectedEntries = new Set(history.map(({ entryId }) => entryId));
    const outcomes = yield* portStep(() => transaction.select({
      runId: wikiGenerationRunEntries.runId,
      entryId: wikiGenerationRunEntries.entryId,
      revisionId: wikiGenerationRunEntries.revisionId,
      outcome: wikiGenerationRunEntries.outcome,
    }).from(wikiGenerationRunEntries).where(or(
      inArray(wikiGenerationRunEntries.runId, runIds),
      inArray(wikiGenerationRunEntries.entryId, [...affectedEntries]),
    )).orderBy(wikiGenerationRunEntries.runId, wikiGenerationRunEntries.entryId));
    const affectedRuns = new Set(runIds);
    for (const { runId, entryId, outcome } of outcomes) {
      if (affectedEntries.has(entryId) && (outcome === 'pending' || outcome === 'selected' || outcome === 'proposed')) {
        affectedRuns.add(runId);
      }
    }
    const runQuery = transaction.select({
      runId: wikiGenerationRuns.runId,
      releaseId: wikiGenerationRuns.releaseId,
      status: wikiGenerationRuns.status,
      retryOfRunId: wikiGenerationRuns.retryOfRunId,
    }).from(wikiGenerationRuns).where(or(
      inArray(wikiGenerationRuns.runId, [...affectedRuns]),
      inArray(wikiGenerationRuns.retryOfRunId, runIds),
    )).orderBy(wikiGenerationRuns.runId);
    const runs = yield* portStep(() => (request.apply ? runQuery.for('update') : runQuery));
    const removingRuns = runs.filter(({ runId }) => wantedRuns.has(runId));
    const removingRevisions = history.filter(({ revisionId }) => wantedRevisions.has(revisionId));
    const clearedRetryLinks = runs.filter(({ runId, retryOfRunId }) =>
      !wantedRuns.has(runId) && retryOfRunId !== null && wantedRuns.has(retryOfRunId))
      .map(({ runId }) => runId);
    // Every row read here is either directly affected or retains a retry link to a run being pruned.
    const running = runs.filter(({ status }) => status === 'running');
    const heads = new Set(editorial.flatMap(({ revisionId }) => revisionId === null ? [] : [revisionId]));
    const blockers: Blocker[] = [
      ...removingRevisions.filter(({ revisionId }) => heads.has(revisionId))
        .map(({ revisionId }) => ({ kind: 'current_revision' as const, id: revisionId })),
      ...revisionBlockers(history, heads, wantedRevisions),
      ...running.map(({ runId }) => ({ kind: 'running_generation' as const, id: runId })),
    ];
    const clearedParents = history.filter(({ revisionId, parentRevisionId }) =>
      !wantedRevisions.has(revisionId) && parentRevisionId !== null && wantedRevisions.has(parentRevisionId))
      .map(({ revisionId }) => revisionId);
    const retainedOutcomes = outcomes.filter(({ runId }) => !wantedRuns.has(runId));
    const clearedResults = retainedOutcomes.filter(({ revisionId }) => revisionId !== null && wantedRevisions.has(revisionId))
      .map(({ runId, entryId }) => ({ runId, entryId }));
    const preservedApprovals = retainedOutcomes.filter(({ outcome, runId, entryId }) =>
      outcome === 'proposed' && wantedRevisions.has(wikiGenerationOperationId(runId, entryId)))
      .map(({ runId, entryId }) => ({ runId, entryId }));
    const plan = {
      runs: removingRuns.map((run) => ({
        ...run, entryIds: outcomes.filter(({ runId }) => runId === run.runId).map(({ entryId }) => entryId),
      })),
      revisions: removingRevisions.map(({ revisionId, entryId }) => ({ revisionId, entryId })),
      missingRunIds: runIds.filter((id) => !removingRuns.some(({ runId }) => runId === id)),
      missingRevisionIds: revisionIds.filter((id) => !removingRevisions.some(({ revisionId }) => revisionId === id)),
      clearedParents,
      clearedRetryLinks,
      retainedRetryParents: [...new Set(removingRuns.flatMap(({ retryOfRunId }) =>
        retryOfRunId === null || wantedRuns.has(retryOfRunId) ? [] : [retryOfRunId]))],
      clearedResults,
      preservedApprovals,
      blockers,
    };
    if (!request.apply || blockers.length > 0) return { ...plan, applied: false };

    yield* portStep(() => transaction.execute(sql`set local daoyuan.wiki_history_prune = 'on'`));
    if (runIds.length > 0) {
      yield* portStep(() => transaction.delete(wikiGenerationRunEntries).where(inArray(wikiGenerationRunEntries.runId, runIds)));
      if (clearedRetryLinks.length > 0) {
        yield* portStep(() => transaction.update(wikiGenerationRuns).set({ retryOfRunId: null })
          .where(inArray(wikiGenerationRuns.runId, clearedRetryLinks)));
      }
      yield* portStep(() => transaction.delete(wikiGenerationRuns).where(inArray(wikiGenerationRuns.runId, runIds)));
    }
    if (revisionIds.length > 0) {
      if (clearedParents.length > 0) {
        yield* portStep(() => transaction.update(wikiEntryRevisions).set({ parentRevisionId: null })
          .where(inArray(wikiEntryRevisions.revisionId, clearedParents)));
      }
      if (clearedResults.length > 0) {
        yield* portStep(() => transaction.update(wikiGenerationRunEntries).set({ revisionId: null })
          .where(inArray(wikiGenerationRunEntries.revisionId, revisionIds)));
      }
      for (const { runId, entryId } of preservedApprovals) {
        yield* portStep(() => transaction.update(wikiGenerationRunEntries).set({ acceptedRevisionPruned: true }).where(and(
          eq(wikiGenerationRunEntries.runId, runId), eq(wikiGenerationRunEntries.entryId, entryId),
        )));
      }
      yield* portStep(() => transaction.delete(wikiEntryRevisions).where(inArray(wikiEntryRevisions.revisionId, revisionIds)));
    }
    return { ...plan, applied: true };
  }), request.apply
    ? { isolationLevel: WORKSHOP_READ_SNAPSHOT.isolationLevel }
    : WORKSHOP_READ_SNAPSHOT));
}
