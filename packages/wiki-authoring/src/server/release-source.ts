import 'server-only';

import { and, eq, inArray, isNotNull, isNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import semver from 'semver';

import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import {
  wikiEntries,
  wikiEntryRevisions,
  workshopPackageEntryIdentities,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
} from '@daoyuan/database/workshop/schema';
import { WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS } from '@daoyuan/domain/entry-content/facts';
import * as Effect from 'effect/Effect';
import { inTransaction, portStep } from '@daoyuan/effect-kit/ports';

/**
 * The rules that relate a Wiki entry to Workshop releases, stated once for
 * the editor reads, the revision operations, generation planning, the
 * publication source and history pruning.
 * See docs/architecture/wiki-datasets-and-workshop-publishing.md, "Visibility
 * and retained sources".
 */

/** Why the automatic rule leaves a head in place. */
export type WikiAutomaticSelectionRefusal =
  /** A human correction is never replaced automatically. */
  | 'human'
  /** An editor unpublished the entry; the hidden selection stays across releases. */
  | 'hidden'
  /** The head was written from an available release at least as new as the result's. */
  | 'newer_source'
  /**
   * The head was written from an older available release that holds the same
   * content of the entry as the result's: a new document would describe the
   * same entry again.
   */
  | 'unchanged_source';

/**
 * Why a generated result is discarded: the automatic rule kept the head, or
 * `changed_source`, the entry's current generation source is a newer release
 * whose content differs from the result's, so the result already describes
 * an earlier content.
 */
export type WikiGeneratedResultSupersession = WikiAutomaticSelectionRefusal | 'changed_source';

/** What the automatic rule reads of an entry's head. */
export type WikiAutomaticSelectionHead = Readonly<{
  visibility: typeof wikiEntryRevisions.$inferSelect.visibility;
  contentAuthor: typeof wikiEntryRevisions.$inferSelect.contentAuthor;
  sourceVersion: string;
  sourceAvailable: boolean;
  /**
   * Whether the head's source release holds the entry with the same content
   * hash as the result's release, by `wikiEntryContentEquals`.
   */
  sourceContentEqual: boolean;
}>;

/**
 * The automatic selection rule, stated once for the run that plans generation
 * and the transaction that selects its result: a generated document may become
 * the head when there is none, or when the head is listed, Agent-authored and
 * written from a release that is no longer available, or that is older than
 * the result's and holds a different content of the entry. Human and hidden
 * heads are refused first, so the content check never overrides an editor.
 * `newer_source` comes before `unchanged_source`, so a head of the result's
 * own release keeps the reason a rewrite and a review look for; both leave
 * the head, so the order only names the reason. It needs no base revision,
 * so results of two releases converge on the newer one in either completion
 * order. A yanked head source is never "unchanged", so yank recovery still
 * writes a new document.
 */
export function automaticWikiSelectionRefusal(
  head: WikiAutomaticSelectionHead | null,
  resultVersion: string,
): WikiAutomaticSelectionRefusal | null {
  if (head === null) return null;
  if (head.contentAuthor !== 'agent') return 'human';
  if (head.visibility !== 'listed') return 'hidden';
  if (!head.sourceAvailable) return null;
  if (!semver.lt(head.sourceVersion, resultVersion)) return 'newer_source';
  return head.sourceContentEqual ? 'unchanged_source' : null;
}

/**
 * Whether two releases hold an entry with the same content: the one owner of
 * Wiki content equivalence, for generation planning, result selection, the
 * Outdated queue and the Workshop embed. `content_hash` is the SHA-256 of the
 * canonical published entry file, which package metadata and the README do
 * not enter. Two primary-key lookups on `(release_id, entry_id)`; false when
 * either release does not hold the entry. The lookups use their own aliases,
 * so a column argument must render qualified (a column of a query with
 * joins) or be a parameter: a bare `entry_id` would bind to the lookup.
 */
export function wikiEntryContentEquals(
  entryId: SQLWrapper,
  releaseId: SQLWrapper,
  otherReleaseId: SQLWrapper,
): SQL<boolean> {
  const lookup = (name: string, release: SQLWrapper) => {
    const column = (column: Readonly<{ name: string }>) => sql`${sql.identifier(name)}.${sql.identifier(column.name)}`;
    return sql`(select ${column(workshopPackageReleaseEntries.contentHash)}
      from ${workshopPackageReleaseEntries} as ${sql.identifier(name)}
      where ${column(workshopPackageReleaseEntries.releaseId)} = ${release}
        and ${column(workshopPackageReleaseEntries.entryId)} = ${entryId})`;
  };
  return sql<boolean>`coalesce(${lookup('wiki_equal_left', releaseId)} = ${lookup('wiki_equal_right', otherReleaseId)}, false)`;
}

/**
 * Release entries that have a Wiki document: additions of a documented kind.
 * A replacement patches another owner's entry and has no document of its own.
 */
export function wikiDocumentedReleaseEntries(): SQL {
  return and(
    eq(workshopPackageReleaseEntries.operation, 'add'),
    inArray(workshopPackageReleaseEntries.kind, WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS),
  )!;
}

/** The highest release by SemVer. Callers pass available (not yanked) releases. */
export function highestRelease<Release extends Readonly<{ version: string }>>(
  releases: Iterable<Release>,
): Release | null {
  let highest: Release | null = null;
  for (const release of releases) {
    if (highest === null || semver.gt(release.version, highest.version)) highest = release;
  }
  return highest;
}

/** A yanked release that a listed, Agent-authored revision of an entry was written from. */
export type WikiYankedAgentSource = Readonly<{ version: string; yankedAt: Date }>;

/** What the membership rule reads of a package's highest available release. */
type WikiLatestRelease = Readonly<{ version: string; publishedAt: Date }>;

/**
 * The release an entry's documents are generated from now: the package's
 * highest available release when it holds the entry, else, under the yank
 * fallback, the highest available release that does; null when the entry
 * is not a member. Planning and the selection recheck both decide through
 * this function. `holding` are the available releases that hold the entry.
 */
export function wikiEntryGenerationSource<Release extends Readonly<{ releaseId: string; version: string }>>(
  latest: (Release & WikiLatestRelease) | null,
  holding: readonly Release[],
  yankedAgentSources: Iterable<WikiYankedAgentSource>,
): Release | null {
  if (latest === null) return null;
  if (holding.some(({ releaseId }) => releaseId === latest.releaseId)) return latest;
  return wikiEntryMember(latest, false, yankedAgentSources) ? highestRelease(holding) : null;
}

/**
 * Whether an entry belongs to its package's Wiki Dataset: the highest
 * available release holds it, or the yank fallback applies. The fallback
 * reaches past a release that omits the entry when a listed Agent revision
 * was written from a release that is still yanked, is newer than the highest
 * available one and was yanked after that one was published. The omission
 * then predates the yanked release and says nothing about it; a release that
 * supersedes the yanked one, or was published after the yank, removes the
 * entry by omitting it.
 */
export function wikiEntryMember(
  latest: WikiLatestRelease | null,
  inLatest: boolean,
  yankedAgentSources: Iterable<WikiYankedAgentSource>,
): boolean {
  if (latest === null) return false;
  if (inLatest) return true;
  for (const source of yankedAgentSources) {
    if (semver.gt(source.version, latest.version) && latest.publishedAt <= source.yankedAt) return true;
  }
  return false;
}

/**
 * Whether a publication includes an entry: its head is listed, its package
 * is not withdrawn, the head's source release is available and the entry is
 * a member. The publication source, the editor's status and generation
 * planning all decide through this function.
 */
export function wikiEntryPublic(facts: Readonly<{
  head: Readonly<{ visibility: typeof wikiEntryRevisions.$inferSelect.visibility; sourceAvailable: boolean }> | null;
  packageWithdrawn: boolean;
  member: boolean;
}>): boolean {
  return facts.head !== null
    && facts.head.visibility === 'listed'
    && facts.head.sourceAvailable
    && !facts.packageWithdrawn
    && facts.member;
}

/**
 * The edition a release gives its entry's history: the newest revision
 * written from an available release older than the head's, when that revision
 * is listed; null when the release gives none. A hidden newest revision hides
 * the whole edition. A release the head trails is not one: its editor chose
 * the older text. `newestFirst` are the entry's revisions from that release.
 */
export function wikiReleaseEdition<Revision extends Readonly<{
  visibility: typeof wikiEntryRevisions.$inferSelect.visibility;
}>>(
  newestFirst: readonly Revision[],
  release: Readonly<{ version: string; available: boolean }>,
  headVersion: string | undefined,
): Revision | null {
  const [newest] = newestFirst;
  return newest !== undefined && newest.visibility === 'listed'
    && release.available && headVersion !== undefined && semver.lt(release.version, headVersion)
    ? newest
    : null;
}

type SourceReader = Pick<WorkshopDatabase, 'selectDistinct'>;

/**
 * The yanked releases that listed Agent revisions of these entries were
 * written from, by entry: the one read the yank fallback needs. Callers ask
 * only for entries their highest available release omits.
 */
export const readWikiYankedAgentSources = Effect.fn('wiki-authoring.read-wiki-yanked-agent-sources')(function* (
  database: SourceReader,
  entryIds: readonly string[],
): Effect.fn.Return<ReadonlyMap<string, readonly WikiYankedAgentSource[]>, unknown> {
  const sources = new Map<string, WikiYankedAgentSource[]>();
  if (entryIds.length === 0) return sources;
  const rows = yield* portStep(() => database
    .selectDistinct({
      entryId: wikiEntryRevisions.entryId,
      version: workshopPackageReleases.version,
      yankedAt: workshopPackageReleases.yankedAt,
    })
    .from(wikiEntryRevisions)
    .innerJoin(workshopPackageReleases, eq(workshopPackageReleases.releaseId, wikiEntryRevisions.sourceReleaseId))
    .where(and(
      inArray(wikiEntryRevisions.entryId, [...entryIds]),
      eq(wikiEntryRevisions.contentAuthor, 'agent'),
      eq(wikiEntryRevisions.visibility, 'listed'),
      isNotNull(workshopPackageReleases.yankedAt),
    )));
  for (const { entryId, version, yankedAt } of rows) {
    if (yankedAt === null) continue;
    const list = sources.get(entryId) ?? [];
    list.push({ version, yankedAt });
    sources.set(entryId, list);
  }
  return sources;
});

/**
 * The release an entry's documents are generated from now, by
 * `wikiEntryGenerationSource`, read from the committed release list. The
 * selection transaction calls it after locking the entry's head, so a release
 * committed before that lock is in the list.
 */
export const readWikiEntryGenerationSource = Effect.fn('wiki-authoring.read-wiki-entry-generation-source')(function* (
  database: Pick<WorkshopDatabase, 'select' | 'selectDistinct'>,
  entryId: string,
): Effect.fn.Return<Readonly<{ releaseId: string; version: string }> | null, unknown> {
  const releases = yield* portStep(() => database
    .select({
      releaseId: workshopPackageReleases.releaseId,
      version: workshopPackageReleases.version,
      publishedAt: workshopPackageReleases.publishedAt,
      holds: sql<boolean>`${workshopPackageReleaseEntries.entryId} is not null`,
    })
    .from(workshopPackageEntryIdentities)
    .innerJoin(
      workshopPackageReleases,
      eq(workshopPackageReleases.packageRecordId, workshopPackageEntryIdentities.packageRecordId),
    )
    .leftJoin(workshopPackageReleaseEntries, and(
      wikiDocumentedReleaseEntries(),
      eq(workshopPackageReleaseEntries.releaseId, workshopPackageReleases.releaseId),
      eq(workshopPackageReleaseEntries.entryId, entryId),
    ))
    .where(and(eq(workshopPackageEntryIdentities.entryId, entryId), isNull(workshopPackageReleases.yankedAt))));
  const latest = highestRelease(releases);
  const holding = releases.filter(({ holds }) => holds);
  const inLatest = latest !== null && holding.includes(latest);
  const yanked = inLatest ? [] : (yield* readWikiYankedAgentSources(database, [entryId])).get(entryId) ?? [];
  const source = wikiEntryGenerationSource(latest, holding, yanked);
  return source === null ? null : { releaseId: source.releaseId, version: source.version };
});

/**
 * The heads of these entries now, read under `FOR SHARE` at READ COMMITTED.
 * The lock waits for a selection that holds a head `FOR UPDATE` to commit, so
 * the answer includes every selection that locked the head before this read;
 * a selection that locks it after this read sees every release committed
 * before it. Generation planning uses this to confirm the heads it decided
 * to keep.
 */
export const readLockedWikiHeads = Effect.fn('wiki-authoring.read-locked-wiki-heads')(function* (
  database: WorkshopDatabase,
  entryIds: readonly string[],
): Effect.fn.Return<ReadonlyMap<string, string | null>, unknown> {
  if (entryIds.length === 0) return new Map();
  return yield* inTransaction(database, (transaction) => Effect.gen(function* () {
    const rows = yield* portStep(() => transaction
      .select({ entryId: wikiEntries.entryId, headRevisionId: wikiEntries.headRevisionId })
      .from(wikiEntries)
      .where(inArray(wikiEntries.entryId, [...entryIds]))
      .for('share'));
    return new Map(rows.map(({ entryId, headRevisionId }) => [entryId, headRevisionId]));
  }), { isolationLevel: 'read committed' });
});
