import { z } from 'zod';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import {
  CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  searchDocumentsDataSchema,
  searchManifestDataSchema,
  searchScopeDescriptorSchema,
  validateSearchDocumentClosure,
} from '@daoyuan/search/contracts';
import type { SearchArtifactPolicy } from '@daoyuan/search/resource';
import { wikiEntryOfSearchKey } from '@daoyuan/content/search';
import {
  wikiDatasetIdSchema,
  type WikiEntryKind,
} from '@daoyuan/content/wiki-dataset/identity';

/**
 * Search artifacts of a Workshop Dataset. They use the builtin formats with
 * two differences: `sourceVersion` holds the Dataset ID, and a package has
 * characters and Lore only. Both scopes are always present, empty or not.
 */

/** The named Dataset resource that holds a Dataset's search manifest. */
export const WIKI_SEARCH_MANIFEST_RESOURCE = 'search-manifest';

export const WORKSHOP_SEARCH_SCOPES = ['characters', 'lore'] as const;
export type WorkshopSearchScope = typeof WORKSHOP_SEARCH_SCOPES[number];
const workshopSourceSchema = wikiDatasetIdSchema.refine(
  (datasetId) => datasetId.startsWith('workshop:'),
  { message: 'Expected a Workshop Dataset ID' },
);
const workshopScopeSchema = z.enum(WORKSHOP_SEARCH_SCOPES);

function workshopSearchKeyIssue(scope: WorkshopSearchScope, key: string): string | null {
  const entry = wikiEntryOfSearchKey(key);
  const kind: WikiEntryKind = scope === 'characters' ? 'character' : 'lore';
  return entry?.kind === kind && entry.id.startsWith('workshop:')
    ? null
    : `Workshop search key must name a Workshop ${kind} entry`;
}

export const workshopSearchDocumentsCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  dataSchema: searchDocumentsDataSchema
    .safeExtend({ sourceVersion: workshopSourceSchema, scope: workshopScopeSchema })
    .superRefine((value, context) => {
      value.documents.forEach((document, index) => {
        const message = workshopSearchKeyIssue(value.scope, document.key);
        if (message !== null) context.addIssue({ code: 'custom', path: ['documents', index, 'key'], message });
      });
    }),
});

export const workshopSearchManifestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  dataSchema: searchManifestDataSchema.extend({
    sourceVersion: workshopSourceSchema,
    scopes: z.strictObject({
      characters: searchScopeDescriptorSchema,
      lore: searchScopeDescriptorSchema,
    }),
  }),
});

export const workshopSearchArtifactPolicy: SearchArtifactPolicy = {
  manifest: workshopSearchManifestCodec,
  documents: workshopSearchDocumentsCodec,
  validateDocumentKeys(scope, documents, expectedKeys) {
    const parsed = workshopScopeSchema.parse(scope);
    for (const { key } of documents) {
      const message = workshopSearchKeyIssue(parsed, key);
      if (message !== null) throw new TypeError(message);
    }
    validateSearchDocumentClosure(documents, expectedKeys);
  },
};
