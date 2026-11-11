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
import {
  builtinWikiEntryNumber,
  wikiEntryIdSchema,
  wikiEntryKindSchema,
  type WikiDatasetId,
  type WikiEntryId,
  type WikiEntryKind,
  type WikiEntryReference,
} from '@daoyuan/content/wiki-dataset/identity';
import { BUILTIN_WIKI_ENTRY_ID_PREFIX } from '@daoyuan/content/workshop-identity';

/** Project content admission; Search owns the underlying format and algorithms. */
export const CATALOG_SEARCH_SCOPES = ['characters', 'lore', 'fortunes'] as const;
export type CatalogSearchScope = typeof CATALOG_SEARCH_SCOPES[number];
const sourceVersionSchema = z.enum(REGISTERED_VERSION_KEYS);
const scopeSchema = z.enum(CATALOG_SEARCH_SCOPES);

/** The Wiki entry kind each scope holds; Fortunes are not Wiki entries. */
export const CATALOG_SEARCH_SCOPE_ENTRY_KIND = Object.freeze({
  characters: 'character',
  lore: 'lore',
  fortunes: null,
} as const satisfies Record<CatalogSearchScope, WikiEntryKind | null>);

/** The scopes whose documents are Wiki entries: everything a Workshop Dataset can hold. */
export type WikiEntrySearchScope = {
  [Scope in CatalogSearchScope]: typeof CATALOG_SEARCH_SCOPE_ENTRY_KIND[Scope] extends null ? never : Scope
}[CatalogSearchScope];
export const WIKI_ENTRY_SEARCH_SCOPES = CATALOG_SEARCH_SCOPES.filter(
  (scope): scope is WikiEntrySearchScope => CATALOG_SEARCH_SCOPE_ENTRY_KIND[scope] !== null,
) as unknown as readonly [WikiEntrySearchScope, ...WikiEntrySearchScope[]];

const ENTRY_SEARCH_KEY_PREFIX = { character: 'character:', lore: 'lore:' } as const satisfies Record<WikiEntryKind, string>;
const FORTUNE_SEARCH_KEY_PREFIX = 'fortune:';

export function expectedCatalogSearchKeyPrefix(scope: CatalogSearchScope): string {
  const kind = CATALOG_SEARCH_SCOPE_ENTRY_KIND[scope];
  return kind === null ? FORTUNE_SEARCH_KEY_PREFIX : ENTRY_SEARCH_KEY_PREFIX[kind];
}

/**
 * The search document key of a Wiki entry inside its own Dataset's artifacts.
 * A builtin entry keeps the key its published artifacts already use,
 * `<kind>:<record number>`; a Workshop entry's key carries its whole entry ID.
 * A key is local to one Dataset: a hit is identified by the Dataset its
 * artifact belongs to together with the entry this key names.
 */
export function wikiEntrySearchKey(kind: WikiEntryKind, id: WikiEntryId): string {
  return `${ENTRY_SEARCH_KEY_PREFIX[kind]}${builtinWikiEntryNumber(id) ?? id}`;
}

/** The entry a character or Lore search key names; null for any other key. */
export function wikiEntryOfSearchKey(key: string): Readonly<{ kind: WikiEntryKind; id: WikiEntryId }> | null {
  for (const kind of wikiEntryKindSchema.options) {
    const prefix = ENTRY_SEARCH_KEY_PREFIX[kind];
    if (!key.startsWith(prefix)) continue;
    const local = key.slice(prefix.length);
    const id = wikiEntryIdSchema.safeParse(/^[0-9]+$/u.test(local) ? `${BUILTIN_WIKI_ENTRY_ID_PREFIX}${local}` : local);
    return id.success && wikiEntrySearchKey(kind, id.data) === key ? { kind, id: id.data } : null;
  }
  return null;
}

/** The content reference of a search hit from one Dataset's artifacts. */
export function wikiSearchHitReference(
  datasetId: WikiDatasetId,
  key: string,
): (WikiEntryReference & Readonly<{ kind: WikiEntryKind }>) | null {
  const entry = wikiEntryOfSearchKey(key);
  return entry === null ? null : { datasetId, ...entry };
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
  validateDocumentKeys: validateCatalogSearchDocumentClosure,
};
