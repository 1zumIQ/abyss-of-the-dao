import 'server-only';

import semver from 'semver';

/**
 * The rules that relate a Wiki entry to Workshop releases, stated once for
 * the editor reads, the revision operations and the publication source.
 */

/** The Wiki document kind of each release entry kind that has a Wiki document. */
const WIKI_KIND_OF_RELEASE_ENTRY = Object.freeze({
  character: 'character',
  worldbook: 'lore',
} as const);

export type WikiReleaseEntryKind = keyof typeof WIKI_KIND_OF_RELEASE_ENTRY;
export type WikiDocumentKind = (typeof WIKI_KIND_OF_RELEASE_ENTRY)[WikiReleaseEntryKind];

/** The release entry kinds a query selects to read Wiki-capable entries. */
export const WIKI_RELEASE_ENTRY_KINDS = Object.freeze(
  Object.keys(WIKI_KIND_OF_RELEASE_ENTRY) as WikiReleaseEntryKind[],
);

/** The document kind of a release entry kind; null for a kind without a Wiki document. */
export function wikiKindOfReleaseEntry(kind: string): WikiDocumentKind | null {
  return Object.hasOwn(WIKI_KIND_OF_RELEASE_ENTRY, kind)
    ? WIKI_KIND_OF_RELEASE_ENTRY[kind as WikiReleaseEntryKind]
    : null;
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
