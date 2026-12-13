import 'server-only';

import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import semver from 'semver';

import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import { WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS, workshopEntryWikiKind } from '@daoyuan/domain/entry-content/facts';
import {
  wikiEntries,
  wikiEntryRevisions,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
  workshopPackages,
  workshopRegistryPublicationRequests,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { inTransaction, portStep } from '@daoyuan/effect-kit/ports';

import {
  automaticWikiSelectionRefusal,
  highestRelease,
  readLockedWikiHeads,
  readWikiYankedAgentSources,
  wikiEntryContentEquals,
  wikiEntryGenerationSource,
  type WikiAutomaticSelectionRefusal,
} from './release-source';
import { wikiReleaseEntryInProgress } from './generation-runs';

/**
 * What a generation run reads of PostgreSQL before it starts: which releases
 * of a package it writes from, which of their entries the automatic rule
 * would let a result replace, and which package a Registry event concerns.
 */

export type WikiGenerationRelease = Readonly<{
  releaseId: string;
  version: string;
  /**
   * False for the package's highest available release. True for an older
   * release that a yank fallback writes from, because the highest available
   * one omits the entry.
   */
  fallback: boolean;
  /**
   * The character and Worldbook entries a run of this release may write, in
   * release order. `refusal` is why the automatic rule would discard a result
   * for the entry now, or null when it would select one.
   */
  entries: readonly Readonly<{
    entryId: string;
    kind: WikiEntryKind;
    refusal: WikiAutomaticSelectionRefusal | null;
    /** Whether the entry's head was written from this release, which only a rewrite replaces. */
    headFromRelease: boolean;
    /**
     * Whether another run still writes this release entry when planning
     * reads it. Recording a run is what refuses such an entry.
     */
    inProgress: boolean;
  }>[];
}>;

export type WikiGenerationTargets = Readonly<{
  packageId: string;
  withdrawn: boolean;
  /**
   * The package's highest available release by SemVer first, with every Wiki
   * entry it holds; then, highest first, each older release a yank fallback
   * writes from, with only the entries that fall back to it. Empty when the
   * package offers no release.
   */
  releases: readonly WikiGenerationRelease[];
}>;

const SNAPSHOT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

/** How often planning reads again when a head it kept as unchanged moved meanwhile. */
const CONFIRMATION_ATTEMPTS = 3;

type Snapshot = Readonly<{
  targets: WikiGenerationTargets;
  /** The head each `unchanged_source` refusal was decided against. */
  unchanged: ReadonlyMap<string, string | null>;
}>;

/**
 * The generation targets of a package, with every `unchanged_source`
 * refusal confirmed against the committed head.
 *
 * Planning starts only after a release commits, and reads one snapshot. A
 * selection of an older release's result can commit after that snapshot
 * while having read the release list before the new release committed: the
 * snapshot then keeps an old head as unchanged while the selection replaces
 * it with a document of different content. To close that, each kept head is
 * read again under `FOR SHARE` at READ COMMITTED (`readLockedWikiHeads`).
 * A selection holds its head `FOR UPDATE` from before it reads the release
 * list until it commits, so the two serialize:
 *
 * - The selection locked first. The share lock waits for its commit and
 *   finds a different head, and planning reads again: the new head's
 *   content differs from the release, so the entry is planned.
 * - The share lock came first. The selection locks after it, so it reads a
 *   release list that holds the new release and supersedes its result as
 *   `changed_source` (`selectGeneratedWikiEntryRevision`).
 *
 * A head that keeps moving after a few reads is planned anyway; the
 * selection recheck discards a redundant result.
 */
export function readWikiGenerationTargets(
  database: WorkshopDatabase,
  packageId: string,
): Promise<WikiGenerationTargets | null> {
  return runPromise(Effect.gen(function* () {
    for (let attempt = 1; ; attempt += 1) {
      const snapshot = yield* portStep(() => readSnapshot(database, packageId));
      if (snapshot === null) return null;
      const locked = yield* readLockedWikiHeads(database, [...snapshot.unchanged.keys()]);
      const moved = new Set([...snapshot.unchanged]
        .filter(([entryId, headRevisionId]) => (locked.get(entryId) ?? null) !== headRevisionId)
        .map(([entryId]) => entryId));
      if (moved.size === 0) return snapshot.targets;
      if (attempt < CONFIRMATION_ATTEMPTS) continue;
      return {
        ...snapshot.targets,
        releases: snapshot.targets.releases.map((release) => ({
          ...release,
          entries: release.entries.map((entry) => (
            moved.has(entry.entryId) ? { ...entry, refusal: null } : entry
          )),
        })),
      };
    }
  }));
}

function readSnapshot(database: WorkshopDatabase, packageId: string): Promise<Snapshot | null> {
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const [found] = yield* portStep(() => transaction
      .select({ packageRecordId: workshopPackages.packageRecordId, deletedAt: workshopPackages.deletedAt })
      .from(workshopPackages)
      .where(eq(workshopPackages.packageId, packageId)));
    if (found === undefined) return null;

    const available = yield* portStep(() => transaction
      .select({
        releaseId: workshopPackageReleases.releaseId,
        version: workshopPackageReleases.version,
        publishedAt: workshopPackageReleases.publishedAt,
      })
      .from(workshopPackageReleases)
      .where(and(
        eq(workshopPackageReleases.packageRecordId, found.packageRecordId),
        isNull(workshopPackageReleases.yankedAt),
      )));
    const latest = highestRelease(available);
    const withdrawn = found.deletedAt !== null;
    if (latest === null) return { targets: { packageId, withdrawn, releases: [] }, unchanged: new Map() };

    // Every Wiki-capable entry of the package's available releases, each with its head.
    const headSource = alias(workshopPackageReleases, 'wiki_head_source');
    const rows = yield* portStep(() => transaction
      .select({
        releaseId: workshopPackageReleaseEntries.releaseId,
        entryId: workshopPackageReleaseEntries.entryId,
        kind: workshopPackageReleaseEntries.kind,
        headRevisionId: wikiEntries.headRevisionId,
        visibility: wikiEntryRevisions.visibility,
        contentAuthor: wikiEntryRevisions.contentAuthor,
        sourceReleaseId: wikiEntryRevisions.sourceReleaseId,
        sourceVersion: headSource.version,
        sourceYankedAt: headSource.yankedAt,
        inProgress: wikiReleaseEntryInProgress(transaction),
        sourceContentEqual: wikiEntryContentEquals(
          workshopPackageReleaseEntries.entryId,
          workshopPackageReleaseEntries.releaseId,
          wikiEntryRevisions.sourceReleaseId,
        ),
      })
      .from(workshopPackageReleaseEntries)
      .leftJoin(wikiEntries, eq(wikiEntries.entryId, workshopPackageReleaseEntries.entryId))
      .leftJoin(wikiEntryRevisions, eq(wikiEntryRevisions.revisionId, wikiEntries.headRevisionId))
      .leftJoin(headSource, eq(headSource.releaseId, wikiEntryRevisions.sourceReleaseId))
      .where(and(
        inArray(workshopPackageReleaseEntries.releaseId, available.map(({ releaseId }) => releaseId)),
        inArray(workshopPackageReleaseEntries.kind, WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS),
      ))
      .orderBy(asc(workshopPackageReleaseEntries.ordinal)));

    const inLatest = new Set(rows.filter(({ releaseId }) => releaseId === latest.releaseId).map(({ entryId }) => entryId));
    // Only an entry with a document can fall back: the fallback follows a listed Agent revision.
    const omitted = [...new Set(rows
      .filter(({ entryId, visibility }) => visibility !== null && !inLatest.has(entryId))
      .map(({ entryId }) => entryId))];
    const yankedAgentSources = yield* readWikiYankedAgentSources(transaction, omitted);
    const versions = new Map(available.map((release) => [release.releaseId, release]));
    /** The release a fallback entry is written from: the highest available one that holds it. */
    const fallbackSource = new Map<string, string>();
    for (const entryId of omitted) {
      const source = wikiEntryGenerationSource(
        latest,
        rows.filter((row) => row.entryId === entryId).map(({ releaseId }) => versions.get(releaseId)!),
        yankedAgentSources.get(entryId) ?? [],
      );
      if (source !== null) fallbackSource.set(entryId, source.releaseId);
    }

    const unchanged = new Map<string, string | null>();
    const plan = (release: (typeof available)[number], fallback: boolean): WikiGenerationRelease => ({
      releaseId: release.releaseId,
      version: release.version,
      fallback,
      entries: rows
        .filter((row) => row.releaseId === release.releaseId
          && (fallback ? fallbackSource.get(row.entryId) === release.releaseId : true))
        .map((row) => {
          const kind = workshopEntryWikiKind(row.kind);
          if (kind === null) throw new Error(`Release entry ${row.entryId} has no Wiki document kind`);
          const head = row.visibility === null || row.contentAuthor === null || row.sourceVersion === null
            ? null
            : {
              visibility: row.visibility,
              contentAuthor: row.contentAuthor,
              sourceVersion: row.sourceVersion,
              sourceAvailable: row.sourceYankedAt === null,
              sourceContentEqual: row.sourceContentEqual,
            };
          const refusal = automaticWikiSelectionRefusal(head, release.version);
          if (refusal === 'unchanged_source') unchanged.set(row.entryId, row.headRevisionId);
          return {
            entryId: row.entryId,
            kind,
            refusal,
            headFromRelease: row.sourceReleaseId === release.releaseId,
            inProgress: row.inProgress,
          };
        }),
    });
    const fallbacks = available
      .filter(({ releaseId }) => [...fallbackSource.values()].includes(releaseId))
      .sort((left, right) => semver.rcompare(left.version, right.version));
    const releases = [plan(latest, false), ...fallbacks.map((release) => plan(release, true))];
    return { targets: { packageId, withdrawn, releases }, unchanged };
  }), SNAPSHOT));
}

/** Which of these revisions exist: the operations of a run that already committed. */
export function readCommittedWikiRevisionIds(
  database: WorkshopDatabase,
  revisionIds: readonly string[],
): Promise<string[]> {
  return runPromise(Effect.gen(function* () {
    if (revisionIds.length === 0) return [];
    const rows = yield* portStep(() => database
      .select({ revisionId: wikiEntryRevisions.revisionId })
      .from(wikiEntryRevisions)
      .where(inArray(wikiEntryRevisions.revisionId, [...revisionIds])));
    return rows.map(({ revisionId }) => revisionId);
  }));
}

/** The package a Registry request changed; null for a request that names none. */
export function readWikiPackageOfRegistryRequest(
  database: WorkshopDatabase,
  requestId: string,
): Promise<string | null> {
  return runPromise(Effect.gen(function* () {
    const [row] = yield* portStep(() => database
      .select({ packageId: workshopPackages.packageId })
      .from(workshopRegistryPublicationRequests)
      .innerJoin(
        workshopPackages,
        eq(workshopPackages.packageRecordId, workshopRegistryPublicationRequests.packageRecordId),
      )
      .where(eq(workshopRegistryPublicationRequests.requestId, requestId)));
    return row?.packageId ?? null;
  }));
}

/** The package whose release a publication committed; null while it has committed none. */
export const readWikiPackageOfReleasePublication = Effect.fn('wiki-authoring.read-wiki-package-of-release-publication')(function* (
  database: WorkshopDatabase,
  releasePublicationId: string,
): Effect.fn.Return<string | null, unknown> {
  const [row] = yield* portStep(() => database
    .select({ packageId: workshopPackages.packageId })
    .from(workshopPackageReleases)
    .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId))
    .where(eq(workshopPackageReleases.releasePublicationId, releasePublicationId)));
  return row?.packageId ?? null;
});
