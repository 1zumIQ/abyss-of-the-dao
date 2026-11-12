import 'server-only';

import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import semver from 'semver';

import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import {
  wikiBuiltinDatasets,
  wikiEntries,
  wikiEntryRevisions,
  workshopPackageEntryIdentities,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
  workshopPackages,
} from '@daoyuan/database/workshop/schema';

import type {
  WikiPublicationSelections,
  WikiSelectedEntry,
  WikiSelectedRevision,
} from '../publication/projection';
import {
  highestRelease,
  readWikiYankedAgentSources,
  wikiEntryMember,
  wikiEntryPublic,
} from './release-source';

/**
 * Reads what a publication projects from one consistent snapshot: builtin
 * Dataset references and the Workshop editorial heads that are public now,
 * each with its editions of earlier releases.
 *
 * Which heads are public is `wikiEntryPublic`'s decision, derived here on
 * every read; no column stores it. The facts are read first and the
 * documents only for the heads the rule admits.
 */
export function readWikiPublicationSelections(
  database: WorkshopDatabase,
): Promise<WikiPublicationSelections> {
  return database.transaction(async (transaction) => {
    const builtin = await transaction
      .select({
        datasetId: wikiBuiltinDatasets.datasetId,
        manifestRevision: wikiBuiltinDatasets.manifestRevision,
      })
      .from(wikiBuiltinDatasets);

    const heads = await transaction
      .select({
        entryId: wikiEntries.entryId,
        revisionId: wikiEntryRevisions.revisionId,
        sourceReleaseId: wikiEntryRevisions.sourceReleaseId,
        visibility: wikiEntryRevisions.visibility,
        sourceVersion: workshopPackageReleases.version,
        sourceYankedAt: workshopPackageReleases.yankedAt,
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageDeletedAt: workshopPackages.deletedAt,
      })
      .from(wikiEntries)
      .innerJoin(wikiEntryRevisions, eq(wikiEntryRevisions.revisionId, wikiEntries.headRevisionId))
      .innerJoin(
        workshopPackageEntryIdentities,
        eq(workshopPackageEntryIdentities.entryId, wikiEntries.entryId),
      )
      .innerJoin(
        workshopPackages,
        eq(workshopPackages.packageRecordId, workshopPackageEntryIdentities.packageRecordId),
      )
      .innerJoin(
        workshopPackageReleases,
        eq(workshopPackageReleases.releaseId, wikiEntryRevisions.sourceReleaseId),
      );
    if (heads.length === 0) return { builtin, entries: [] };

    const available = await transaction
      .select({
        releaseId: workshopPackageReleases.releaseId,
        packageRecordId: workshopPackageReleases.packageRecordId,
        version: workshopPackageReleases.version,
        displayName: workshopPackageReleases.displayName,
        publishedAt: workshopPackageReleases.publishedAt,
      })
      .from(workshopPackageReleases)
      .where(and(
        isNull(workshopPackageReleases.yankedAt),
        inArray(
          workshopPackageReleases.packageRecordId,
          [...new Set(heads.map(({ packageRecordId }) => packageRecordId))],
        ),
      ));
    const latest = new Map<string, (typeof available)[number]>();
    for (const packageRecordId of new Set(available.map((release) => release.packageRecordId))) {
      const release = highestRelease(available.filter((candidate) => (
        candidate.packageRecordId === packageRecordId
      )));
      if (release !== null) latest.set(packageRecordId, release);
    }

    const inLatest = new Set((await transaction
      .select({ entryId: workshopPackageReleaseEntries.entryId })
      .from(workshopPackageReleaseEntries)
      .where(and(
        inArray(
          workshopPackageReleaseEntries.releaseId,
          [...latest.values()].map(({ releaseId }) => releaseId),
        ),
        inArray(workshopPackageReleaseEntries.entryId, heads.map(({ entryId }) => entryId)),
      ))).map(({ entryId }) => entryId));
    const yankedAgentSources = await readWikiYankedAgentSources(
      transaction,
      heads.filter(({ entryId }) => !inLatest.has(entryId)).map(({ entryId }) => entryId),
    );

    const admitted = heads.flatMap((head) => {
      const release = latest.get(head.packageRecordId) ?? null;
      const isPublic = wikiEntryPublic({
        head: { visibility: head.visibility, sourceAvailable: head.sourceYankedAt === null },
        packageWithdrawn: head.packageDeletedAt !== null,
        member: wikiEntryMember(release, inLatest.has(head.entryId), yankedAgentSources.get(head.entryId) ?? []),
      });
      return isPublic && release !== null ? [{ head, packageTitle: release.displayName }] : [];
    });
    if (admitted.length === 0) return { builtin, entries: [] };

    // An entry's editions: the last revision written from each available
    // release older than its head's, where that revision is listed. A
    // release the head trails is not one: its editor chose the older text.
    const availableVersions = new Map(available.map(({ releaseId, version }) => [releaseId, version]));
    const history = await transaction
      .select({
        entryId: wikiEntryRevisions.entryId,
        revisionId: wikiEntryRevisions.revisionId,
        sourceReleaseId: wikiEntryRevisions.sourceReleaseId,
        visibility: wikiEntryRevisions.visibility,
      })
      .from(wikiEntryRevisions)
      .where(inArray(wikiEntryRevisions.entryId, admitted.map(({ head }) => head.entryId)))
      .orderBy(desc(wikiEntryRevisions.createdAt), desc(wikiEntryRevisions.revisionId));
    const headVersions = new Map(admitted.map(({ head }) => [head.entryId, head.sourceVersion]));
    const editions = new Map<string, Array<(typeof history)[number] & { version: string }>>();
    const seen = new Set<string>();
    for (const revision of history) {
      const identity = `${revision.entryId}:${revision.sourceReleaseId}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const version = availableVersions.get(revision.sourceReleaseId);
      const headVersion = headVersions.get(revision.entryId);
      if (
        version === undefined
        || headVersion === undefined
        || revision.visibility !== 'listed'
        || !semver.lt(version, headVersion)
      ) continue;
      const list = editions.get(revision.entryId) ?? [];
      list.push({ ...revision, version });
      editions.set(revision.entryId, list);
    }
    for (const list of editions.values()) list.sort((left, right) => semver.rcompare(left.version, right.version));

    const documents = new Map((await transaction
      .select({ revisionId: wikiEntryRevisions.revisionId, document: wikiEntryRevisions.document })
      .from(wikiEntryRevisions)
      .where(inArray(wikiEntryRevisions.revisionId, [
        ...admitted.map(({ head }) => head.revisionId),
        ...[...editions.values()].flat().map(({ revisionId }) => revisionId),
      ])))
      .map(({ revisionId, document }) => [revisionId, document]));
    const selected = ({ revisionId, sourceReleaseId }: Pick<WikiSelectedRevision, 'revisionId' | 'sourceReleaseId'>): WikiSelectedRevision => ({
      revisionId,
      sourceReleaseId,
      document: documents.get(revisionId),
    });
    const entries = admitted.map(({ head, packageTitle }): WikiSelectedEntry => ({
      entryId: head.entryId,
      ...selected(head),
      packageId: head.packageId,
      packageTitle,
      editions: (editions.get(head.entryId) ?? []).map(selected),
    }));
    return { builtin, entries };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}
