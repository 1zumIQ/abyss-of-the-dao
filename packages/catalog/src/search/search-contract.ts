import { REGISTERED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import type { SearchOutcome } from '@daoyuan/search/provider';
import type { SearchMatchTier } from '@daoyuan/search/ranking';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { z } from 'zod';

export const CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION = 2 as const;
export const CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION = 1 as const;
export const CATALOG_SEARCH_SCOPES = [
  'characters',
  'lore',
  'fortunes',
] as const;

export const CATALOG_SEARCH_MATCH_TIER = Object.freeze({
  titleExact: 0,
  important: 1,
  pinyin: 2,
  content: 3,
  pinyinInitials: 4,
} as const satisfies Record<string, SearchMatchTier>);

export const CATALOG_SEARCH_PINYIN_DICTIONARY_SHA256 =
  'sha256:2edf62e6868cdfa22fef9e5b235ac5a7c24d686391b4019948678797e844b28f' as const;

export const CATALOG_SEARCH_FORMAT = Object.freeze({
  documentSchemaVersion: CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  engineVersion: '3.1.18',
  persistenceFormatVersion: 1,
  oramaSchemaFingerprint:
    'orama-schema:v1:id,title,aliases[],keywords[],content,pinyin[],pinyinInitials',
  tokenizerFingerprint:
    `orama-tokenizer:v1:mandarin@3.1.18:content-stopwords@3.1.18:important-preserved:pinyin-pro@3.28.2:dictionary=${CATALOG_SEARCH_PINYIN_DICTIONARY_SHA256}`,
  rankingFingerprint:
    'catalog-ranking:v2:exact,important,pinyin,content,initials:boost=3,2,1:threshold=0:bm25',
} as const);

export const CATALOG_SEARCH_LIMITS = Object.freeze({
  manifestBytes: 256 * 1_024,
  legacyBytes: 2 * 1_024 * 1_024,
  oramaBytes: 8 * 1_024 * 1_024,
  documentsPerScope: 4_096,
});

const sha256Schema = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
const versionSchema = z.enum(REGISTERED_VERSION_KEYS);
const scopeSchema = z.enum(CATALOG_SEARCH_SCOPES);
const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, { message: 'Expected a canonical ISO timestamp' });
const normalizedTextSchema = z.string().refine(
  (value) => normalizeSearchQuery(value) === value,
  { message: 'Catalog search text must use canonical query normalization' },
);
const uniqueNormalizedTextArraySchema = z.array(normalizedTextSchema).superRefine(
  (values, context) => {
    if (new Set(values).size !== values.length) {
      context.addIssue({
        code: 'custom',
        message: 'Catalog search text arrays must be unique',
      });
    }
  },
);

export const catalogSearchDocumentSchema = z.object({
  key: z.string().min(1),
  title: normalizedTextSchema.min(1),
  aliases: uniqueNormalizedTextArraySchema,
  keywords: uniqueNormalizedTextArraySchema,
  content: normalizedTextSchema,
  pinyin: z.array(z.string().regex(/^[a-z]+$/u)).superRefine(
    (values, context) => {
      if (new Set(values).size !== values.length) {
        context.addIssue({
          code: 'custom',
          message: 'Catalog search pinyin values must be unique',
        });
      }
    },
  ),
  pinyinInitials: z.string().regex(/^[a-z]*$/u),
});

// Orama owns the native snapshot's internal shape. Catalog validates the
// persisted boundary as JSON here, then restore enumerates every document
// through catalogSearchDocumentSchema before the index becomes searchable.
export const catalogSearchOramaSnapshotSchema = z.json();

function addDocumentClosureIssues(
  scope: CatalogSearchScope,
  documents: readonly CatalogSearchDocument[],
  context: z.RefinementCtx,
): void {
  const prefix = expectedCatalogSearchKeyPrefix(scope);
  const keys = new Set<string>();
  documents.forEach((document, index) => {
    if (!document.key.startsWith(prefix)) {
      context.addIssue({
        code: 'custom',
        path: ['documents', index, 'key'],
        message: `Catalog search key must start with ${prefix}`,
      });
    }
    if (keys.has(document.key)) {
      context.addIssue({
        code: 'custom',
        path: ['documents', index, 'key'],
        message: 'Catalog search keys must be unique',
      });
    }
    keys.add(document.key);
  });
}

// v1 carried generatedAt, which churned the payload hash (and therefore the
// revision) on any source commit; the current contract is timestamp-free.
function withoutGeneratedAt<Data extends Record<string, unknown>>(
  data: Data,
): Omit<Data, 'generatedAt'> {
  const { generatedAt, ...rest } = data;
  void generatedAt;
  return rest;
}

const catalogSearchDocumentsDataSchema = z.object({
  sourceVersion: versionSchema,
  scope: scopeSchema,
  documentSetHash: sha256Schema,
  documents: z.array(catalogSearchDocumentSchema)
    .max(CATALOG_SEARCH_LIMITS.documentsPerScope),
}).superRefine((value, context) => {
  addDocumentClosureIssues(value.scope, value.documents, context);
});
const catalogSearchDocumentsEnvelopeSchema = createEnvelopeSchema(
  CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  catalogSearchDocumentsDataSchema,
);
const legacyCatalogSearchDocumentsDataSchema = catalogSearchDocumentsDataSchema
  .extend({ generatedAt: canonicalIsoTimestampSchema });
const legacyCatalogSearchDocumentsEnvelopeSchema = createEnvelopeSchema(
  1 as const,
  legacyCatalogSearchDocumentsDataSchema,
);

export const catalogSearchDocumentsCodec = createVersionedEnvelopeCodec({
  schemaVersion: CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  dataSchema: catalogSearchDocumentsDataSchema,
  persistedSchema: z.union([
    catalogSearchDocumentsEnvelopeSchema,
    legacyCatalogSearchDocumentsEnvelopeSchema,
  ]),
  migrate: (persisted) => withoutGeneratedAt(persisted.data),
});

const catalogSearchArtifactIdentitySchema = z.object({
  sha256: sha256Schema,
});
const catalogSearchScopeDescriptorSchema = z.object({
  documentCount: z.number().int().safe().nonnegative()
    .max(CATALOG_SEARCH_LIMITS.documentsPerScope),
  documentSetHash: sha256Schema,
  artifacts: z.object({
    orama: catalogSearchArtifactIdentitySchema,
    legacy: catalogSearchArtifactIdentitySchema,
  }),
});
const catalogSearchFormatSchema = z.object({
  documentSchemaVersion: z.number().int().safe().positive(),
  engineVersion: z.string().min(1),
  persistenceFormatVersion: z.number().int().safe().positive(),
  oramaSchemaFingerprint: z.string().min(1),
  tokenizerFingerprint: z.string().min(1),
  rankingFingerprint: z.string().min(1),
});
const catalogSearchManifestDataWithoutRevisionSchema = z.object({
  sourceVersion: versionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  format: catalogSearchFormatSchema,
  scopes: z.object({
    characters: catalogSearchScopeDescriptorSchema,
    lore: catalogSearchScopeDescriptorSchema,
    fortunes: catalogSearchScopeDescriptorSchema,
  }),
});
const catalogSearchManifestDataSchema = catalogSearchManifestDataWithoutRevisionSchema
  .extend({ searchRevision: sha256Schema });
// The revision must be content-addressed: `generatedAt` is git-derived
// metadata that changes on every source commit, so the hashed descriptor
// excludes it even though the served manifest keeps the field.
const catalogSearchRevisionDescriptorDataSchema = z.object({
  sourceVersion: versionSchema,
  format: catalogSearchFormatSchema,
  scopes: z.object({
    characters: catalogSearchScopeDescriptorSchema,
    lore: catalogSearchScopeDescriptorSchema,
    fortunes: catalogSearchScopeDescriptorSchema,
  }),
});
const catalogSearchManifestEnvelopeSchema = createEnvelopeSchema(
  CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  catalogSearchManifestDataSchema,
);

export const catalogSearchManifestCodec = createVersionedEnvelopeCodec({
  schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  dataSchema: catalogSearchManifestDataSchema,
  persistedSchema: catalogSearchManifestEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

export const catalogSearchRevisionDescriptorSchema = createEnvelopeSchema(
  CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  catalogSearchRevisionDescriptorDataSchema,
);

export type CatalogSearchScope = z.infer<typeof scopeSchema>;
export type CatalogSearchDocument = z.infer<typeof catalogSearchDocumentSchema>;
export type CatalogSearchDocuments = z.infer<
  typeof catalogSearchDocumentsEnvelopeSchema
>;
export type CatalogSearchArtifactIdentity = z.infer<
  typeof catalogSearchArtifactIdentitySchema
>;
export type CatalogSearchScopeDescriptor = z.infer<
  typeof catalogSearchScopeDescriptorSchema
>;
export type CatalogSearchFormat = z.infer<typeof catalogSearchFormatSchema>;
export type CatalogSearchManifestData = z.infer<
  typeof catalogSearchManifestDataSchema
>;
export type CatalogSearchManifest = z.infer<
  typeof catalogSearchManifestEnvelopeSchema
>;
export type SearchRevisionDescriptor = z.infer<
  typeof catalogSearchRevisionDescriptorSchema
>;
export type CatalogSearchOutcome = SearchOutcome<
  string,
  'orama' | 'substring'
>;

export function expectedCatalogSearchKeyPrefix(scope: CatalogSearchScope): string {
  switch (scope) {
    case 'characters':
      return 'character:';
    case 'lore':
      return 'lore:';
    case 'fortunes':
      return 'fortune:';
  }
}

export function canonicalizeCatalogSearchDocuments(
  documents: readonly CatalogSearchDocument[],
): CatalogSearchDocument[] {
  const decoded = documents.map((document) => catalogSearchDocumentSchema.parse(document));
  const keys = new Set<string>();
  for (const document of decoded) {
    if (keys.has(document.key)) {
      throw new TypeError(`Duplicate Catalog search key: ${document.key}`);
    }
    keys.add(document.key);
  }
  return decoded.sort((left, right) => (
    left.key < right.key ? -1 : left.key > right.key ? 1 : 0
  ));
}

export function validateCatalogSearchDocumentClosure(
  scope: CatalogSearchScope,
  documents: readonly CatalogSearchDocument[],
  expectedKeys: ReadonlySet<string>,
): void {
  const parsed = canonicalizeCatalogSearchDocuments(documents);
  const prefix = expectedCatalogSearchKeyPrefix(scope);
  if (parsed.some((document) => !document.key.startsWith(prefix))) {
    throw new TypeError(`Catalog search keys must start with ${prefix}`);
  }
  if (
    parsed.length !== expectedKeys.size
    || parsed.some((document) => !expectedKeys.has(document.key))
  ) {
    throw new TypeError('Catalog search document keys do not match the expected closure');
  }
}

export function createCatalogSearchRevisionDescriptor(
  manifest: CatalogSearchManifest,
): SearchRevisionDescriptor {
  const decoded = catalogSearchManifestCodec.decode(manifest);
  return catalogSearchRevisionDescriptorSchema.parse({
    schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
    data: {
      sourceVersion: decoded.data.sourceVersion,
      format: decoded.data.format,
      scopes: decoded.data.scopes,
    },
  });
}
