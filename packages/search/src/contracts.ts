import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
} from '@daoyuan/schema/versioned-envelope';
import type { SearchOutcome } from '@daoyuan/search/provider';
import type { SearchMatchTier } from '@daoyuan/search/ranking';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { z } from 'zod';

export const CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION = 2 as const;
export const CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION = 1 as const;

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
  persistenceFormatVersion: 2,
  oramaSchemaFingerprint:
    'orama-schema:v2:id,title,aliases[],keywords[],content,pinyin[],pinyinInitials:sort=disabled',
  tokenizerFingerprint:
    `orama-tokenizer:v1:mandarin@3.1.18:content-stopwords@3.1.18:important-preserved:pinyin-pro@3.28.2:dictionary=${CATALOG_SEARCH_PINYIN_DICTIONARY_SHA256}`,
  rankingFingerprint:
    'catalog-ranking:v3:exact,important,pinyin,content,initials:boost=3,2,1:threshold=0:unique-query-tokens:text-exact:pinyin-prefix:legacy-union:bm25',
} as const);

export const CATALOG_SEARCH_LIMITS = Object.freeze({
  manifestBytes: 256 * 1_024,
  legacyBytes: 2 * 1_024 * 1_024,
  oramaBytes: 8 * 1_024 * 1_024,
  documentsPerScope: 4_096,
});

const sha256Schema = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
const versionSchema = z.string().min(1);
const scopeSchema = z.string().min(1);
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
// persisted boundary as JSON here; the build proves the snapshot restores to
// its admitted documents, and readers bind its bytes to the manifest hash.
export const catalogSearchOramaSnapshotSchema = z.json();

function addDocumentClosureIssues(
  documents: readonly CatalogSearchDocument[],
  context: z.RefinementCtx,
): void {
  const keys = new Set<string>();
  documents.forEach((document, index) => {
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

export const searchDocumentsDataSchema = z.object({
  sourceVersion: versionSchema,
  scope: scopeSchema,
  documentSetHash: sha256Schema,
  documents: z.array(catalogSearchDocumentSchema)
    .max(CATALOG_SEARCH_LIMITS.documentsPerScope),
}).superRefine((value, context) => {
  addDocumentClosureIssues(value.documents, context);
});
export const searchDocumentsCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  dataSchema: searchDocumentsDataSchema,
});

const catalogSearchArtifactIdentitySchema = z.object({
  sha256: sha256Schema,
});
export const searchScopeDescriptorSchema = z.object({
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
const searchManifestDataWithoutRevisionSchema = z.object({
  sourceVersion: versionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  format: catalogSearchFormatSchema,
  scopes: z.record(scopeSchema, searchScopeDescriptorSchema),
});
export const searchManifestDataSchema = searchManifestDataWithoutRevisionSchema
  .extend({ searchRevision: sha256Schema });
// The revision must be content-addressed: `generatedAt` is git-derived
// metadata that changes on every source commit, so the hashed descriptor
// excludes it even though the served manifest keeps the field.
export const searchRevisionDescriptorDataSchema = z.object({
  sourceVersion: versionSchema,
  format: catalogSearchFormatSchema,
  scopes: z.record(scopeSchema, searchScopeDescriptorSchema),
});
export const searchManifestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  dataSchema: searchManifestDataSchema,
});

export const catalogSearchRevisionDescriptorSchema = createEnvelopeSchema(
  CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  searchRevisionDescriptorDataSchema,
);

export type CatalogSearchDocument = z.infer<typeof catalogSearchDocumentSchema>;
export type CatalogSearchDocuments = z.infer<
  typeof searchDocumentsCodec.currentSchema
>;
export type CatalogSearchArtifactIdentity = z.infer<
  typeof catalogSearchArtifactIdentitySchema
>;
export type CatalogSearchScopeDescriptor = z.infer<
  typeof searchScopeDescriptorSchema
>;
export type CatalogSearchFormat = z.infer<typeof catalogSearchFormatSchema>;
export type CatalogSearchManifestData = z.infer<
  typeof searchManifestDataSchema
>;
export type CatalogSearchManifest = Readonly<{ schemaVersion: number; data: CatalogSearchManifestData }>;
export type SearchRevisionDescriptor = z.infer<
  typeof catalogSearchRevisionDescriptorSchema
>;
export type CatalogSearchOutcome = SearchOutcome<
  string,
  'orama' | 'substring'
>;

/** The root leaf retains the scope's historical resource name. */
export function searchShardName(scope: string, prefix: string): string {
  return prefix ? `${scope}-${prefix}` : scope;
}

export function searchShardPrefixes(scope: string, names: readonly string[]): string[] {
  return names.filter((name) => name === scope || name.startsWith(`${scope}-`))
    .map((name) => name.slice(scope.length + 1)).sort();
}

/** Orders documents already decoded or projected by their owning boundary. */
export function canonicalizeCatalogSearchDocuments<Document extends Readonly<{ key: string }>>(
  documents: readonly Document[],
): Document[] {
  const keys = new Set<string>();
  for (const document of documents) {
    if (keys.has(document.key)) {
      throw new TypeError(`Duplicate Catalog search key: ${document.key}`);
    }
    keys.add(document.key);
  }
  return [...documents].sort((left, right) => (
    left.key < right.key ? -1 : left.key > right.key ? 1 : 0
  ));
}

export function validateSearchDocumentClosure(
  documents: readonly Readonly<{ key: string }>[],
  expectedKeys: ReadonlySet<string>,
): void {
  const keys = new Set(documents.map(({ key }) => key));
  if (
    keys.size !== documents.length
    || keys.size !== expectedKeys.size
    || documents.some((document) => !expectedKeys.has(document.key))
  ) {
    throw new TypeError('Catalog search document keys do not match the expected closure');
  }
}

export function createCatalogSearchRevisionDescriptor(
  manifest: CatalogSearchManifest,
): SearchRevisionDescriptor {
  return {
    schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
    data: {
      sourceVersion: manifest.data.sourceVersion,
      format: manifest.data.format,
      scopes: manifest.data.scopes,
    },
  };
}
