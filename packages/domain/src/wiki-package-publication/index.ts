import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { WORKSHOP_UUID_PATTERN, workshopEntryId } from '@daoyuan/content/workshop-identity';
import { workshopEntryEmbedPath } from '@daoyuan/content/wiki-dataset/routes';
import { wikiEntryKindSchema, workshopWikiEntryId, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

/**
 * Whether the public Wiki lists a package's Dataset, which is when the Wiki
 * serves the package's pages, and the entries it publishes documents for,
 * each with the release version its document was written against and the
 * versions whose entry content is the same. The package page and the Terms
 * Widget read this separately from the Registry and its long-lived pages.
 *
 * `entries` is part of v1: this lineage had not reached Production when it
 * was added, so its earlier shape was folded into its first version.
 * `contentVersions` is an optional v1 addition: a reader treats an answer
 * without it, such as a shared copy written before it, as naming the source
 * version alone, and an earlier reader ignores it.
 */
const wikiPackagePublicationSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  published: z.boolean(),
  entries: z.array(z.object({
    /** The bare entry UUID, as the Wiki names the entry. */
    entryId: z.string().regex(WORKSHOP_UUID_PATTERN),
    kind: wikiEntryKindSchema,
    /** The package SemVer of the release the entry's document was written against. */
    version: z.string().min(1),
    /**
     * Every release version of the package that holds the same content of the
     * entry as `version`, `version` included, in no order.
     */
    contentVersions: z.array(z.string().min(1)).optional(),
  })),
}).refine(({ published, entries }) => published || entries.length === 0, {
  message: 'An unpublished package publishes no entries',
  path: ['entries'],
});
export type WikiPackagePublication = z.infer<typeof wikiPackagePublicationSchemaV1>;

export const wikiPackagePublicationCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: wikiPackagePublicationSchemaV1,
});

export const wikiPackagePublicationEnvelopeSchemaV1 = wikiPackagePublicationCodec.currentSchema;

/** Encodes a package ID the caller has already validated; it does not validate again. */
export function wikiPackagePublicationApiPath(packageId: string): string {
  return `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/wiki`;
}

/** A stale, unreadable or misdirected answer grants no Wiki entry point. */
export function decodeWikiPackagePublication(packageId: string, envelope: unknown): WikiPackagePublication | null {
  const decoded = wikiPackagePublicationCodec.safeDecode(envelope);
  return decoded.success && decoded.data.data.packageId === packageId ? decoded.data.data : null;
}

// Bound the wait for a public Wiki match before an entry host chooses Workshop.
export const WIKI_ENTRY_LOOKUP_TIMEOUT_MS = 1_500;

/** Only the requested entry needs a link. Older v1 answers prove the source version alone. */
export function wikiEntryEmbedForRelease(
  publication: WikiPackagePublication | null,
  version: string,
  entryId: string,
  kind: WikiEntryKind,
): string | null {
  const entry = publication?.entries.find(candidate => workshopEntryId(candidate.entryId) === entryId);
  if (!entry || entry.kind !== kind || !(entry.contentVersions ?? [entry.version]).includes(version)) return null;
  return workshopEntryEmbedPath(entry.kind, workshopWikiEntryId(entry.entryId));
}
