import 'server-only';

import type * as Effect from 'effect/Effect';
import * as z from 'zod';

import { managedImageSchema } from '@daoyuan/content/images';
import {
  wikiDatasetKeys,
  wikiDatasetPresentationSchema,
  wikiEntryDocumentDataSchema,
  wikiResourceRevisionSchema,
  type WikiResourceRevision,
} from '@daoyuan/content/wiki-dataset';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

import type { WikiDatasetStore } from './store';
import { readStored } from './stored-resources';

const [characterDocument, loreDocument] = wikiEntryDocumentDataSchema.options;
const indexed = { id: true, kind: true, title: true, aliases: true, keywords: true, summary: true, sources: true } as const;

/**
 * What the catalog's Workshop indexes and search read of one entry document.
 * Fields are picked by name, so a new document field reaches stored
 * projections only through `indexEntry` and a new projection format.
 */
const projectedEntrySchema = z.discriminatedUnion('kind', [
  characterDocument.pick({ ...indexed, facets: true, extras: true }).extend({ image: managedImageSchema.optional() }),
  loreDocument.pick({ ...indexed, category: true }),
]);
export type WikiProjectedEntry = z.infer<typeof projectedEntrySchema>;

const projectedEditionSchema = z.discriminatedUnion('kind', [
  characterDocument.pick({ id: true, kind: true, sources: true }),
  loreDocument.pick({ id: true, kind: true, sources: true }),
]);

const [, workshopPresentation] = wikiDatasetPresentationSchema.options;

const datasetProjectionSchema = z.object({
  selection: wikiResourceRevisionSchema,
  manifest: wikiResourceRevisionSchema,
  /**
   * The package and title the catalog's Workshop indexes list the Dataset
   * under. Projection format 9 writes it; a projection without it cannot be
   * carried into a catalog by a run that reads only other packages.
   */
  presentation: workshopPresentation.omit({ cover: true }).optional(),
  entries: z.array(projectedEntrySchema),
  editions: z.array(projectedEditionSchema),
});
export type WikiWorkshopDatasetProjection = z.infer<typeof datasetProjectionSchema>;

/**
 * `wiki:resource:<revision>` that a catalog's Workshop Dataset names as
 * `projection`: the Dataset's selection hash and manifest revision, and what
 * the catalog's Workshop indexes and search read of it: its presentation and
 * its entries and kept editions, in manifest order. Only the publication Workflow decodes it; the
 * Wiki's Workshop search route may read the key when a URL names its token,
 * and answers 404 because the bytes are not a search manifest.
 */
export const wikiWorkshopDatasetProjectionCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: datasetProjectionSchema,
});

/**
 * A stored Dataset projection, or null when its key is absent, its bytes do not
 * hash to the revision, or they do not decode. Reused data goes into published
 * indexes, so the bytes are verified before they are trusted.
 */
export function readWorkshopDatasetProjection(
  store: WikiDatasetStore,
  revision: WikiResourceRevision,
): Effect.Effect<WikiWorkshopDatasetProjection | null, unknown> {
  return readStored(store, wikiDatasetKeys.resource(revision), wikiWorkshopDatasetProjectionCodec, revision);
}
