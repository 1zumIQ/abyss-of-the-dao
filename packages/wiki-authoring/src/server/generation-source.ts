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

import {
  automaticWikiSelectionRefusal,
  highestRelease,
  readWikiYankedAgentSources,
  wikiEntryMember,
  type WikiAutomaticSelectionRefusal,
} from './release-source';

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

export function readWikiGenerationTargets(
  database: WorkshopDatabase,
  packageId: string,
): Promise<WikiGenerationTargets | null> {
  return database.transaction(async (transaction) => {
    const [found] = await transaction
      .select({ packageRecordId: workshopPackages.packageRecordId, deletedAt: workshopPackages.deletedAt })
      .from(workshopPackages)
      .where(eq(workshopPackages.packageId, packageId));
    if (found === undefined) return null;

    const available = await transaction
      .select({
        releaseId: workshopPackageReleases.releaseId,
        version: workshopPackageReleases.version,
        publishedAt: workshopPackageReleases.publishedAt,
      })
      .from(workshopPackageReleases)
      .where(and(
        eq(workshopPackageReleases.packageRecordId, found.packageRecordId),
        isNull(workshopPackageReleases.yankedAt),
      ));
    const latest = highestRelease(available);
    const withdrawn = found.deletedAt !== null;
    if (latest === null) return { packageId, withdrawn, releases: [] };

    // Every Wiki-capable entry of the package's available releases, each with its head.
    const headSource = alias(workshopPackageReleases, 'wiki_head_source');
    const rows = await transaction
      .select({
        releaseId: workshopPackageReleaseEntries.releaseId,
        entryId: workshopPackageReleaseEntries.entryId,
        kind: workshopPackageReleaseEntries.kind,
        visibility: wikiEntryRevisions.visibility,
        contentAuthor: wikiEntryRevisions.contentAuthor,
        sourceReleaseId: wikiEntryRevisions.sourceReleaseId,
        sourceVersion: headSource.version,
        sourceYankedAt: headSource.yankedAt,
      })
      .from(workshopPackageReleaseEntries)
      .leftJoin(wikiEntries, eq(wikiEntries.entryId, workshopPackageReleaseEntries.entryId))
      .leftJoin(wikiEntryRevisions, eq(wikiEntryRevisions.revisionId, wikiEntries.headRevisionId))
      .leftJoin(headSource, eq(headSource.releaseId, wikiEntryRevisions.sourceReleaseId))
      .where(and(
        inArray(workshopPackageReleaseEntries.releaseId, available.map(({ releaseId }) => releaseId)),
        inArray(workshopPackageReleaseEntries.kind, WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS),
      ))
      .orderBy(asc(workshopPackageReleaseEntries.ordinal));

    const inLatest = new Set(rows.filter(({ releaseId }) => releaseId === latest.releaseId).map(({ entryId }) => entryId));
    // Only an entry with a document can fall back: the fallback follows a listed Agent revision.
    const omitted = [...new Set(rows
      .filter(({ entryId, visibility }) => visibility !== null && !inLatest.has(entryId))
      .map(({ entryId }) => entryId))];
    const yankedAgentSources = await readWikiYankedAgentSources(transaction, omitted);
    const versions = new Map(available.map((release) => [release.releaseId, release]));
    /** The release a fallback entry is written from: the highest available one that holds it. */
    const fallbackSource = new Map<string, string>();
    for (const entryId of omitted) {
      if (!wikiEntryMember(latest, false, yankedAgentSources.get(entryId) ?? [])) continue;
      const source = highestRelease(rows
        .filter((row) => row.entryId === entryId)
        .map(({ releaseId }) => versions.get(releaseId)!));
      if (source !== null) fallbackSource.set(entryId, source.releaseId);
    }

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
            };
          return {
            entryId: row.entryId,
            kind,
            refusal: automaticWikiSelectionRefusal(head, release.version),
            headFromRelease: row.sourceReleaseId === release.releaseId,
          };
        }),
    });
    const fallbacks = available
      .filter(({ releaseId }) => [...fallbackSource.values()].includes(releaseId))
      .sort((left, right) => semver.rcompare(left.version, right.version));
    return {
      packageId,
      withdrawn,
      releases: [plan(latest, false), ...fallbacks.map((release) => plan(release, true))],
    };
  }, SNAPSHOT);
}

/** Which of these revisions exist: the operations of a run that already committed. */
export async function readCommittedWikiRevisionIds(
  database: WorkshopDatabase,
  revisionIds: readonly string[],
): Promise<string[]> {
  if (revisionIds.length === 0) return [];
  const rows = await database
    .select({ revisionId: wikiEntryRevisions.revisionId })
    .from(wikiEntryRevisions)
    .where(inArray(wikiEntryRevisions.revisionId, [...revisionIds]));
  return rows.map(({ revisionId }) => revisionId);
}

/** The package a Registry request changed; null for a request that names none. */
export async function readWikiPackageOfRegistryRequest(
  database: WorkshopDatabase,
  requestId: string,
): Promise<string | null> {
  const [row] = await database
    .select({ packageId: workshopPackages.packageId })
    .from(workshopRegistryPublicationRequests)
    .innerJoin(
      workshopPackages,
      eq(workshopPackages.packageRecordId, workshopRegistryPublicationRequests.packageRecordId),
    )
    .where(eq(workshopRegistryPublicationRequests.requestId, requestId));
  return row?.packageId ?? null;
}

/** The package whose release a publication committed; null while it has committed none. */
export async function readWikiPackageOfReleasePublication(
  database: WorkshopDatabase,
  releasePublicationId: string,
): Promise<string | null> {
  const [row] = await database
    .select({ packageId: workshopPackages.packageId })
    .from(workshopPackageReleases)
    .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId))
    .where(eq(workshopPackageReleases.releasePublicationId, releasePublicationId));
  return row?.packageId ?? null;
}
