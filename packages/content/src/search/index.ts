import { z } from 'zod';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import {
  CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  searchDocumentsDataSchema,
  searchManifestDataSchema,
  searchScopeDescriptorSchema,
  validateSearchDocumentClosure,
  type CatalogSearchDocument,
} from '@daoyuan/search/contracts';
import type { SearchArtifactPolicy } from '@daoyuan/search/resource';

/** Project content admission; Search owns the underlying format and algorithms. */
export const CATALOG_SEARCH_SCOPES = ['characters', 'lore', 'fortunes'] as const;
export type CatalogSearchScope = typeof CATALOG_SEARCH_SCOPES[number];
const sourceVersionSchema = z.enum(REGISTERED_VERSION_KEYS);
const scopeSchema = z.enum(CATALOG_SEARCH_SCOPES);

export function expectedCatalogSearchKeyPrefix(scope: CatalogSearchScope): string {
  switch (scope) {
    case 'characters': return 'character:';
    case 'lore': return 'lore:';
    case 'fortunes': return 'fortune:';
  }
}

export const catalogSearchDocumentsCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  dataSchema: searchDocumentsDataSchema.safeExtend({ sourceVersion: sourceVersionSchema, scope: scopeSchema })
    .superRefine((value, context) => {
      const prefix = expectedCatalogSearchKeyPrefix(value.scope);
      value.documents.forEach((document, index) => {
        if (!document.key.startsWith(prefix)) context.addIssue({
          code: 'custom', path: ['documents', index, 'key'],
          message: `Catalog search key must start with ${prefix}`,
        });
      });
    }),
});

export const catalogSearchManifestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  dataSchema: searchManifestDataSchema.extend({
    sourceVersion: sourceVersionSchema,
    scopes: z.object({
      characters: searchScopeDescriptorSchema,
      lore: searchScopeDescriptorSchema,
      fortunes: searchScopeDescriptorSchema,
    }),
  }),
});

export type CatalogSearchManifest = ReturnType<typeof catalogSearchManifestCodec.decode>;
export type CatalogSearchManifestData = CatalogSearchManifest['data'];

export function validateCatalogSearchDocumentClosure(
  scope: CatalogSearchScope,
  documents: readonly Pick<CatalogSearchDocument, 'key'>[],
  expectedKeys: ReadonlySet<string>,
): void {
  const prefix = expectedCatalogSearchKeyPrefix(scope);
  if (documents.some((document) => !document.key.startsWith(prefix))) {
    throw new TypeError(`Catalog search keys must start with ${prefix}`);
  }
  validateSearchDocumentClosure(documents, expectedKeys);
}

/** Admission runs on every independently loaded manifest, document set and restored index. */
export const catalogSearchArtifactPolicy: SearchArtifactPolicy = {
  manifest: catalogSearchManifestCodec,
  documents: catalogSearchDocumentsCodec,
  validateDocumentKeys: (scope, documents, expectedKeys) => (
    validateCatalogSearchDocumentClosure(scopeSchema.parse(scope), documents, expectedKeys)
  ),
};
