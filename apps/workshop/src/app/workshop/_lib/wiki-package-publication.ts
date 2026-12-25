import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { WORKSHOP_UUID_PATTERN } from '@daoyuan/content/workshop-identity';
import { wikiEntryKindSchema } from '@daoyuan/content/wiki-dataset/identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

/**
 * Whether the public Wiki lists a package's Dataset, which is when the Wiki
 * serves the package's pages, and the entries it publishes documents for,
 * each with the release version its document was written against and the
 * versions whose entry content is the same. The package page reads it after
 * load, so the stored page never carries it. The Registry knows nothing of
 * the Wiki, so the contract stays with the Workshop composition that links
 * the two.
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
