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
import {
  CATALOG_SEARCH_SCOPE_ENTRY_KIND,
  WIKI_ENTRY_SEARCH_SCOPES,
  wikiEntryOfSearchKey,
  type WikiEntrySearchScope,
} from '@daoyuan/content/search';
import { WORKSHOP_WIKI_ID_PREFIX } from '@daoyuan/content/workshop-identity';

/**
 * Search artifacts of the catalog's Workshop content: one index of every
 * Workshop entry across all packages. They use the builtin formats with two
 * differences: `sourceVersion` is the constant `WORKSHOP_SEARCH_SOURCE`, and
 * Workshop packages have Wiki entries only, so the scopes are characters and
 * Lore. Both scopes are always present, empty or not.
 */

/** The `sourceVersion` of the Workshop search resources. */
export const WORKSHOP_SEARCH_SOURCE = 'workshop' as const;
export const WORKSHOP_SEARCH_SCOPES = WIKI_ENTRY_SEARCH_SCOPES;
export type WorkshopSearchScope = WikiEntrySearchScope;
const workshopSourceSchema = z.literal(WORKSHOP_SEARCH_SOURCE);
const workshopScopeSchema = z.enum(WORKSHOP_SEARCH_SCOPES);

function workshopSearchKeyIssue(scope: WorkshopSearchScope, key: string): string | null {
  const entry = wikiEntryOfSearchKey(key);
  const kind = CATALOG_SEARCH_SCOPE_ENTRY_KIND[scope];
  return entry?.kind === kind && entry.id.startsWith(WORKSHOP_WIKI_ID_PREFIX)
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
