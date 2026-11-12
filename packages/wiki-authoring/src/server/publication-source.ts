import 'server-only';

import { and, eq, inArray, isNull } from 'drizzle-orm';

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
} from '../publication/projection';
import {
  highestRelease,
  readWikiYankedAgentSources,
  wikiEntryMember,
  wikiEntryPublic,
} from './release-source';

/**
 * Reads what a publication projects from one consistent snapshot: builtin
 * Dataset references and the Workshop editorial heads that are public now.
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

    const documents = new Map((await transaction
      .select({ revisionId: wikiEntryRevisions.revisionId, document: wikiEntryRevisions.document })
      .from(wikiEntryRevisions)
      .where(inArray(wikiEntryRevisions.revisionId, admitted.map(({ head }) => head.revisionId))))
      .map(({ revisionId, document }) => [revisionId, document]));
    const entries = admitted.map(({ head, packageTitle }): WikiSelectedEntry => ({
      entryId: head.entryId,
      revisionId: head.revisionId,
      sourceReleaseId: head.sourceReleaseId,
      document: documents.get(head.revisionId),
      packageId: head.packageId,
      packageTitle,
    }));
    return { builtin, entries };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}
