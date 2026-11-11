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
import { highestRelease } from './release-source';

/**
 * Reads what a publication projects from one consistent snapshot: builtin
 * Dataset references and the Workshop editorial heads that are public now.
 *
 * An entry is public when its head is `listed`, its package is not withdrawn,
 * the head's source release is available, and the package's highest available
 * release by SemVer still contains the entry. Eligibility is derived here on
 * every read; no column stores it.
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
        document: wikiEntryRevisions.document,
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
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
      )
      .where(and(
        eq(wikiEntryRevisions.visibility, 'listed'),
        isNull(workshopPackages.deletedAt),
        isNull(workshopPackageReleases.yankedAt),
      ));
    if (heads.length === 0) return { builtin, entries: [] };

    const available = await transaction
      .select({
        releaseId: workshopPackageReleases.releaseId,
        packageRecordId: workshopPackageReleases.packageRecordId,
        version: workshopPackageReleases.version,
        displayName: workshopPackageReleases.displayName,
      })
      .from(workshopPackageReleases)
      .where(and(
        isNull(workshopPackageReleases.yankedAt),
        inArray(
          workshopPackageReleases.packageRecordId,
          [...new Set(heads.map(({ packageRecordId }) => packageRecordId))],
        ),
      ));
    const highest = new Map<string, (typeof available)[number]>();
    for (const packageRecordId of new Set(available.map((release) => release.packageRecordId))) {
      const release = highestRelease(available.filter((candidate) => (
        candidate.packageRecordId === packageRecordId
      )));
      if (release !== null) highest.set(packageRecordId, release);
    }

    const contained = await transaction
      .select({
        releaseId: workshopPackageReleaseEntries.releaseId,
        entryId: workshopPackageReleaseEntries.entryId,
      })
      .from(workshopPackageReleaseEntries)
      .where(and(
        inArray(
          workshopPackageReleaseEntries.releaseId,
          [...highest.values()].map(({ releaseId }) => releaseId),
        ),
        inArray(workshopPackageReleaseEntries.entryId, heads.map(({ entryId }) => entryId)),
      ));
    const containedEntries = new Set(contained.map(({ entryId }) => entryId));

    const entries = heads.flatMap((head): WikiSelectedEntry[] => {
      const release = highest.get(head.packageRecordId);
      if (release === undefined || !containedEntries.has(head.entryId)) return [];
      return [{
        entryId: head.entryId,
        revisionId: head.revisionId,
        sourceReleaseId: head.sourceReleaseId,
        document: head.document,
        packageId: head.packageId,
        packageTitle: release.displayName,
      }];
    });
    return { builtin, entries };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}
