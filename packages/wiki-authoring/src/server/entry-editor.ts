import 'server-only';

import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import { WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS, workshopEntryWikiKind } from '@daoyuan/domain/entry-content/facts';
import {
  wikiEntries,
  wikiEntryRevisions,
  workshopPackageEntryIdentities,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { inTransaction, portStep } from '@daoyuan/effect-kit/ports';

import { wikiEntryRevisionColumns, type WikiEntryRevision } from './entry-revisions';
import {
  highestRelease,
  readWikiYankedAgentSources,
  wikiEntryContentEquals,
  wikiEntryMember,
  wikiEntryPublic,
} from './release-source';

/**
 * What editors read: an entry's head with its source status, its history and
 * a package's editable entries. All of it comes from PostgreSQL, where a save
 * is visible at once and history survives withdrawal.
 */

export type WikiEntryRelease = Readonly<{
  releaseId: string;
  version: string;
  displayName: string;
}>;

export type WikiEntryEditorState = Readonly<{
  entryId: string;
  packageRecordId: string;
  packageId: string;
  packageWithdrawn: boolean;
  /** The package's highest available release by SemVer. */
  latestRelease: (WikiEntryRelease & Readonly<{ containsEntry: boolean }>) | null;
  /**
   * The release a first revision is written against: the highest available
   * one that holds the entry as a character or Worldbook entry.
   */
  initialSource: (WikiEntryRelease & Readonly<{ kind: WikiEntryKind }>) | null;
  head: (WikiEntryRevision & Readonly<{
    document: unknown;
    sourceVersion: string;
    /** False once the source release is yanked. */
    sourceAvailable: boolean;
  }>) | null;
  /** Whether a publication includes the entry now, by the rule the publication source applies. */
  public: boolean;
}>;

export type WikiEntryHistoryItem = WikiEntryRevision & Readonly<{
  title: string | null;
  sourceVersion: string;
  actorName: string | null;
  contentAuthorName: string | null;
}>;

export type WikiPackageEntries = Readonly<{
  packageId: string;
  withdrawn: boolean;
  /** The highest available release, whose entries are listed. */
  release: WikiEntryRelease | null;
  entries: readonly Readonly<{
    entryId: string;
    kind: WikiEntryKind;
    head: Readonly<{
      revisionId: string;
      title: string | null;
      visibility: 'listed' | 'hidden';
      contentAuthor: 'agent' | 'human';
      sourceReleaseId: string;
      /** Whether the head's source release holds the same content of the entry as `release`. */
      sourceCurrent: boolean;
    }> | null;
  }>[];
}>;

const SNAPSHOT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

const documentTitle = sql<string | null>`${wikiEntryRevisions.document} -> 'data' ->> 'title'`;

export function readWikiEntryEditorState(
  database: WorkshopDatabase,
  entryId: string,
): Promise<WikiEntryEditorState | null> {
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const [entry] = yield* portStep(() => transaction
      .select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        deletedAt: workshopPackages.deletedAt,
      })
      .from(workshopPackageEntryIdentities)
      .innerJoin(
        workshopPackages,
        eq(workshopPackages.packageRecordId, workshopPackageEntryIdentities.packageRecordId),
      )
      .where(eq(workshopPackageEntryIdentities.entryId, entryId)));
    if (entry === undefined) return null;

    const releases = yield* portStep(() => transaction
      .select({
        releaseId: workshopPackageReleases.releaseId,
        version: workshopPackageReleases.version,
        displayName: workshopPackageReleases.displayName,
        publishedAt: workshopPackageReleases.publishedAt,
        yankedAt: workshopPackageReleases.yankedAt,
      })
      .from(workshopPackageReleases)
      .where(eq(workshopPackageReleases.packageRecordId, entry.packageRecordId)));
    const contained = new Map((yield* portStep(() => transaction
      .select({
        releaseId: workshopPackageReleaseEntries.releaseId,
        kind: workshopPackageReleaseEntries.kind,
      })
      .from(workshopPackageReleaseEntries)
      .where(eq(workshopPackageReleaseEntries.entryId, entryId))))
      .map(({ releaseId, kind }) => [releaseId, workshopEntryWikiKind(kind)]));
    const [head] = yield* portStep(() => transaction
      .select({ ...wikiEntryRevisionColumns, document: wikiEntryRevisions.document })
      .from(wikiEntries)
      .innerJoin(wikiEntryRevisions, eq(wikiEntryRevisions.revisionId, wikiEntries.headRevisionId))
      .where(eq(wikiEntries.entryId, entryId)));

    const release = ({ releaseId, version, displayName }: (typeof releases)[number]) => (
      { releaseId, version, displayName }
    );
    const available = releases.filter(({ yankedAt }) => yankedAt === null);
    const latest = highestRelease(available);
    const initial = highestRelease(available.filter(({ releaseId }) => (
      (contained.get(releaseId) ?? null) !== null
    )));
    const initialKind = initial === null ? null : contained.get(initial.releaseId) ?? null;
    const source = head === undefined
      ? undefined
      : releases.find(({ releaseId }) => releaseId === head.sourceReleaseId);
    if (head !== undefined && source === undefined) {
      return yield* Effect.fail(new Error(`Wiki revision ${head.revisionId} names a release outside its package`));
    }
    const latestContainsEntry = latest !== null && contained.has(latest.releaseId);
    const packageWithdrawn = entry.deletedAt !== null;
    const yankedAgentSources = latestContainsEntry
      ? []
      : (yield* readWikiYankedAgentSources(transaction, [entryId])).get(entryId) ?? [];
    return {
      entryId,
      packageRecordId: entry.packageRecordId,
      packageId: entry.packageId,
      packageWithdrawn,
      latestRelease: latest === null ? null : { ...release(latest), containsEntry: latestContainsEntry },
      initialSource: initial === null || initialKind === null
        ? null
        : { ...release(initial), kind: initialKind },
      head: head === undefined || source === undefined ? null : {
        ...head,
        sourceVersion: source.version,
        sourceAvailable: source.yankedAt === null,
      },
      public: wikiEntryPublic({
        head: head === undefined || source === undefined
          ? null
          : { visibility: head.visibility, sourceAvailable: source.yankedAt === null },
        packageWithdrawn,
        member: wikiEntryMember(latest, latestContainsEntry, yankedAgentSources),
      }),
    };
  }), SNAPSHOT));
}

/** An entry's revisions, newest first, without their documents. */
export function readWikiEntryHistory(
  database: WorkshopDatabase,
  entryId: string,
  limit = 100,
): Promise<WikiEntryHistoryItem[]> {
  const actor = alias(workshopPublisherProfiles, 'wiki_revision_actor');
  const author = alias(workshopPublisherProfiles, 'wiki_revision_author');
  return database
    .select({
      ...wikiEntryRevisionColumns,
      title: documentTitle,
      sourceVersion: workshopPackageReleases.version,
      actorName: actor.publicDisplayName,
      contentAuthorName: author.publicDisplayName,
    })
    .from(wikiEntryRevisions)
    .innerJoin(
      workshopPackageReleases,
      eq(workshopPackageReleases.releaseId, wikiEntryRevisions.sourceReleaseId),
    )
    .leftJoin(actor, eq(actor.profileId, wikiEntryRevisions.actorProfileId))
    .leftJoin(author, eq(author.profileId, wikiEntryRevisions.contentAuthorProfileId))
    .where(eq(wikiEntryRevisions.entryId, entryId))
    .orderBy(desc(wikiEntryRevisions.createdAt), desc(wikiEntryRevisions.revisionId))
    .limit(limit);
}

/** One revision of an entry with its document, as history shows it. */
export function readWikiEntryRevision(
  database: WorkshopDatabase,
  entryId: string,
  revisionId: string,
): Promise<(WikiEntryRevision & Readonly<{ document: unknown }>) | null> {
  return runPromise(Effect.gen(function* () {
    const [revision] = yield* portStep(() => database
      .select({ ...wikiEntryRevisionColumns, document: wikiEntryRevisions.document })
      .from(wikiEntryRevisions)
      .where(and(
        eq(wikiEntryRevisions.revisionId, revisionId),
        eq(wikiEntryRevisions.entryId, entryId),
      )));
    return revision ?? null;
  }));
}

/**
 * The character and Worldbook entries of a package's highest available
 * release, in release order, each with its editorial head.
 */
export function readWikiPackageEntries(
  database: WorkshopDatabase,
  packageRecordId: string,
): Promise<WikiPackageEntries | null> {
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const [found] = yield* portStep(() => transaction
      .select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        deletedAt: workshopPackages.deletedAt,
      })
      .from(workshopPackages)
      .where(eq(workshopPackages.packageRecordId, packageRecordId)));
    if (found === undefined) return null;
    const { packageId } = found;

    const release = highestRelease((yield* portStep(() => transaction
      .select({
        releaseId: workshopPackageReleases.releaseId,
        version: workshopPackageReleases.version,
        displayName: workshopPackageReleases.displayName,
      })
      .from(workshopPackageReleases)
      .where(and(
        eq(workshopPackageReleases.packageRecordId, found.packageRecordId),
        isNull(workshopPackageReleases.yankedAt),
      )))));
    const withdrawn = found.deletedAt !== null;
    if (release === null) return { packageId, withdrawn, release, entries: [] };

    const rows = yield* portStep(() => transaction
      .select({
        entryId: workshopPackageReleaseEntries.entryId,
        kind: workshopPackageReleaseEntries.kind,
        revisionId: wikiEntryRevisions.revisionId,
        title: documentTitle,
        visibility: wikiEntryRevisions.visibility,
        contentAuthor: wikiEntryRevisions.contentAuthor,
        sourceReleaseId: wikiEntryRevisions.sourceReleaseId,
        sourceCurrent: wikiEntryContentEquals(
          workshopPackageReleaseEntries.entryId,
          workshopPackageReleaseEntries.releaseId,
          wikiEntryRevisions.sourceReleaseId,
        ),
      })
      .from(workshopPackageReleaseEntries)
      .leftJoin(wikiEntries, eq(wikiEntries.entryId, workshopPackageReleaseEntries.entryId))
      .leftJoin(wikiEntryRevisions, eq(wikiEntryRevisions.revisionId, wikiEntries.headRevisionId))
      .where(and(
        eq(workshopPackageReleaseEntries.releaseId, release.releaseId),
        inArray(workshopPackageReleaseEntries.kind, WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS),
      ))
      .orderBy(asc(workshopPackageReleaseEntries.ordinal)));
    return {
      packageId,
      withdrawn,
      release,
      entries: rows.map((row) => {
        const kind = workshopEntryWikiKind(row.kind);
        if (kind === null) throw new Error(`Release entry ${row.entryId} has no Wiki document kind`);
        return {
          entryId: row.entryId,
          kind,
          head: row.revisionId === null || row.visibility === null
            || row.contentAuthor === null || row.sourceReleaseId === null
            ? null
            : {
              revisionId: row.revisionId,
              title: row.title,
              visibility: row.visibility,
              contentAuthor: row.contentAuthor,
              sourceReleaseId: row.sourceReleaseId,
              sourceCurrent: row.sourceCurrent,
            },
        };
      }),
    };
  }), SNAPSHOT));
}
