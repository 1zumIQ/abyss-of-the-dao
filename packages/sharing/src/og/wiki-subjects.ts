import 'server-only';

import * as z from 'zod';
import { managedImageAssetSchema } from '@daoyuan/content/images';
import type { VersionKey } from '@daoyuan/content/versioning';
import { wikiCharacterFacetsSchema, wikiEntryDocumentDataSchema } from '@daoyuan/content/wiki-dataset';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import type { WikiEntrySubject } from '@daoyuan/sharing/domain';

const [character, lore] = wikiEntryDocumentDataSchema.options;
const heading = { kind: true, id: true, title: true, summary: true } as const;
// Older Wiki Workers ignore the projection argument and return a complete v1
// document. Its additional fields and image metadata are stripped here too.
const images = z.array(z.object({ og: managedImageAssetSchema.shape.og }));
const wikiEntryCardSchema = z.discriminatedUnion('kind', [
  character.pick(heading).extend({
    images,
    facets: wikiCharacterFacetsSchema.pick({ affiliation: true, realm: true, realmTier: true, world: true }),
  }),
  lore.pick({ ...heading, category: true }).extend({ images }),
]);
export type WikiEntryCard = z.infer<typeof wikiEntryCardSchema>;
export const wikiEntryCardCodec = createSingleVersionEnvelopeCodec({ schemaVersion: 1, dataSchema: wikiEntryCardSchema });

/**
 * The Wiki answers each point read with one encoded envelope, or null for a
 * subject the Wiki does not show. A failed read rejects.
 */
export type WikiSubjectReads = Readonly<{
  /** A `datasetCharacterCodec` envelope. */
  readCharacter(version: VersionKey, name: string): Promise<unknown>;
  /** Without a projection, excerpts and older callers still receive the document. */
  readEntry(entryKind: WikiEntrySubject['entryKind'], entryId: string, projection?: 'card'): Promise<unknown>;
}>;
