import 'server-only';

import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import semver from 'semver';

import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import { wikiEntryRevisions, workshopPackageReleases } from '@daoyuan/database/workshop/schema';

/**
 * The rules that relate a Wiki entry to Workshop releases, stated once for
 * the editor reads, the revision operations, generation planning and the
 * publication source.
 * See docs/architecture/wiki-datasets-and-workshop-publishing.md, "Visibility
 * and retained sources".
 */

/** The Wiki document kind of each release entry kind that has a Wiki document. */
const WIKI_KIND_OF_RELEASE_ENTRY = Object.freeze({
  character: 'character',
  worldbook: 'lore',
} as const satisfies Record<string, WikiEntryKind>);

export type WikiReleaseEntryKind = keyof typeof WIKI_KIND_OF_RELEASE_ENTRY;

/** The release entry kinds a query selects to read Wiki-capable entries. */
export const WIKI_RELEASE_ENTRY_KINDS = Object.freeze(
  Object.keys(WIKI_KIND_OF_RELEASE_ENTRY) as WikiReleaseEntryKind[],
);

/** The document kind of a release entry kind; null for a kind without a Wiki document. */
export function wikiKindOfReleaseEntry(kind: string): WikiEntryKind | null {
  return Object.hasOwn(WIKI_KIND_OF_RELEASE_ENTRY, kind)
    ? WIKI_KIND_OF_RELEASE_ENTRY[kind as WikiReleaseEntryKind]
    : null;
}

/** Why the automatic rule leaves a head in place. */
export type WikiAutomaticSelectionRefusal =
  /** A human correction is never replaced automatically. */
  | 'human'
  /** An editor unpublished the entry; the hidden selection stays across releases. */
  | 'hidden'
  /** The head was written from an available release at least as new as the result's. */
  | 'newer_source';

/**
 * The automatic selection rule, stated once for the run that plans generation
 * and the transaction that selects its result: a generated document may become
 * the head when there is none, or when the head is listed, Agent-authored and
 * written from a release that is older than the result's or no longer
 * available. It needs no base revision, so results of two releases converge on
 * the newer one in either completion order.
 */
export function automaticWikiSelectionRefusal(
  head: Readonly<{
    visibility: 'listed' | 'hidden';
    contentAuthor: 'agent' | 'human';
    sourceVersion: string;
    sourceAvailable: boolean;
  }> | null,
  resultVersion: string,
): WikiAutomaticSelectionRefusal | null {
  if (head === null) return null;
  if (head.contentAuthor !== 'agent') return 'human';
  if (head.visibility !== 'listed') return 'hidden';
  return head.sourceAvailable && !semver.lt(head.sourceVersion, resultVersion) ? 'newer_source' : null;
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
  head: Readonly<{ visibility: 'listed' | 'hidden'; sourceAvailable: boolean }> | null;
  packageWithdrawn: boolean;
  member: boolean;
}>): boolean {
  return facts.head !== null
    && facts.head.visibility === 'listed'
    && facts.head.sourceAvailable
    && !facts.packageWithdrawn
    && facts.member;
}

type SourceReader = Pick<WorkshopDatabase, 'selectDistinct'>;

/**
 * The yanked releases that listed Agent revisions of these entries were
 * written from, by entry: the one read the yank fallback needs. Callers ask
 * only for entries their highest available release omits.
 */
export async function readWikiYankedAgentSources(
  database: SourceReader,
  entryIds: readonly string[],
): Promise<ReadonlyMap<string, readonly WikiYankedAgentSource[]>> {
  const sources = new Map<string, WikiYankedAgentSource[]>();
  if (entryIds.length === 0) return sources;
  const rows = await database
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
    ));
  for (const { entryId, version, yankedAt } of rows) {
    if (yankedAt === null) continue;
    const list = sources.get(entryId) ?? [];
    list.push({ version, yankedAt });
    sources.set(entryId, list);
  }
  return sources;
}
