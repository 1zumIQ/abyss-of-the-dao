import 'server-only';

import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import semver from 'semver';

import {
  WORKSHOP_READ_SNAPSHOT,
  type WorkshopDatabase,
  type WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import {
  wikiBuiltinDatasets,
  wikiEntries,
  wikiEntryRevisions,
  workshopPackageEntryIdentities,
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseAssets,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
  workshopPackages,
} from '@daoyuan/database/workshop/schema';
import type { WikiPackageCover } from '@daoyuan/content/wiki-dataset';
import { releaseThumbnailAsset } from '@daoyuan/domain/dymod/release-root-policy';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { inTransaction, portStep } from '@daoyuan/effect-kit/ports';

import {
  wikiSelectionFingerprint,
  type WikiPublicationSelections,
  type WikiSelectedEntry,
  type WikiSelectedEntryMetadata,
} from '../publication/projection';
import {
  highestRelease,
  wikiDocumentedReleaseEntries,
  readWikiYankedAgentSources,
  wikiEntryContentEquals,
  wikiEntryMember,
  wikiEntryPublic,
  wikiReleaseEdition,
} from './release-source';

/** The image that represents each release, read whole only for the asset the shared policy picks. */
const readReleaseCovers = Effect.fn('wiki-authoring.read-release-covers')(function* (
  transaction: WorkshopDatabaseTransaction,
  releaseIds: readonly string[],
) {
  const assets = yield* portStep(() => transaction
    .select({
      releaseId: workshopPackageReleaseAssets.releaseId,
      assetId: workshopPackageReleaseAssets.assetId,
      objectId: workshopPackageReleaseAssets.objectId,
      path: workshopPackageReleaseAssets.virtualPath,
    })
    .from(workshopPackageReleaseAssets)
    .where(inArray(workshopPackageReleaseAssets.releaseId, [...releaseIds])));
  const releaseAssets = new Map<string, Record<string, (typeof assets)[number]>>();
  for (const asset of assets) {
    const listed = releaseAssets.get(asset.releaseId) ?? {};
    listed[asset.assetId] = asset;
    releaseAssets.set(asset.releaseId, listed);
  }
  const chosen = [...releaseAssets.values()].flatMap((listed) => releaseThumbnailAsset(listed)?.[1].objectId ?? []);
  if (chosen.length === 0) return new Map<string, WikiPackageCover>();
  const covers = yield* portStep(() => transaction
    .select({
      releaseId: workshopPackageReleaseAssetLineage.releaseId,
      url: workshopPackageReleaseAssetLineage.url,
      blurDataURL: workshopPackageReleaseAssetLineage.blurDataUrl,
    })
    .from(workshopPackageReleaseAssetLineage)
    .where(inArray(workshopPackageReleaseAssetLineage.objectId, chosen)));
  return new Map(covers.map(({ releaseId, ...cover }): [string, WikiPackageCover] => [releaseId, cover]));
});

/**
 * The public editorial heads and their earlier editions, without document
 * bodies: of these packages' entries, or of every entry. Every later read is
 * keyed by the heads it found, so a scoped read never touches another
 * package's releases, membership or history.
 */
const readSelectionMetadata = Effect.fn('wiki-authoring.read-selection-metadata')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageIds?: readonly string[],
) {
  const builtin = yield* portStep(() => transaction
    .select({
      datasetId: wikiBuiltinDatasets.datasetId,
      manifestRevision: wikiBuiltinDatasets.manifestRevision,
    })
    .from(wikiBuiltinDatasets));

  const heads = yield* portStep(() => transaction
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
    )
    .where(packageIds === undefined ? undefined : inArray(workshopPackages.packageId, [...packageIds])));
  if (heads.length === 0) return { builtin, entries: [] };

  const available = yield* portStep(() => transaction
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
    )));
  const latest = new Map<string, (typeof available)[number]>();
  for (const packageRecordId of new Set(available.map((release) => release.packageRecordId))) {
    const release = highestRelease(available.filter((candidate) => (
      candidate.packageRecordId === packageRecordId
    )));
    if (release !== null) latest.set(packageRecordId, release);
  }

  const inLatest = new Set((yield* portStep(() => transaction
    .select({ entryId: workshopPackageReleaseEntries.entryId })
    .from(workshopPackageReleaseEntries)
    .where(and(
      wikiDocumentedReleaseEntries(),
      inArray(
        workshopPackageReleaseEntries.releaseId,
        [...latest.values()].map(({ releaseId }) => releaseId),
      ),
      inArray(workshopPackageReleaseEntries.entryId, heads.map(({ entryId }) => entryId)),
    )))).map(({ entryId }) => entryId));
  const yankedAgentSources = yield* readWikiYankedAgentSources(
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
    return isPublic && release !== null ? [{ head, release }] : [];
  });
  if (admitted.length === 0) return { builtin, entries: [] };

  const availableVersions = new Map(available.map(({ releaseId, version }) => [releaseId, version]));
  const history = yield* portStep(() => transaction
    .select({
      entryId: wikiEntryRevisions.entryId,
      revisionId: wikiEntryRevisions.revisionId,
      sourceReleaseId: wikiEntryRevisions.sourceReleaseId,
      visibility: wikiEntryRevisions.visibility,
    })
    .from(wikiEntryRevisions)
    .where(inArray(wikiEntryRevisions.entryId, admitted.map(({ head }) => head.entryId)))
    .orderBy(desc(wikiEntryRevisions.createdAt), desc(wikiEntryRevisions.revisionId)));
  const headVersions = new Map(admitted.map(({ head }) => [head.entryId, head.sourceVersion]));
  const bySource = new Map<string, (typeof history)[number][]>();
  for (const revision of history) {
    const identity = `${revision.entryId}:${revision.sourceReleaseId}`;
    const group = bySource.get(identity);
    if (group === undefined) bySource.set(identity, [revision]);
    else group.push(revision);
  }
  const editions = new Map<string, Array<(typeof history)[number] & { version: string }>>();
  for (const revisions of bySource.values()) {
    const { entryId, sourceReleaseId } = revisions[0]!;
    // A yanked release is not among the available ones.
    const version = availableVersions.get(sourceReleaseId);
    const edition = version === undefined
      ? null
      : wikiReleaseEdition(revisions, { version, available: true }, headVersions.get(entryId));
    if (version === undefined || edition === null) continue;
    const list = editions.get(entryId) ?? [];
    list.push({ ...edition, version });
    editions.set(entryId, list);
  }
  for (const list of editions.values()) list.sort((left, right) => semver.rcompare(left.version, right.version));

  const covers = yield* readReleaseCovers(transaction, [...new Set(admitted.map(({ release }) => release.releaseId))]);
  const entries = admitted.map(({ head, release }) => ({
    entryId: head.entryId,
    revisionId: head.revisionId,
    sourceReleaseId: head.sourceReleaseId,
    packageId: head.packageId,
    packageTitle: release.displayName,
    ...(covers.has(release.releaseId) ? { packageCover: covers.get(release.releaseId)! } : {}),
    editions: (editions.get(head.entryId) ?? []).map(({ revisionId, sourceReleaseId }) => ({
      revisionId, sourceReleaseId,
    })),
  }));
  return { builtin, entries };
});

/**
 * Captures every public head and edition revision ID in one read-only
 * snapshot: of these packages' entries, or of every entry when none is named.
 */
export function readWikiPublicationSelections(
  database: WorkshopDatabase,
  packageIds?: readonly string[],
): Promise<WikiPublicationSelections<WikiSelectedEntryMetadata>> {
  return runPromise(inTransaction(
    database,
    (transaction) => readSelectionMetadata(transaction, packageIds),
    WORKSHOP_READ_SNAPSHOT,
  ));
}

/** The IDs of the packages these entries belong to, each once; nothing for an empty list. */
export function readWikiPackagesOfEntries(
  database: Pick<WorkshopDatabase, 'selectDistinct'>,
  entryIds: readonly string[],
): Promise<readonly string[]> {
  return runPromise(Effect.gen(function* () {
    if (entryIds.length === 0) return [];
    const rows = yield* portStep(() => database
      .selectDistinct({ packageId: workshopPackages.packageId })
      .from(workshopPackageEntryIdentities)
      .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, workshopPackageEntryIdentities.packageRecordId))
      .where(inArray(workshopPackageEntryIdentities.entryId, [...entryIds])));
    return rows.map(({ packageId }) => packageId);
  }));
}

/** Computes the publication fingerprint without fetching revision documents. */
export function readWikiPublicationFingerprint(database: WorkshopDatabase): Promise<string> {
  return runPromise(Effect.gen(function* () {
    return wikiSelectionFingerprint(yield* inTransaction(database, (transaction) => readSelectionMetadata(transaction), WORKSHOP_READ_SNAPSHOT));
  }));
}

/** Reads one batch by its immutable revision IDs, even if newer revisions are now selected. */
export function readWikiPublicationEntries(
  database: Pick<WorkshopDatabase, 'select'>,
  entries: readonly WikiSelectedEntryMetadata[],
): Promise<readonly WikiSelectedEntry[]> {
  return runPromise(Effect.gen(function* () {
    const revisionIds = entries.flatMap(({ revisionId, editions }) => [
      revisionId, ...editions.map(edition => edition.revisionId),
    ]);
    const rows = yield* portStep(() => database.select({ revisionId: wikiEntryRevisions.revisionId, document: wikiEntryRevisions.document })
      .from(wikiEntryRevisions).where(inArray(wikiEntryRevisions.revisionId, revisionIds)));
    const documents = new Map(rows.map(({ revisionId, document }) => [revisionId, document]));
    function documentOf(revisionId: string) {
      const document = documents.get(revisionId);
      // Maintenance can prune a revision that stopped being current after the snapshot.
      // A retry captures fresh selections before any catalog pointer moves.
      if (document === undefined) throw new Error(`Selected Wiki revision ${revisionId} is no longer stored`);
      return document;
    }
    return entries.map(entry => ({
      ...entry,
      document: documentOf(entry.revisionId),
      editions: entry.editions.map(edition => ({ ...edition, document: documentOf(edition.revisionId) })),
    }));
  }));
}

/**
 * For each published Workshop document, by the release and entry it was
 * written from, the versions of every release that holds the same content of
 * the entry, its own included and in no order. The Workshop release page
 * embeds the document for those releases. One read; nothing for an empty
 * list.
 */
export function readWikiContentEquivalentVersions(
  database: WorkshopDatabase,
  sources: readonly Readonly<{ entryId: string; releaseId: string }>[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  return runPromise(Effect.gen(function* () {
    const versions = new Map<string, string[]>();
    if (sources.length === 0) return versions;
    const sourceRelease = sql`(case ${workshopPackageReleaseEntries.entryId} ${sql.join(
      sources.map(({ entryId, releaseId }) => sql`when ${entryId}::uuid then ${releaseId}::uuid`),
      sql` `,
    )} end)`;
    const rows = yield* portStep(() => database
      .select({ entryId: workshopPackageReleaseEntries.entryId, version: workshopPackageReleases.version })
      .from(workshopPackageReleaseEntries)
      .innerJoin(workshopPackageReleases, eq(workshopPackageReleases.releaseId, workshopPackageReleaseEntries.releaseId))
      .where(and(
        wikiDocumentedReleaseEntries(),
        inArray(workshopPackageReleaseEntries.entryId, sources.map(({ entryId }) => entryId)),
        wikiEntryContentEquals(workshopPackageReleaseEntries.entryId, workshopPackageReleaseEntries.releaseId, sourceRelease),
      )));
    for (const { entryId, version } of rows) {
      const list = versions.get(entryId) ?? [];
      list.push(version);
      versions.set(entryId, list);
    }
    return versions;
  }));
}
