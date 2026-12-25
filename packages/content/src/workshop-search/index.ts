import * as z from 'zod';
import { createCurrentVersionedEnvelopeCodec, createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import {
  CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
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
import { WIKI_SEARCH_SCOPE_MAX_LENGTH } from '@daoyuan/content/wiki-dataset/identity';
import { WORKSHOP_WIKI_ID_PREFIX } from '@daoyuan/content/workshop-identity';

export const WORKSHOP_SEARCH_SOURCE = 'workshop' as const;
const workshopSourceSchema = z.literal(WORKSHOP_SEARCH_SOURCE);
const workshopScopeSchema = z.enum(WIKI_ENTRY_SEARCH_SCOPES);

/** The longest shard prefix: what a catalog scope name leaves after the longest scope and its dash. */
export const WORKSHOP_SEARCH_MAX_PREFIX = WIKI_SEARCH_SCOPE_MAX_LENGTH
  - Math.max(...WIKI_ENTRY_SEARCH_SCOPES.map((scope) => `${scope}-`.length));
const shardName = z.string().regex(new RegExp(`^(?:${WIKI_ENTRY_SEARCH_SCOPES.join('|')})(?:-[01]{1,${WORKSHOP_SEARCH_MAX_PREFIX}})?$`, 'u'));

export function isWorkshopSearchShard(scope: string): boolean {
  return shardName.safeParse(scope).success;
}

function documentScope(scope: string): WikiEntrySearchScope {
  return workshopScopeSchema.parse(scope.split('-')[0]);
}

function workshopSearchKeyIssue(scope: WikiEntrySearchScope, key: string): string | null {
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

const manifestData = searchManifestDataSchema.extend({ sourceVersion: workshopSourceSchema });
const singleIndexManifest = createEnvelopeSchema(1, manifestData.extend({
  scopes: z.strictObject({ characters: searchScopeDescriptorSchema, lore: searchScopeDescriptorSchema }),
}));
const partitionedManifest = manifestData.extend({
  scopes: z.record(shardName, searchScopeDescriptorSchema).superRefine((scopes, context) => {
    const names = Object.keys(scopes).sort();
    for (const [index, name] of names.entries()) {
      if (names[index + 1]?.startsWith(name)) {
        context.addIssue({ code: 'custom', message: 'Search shard prefixes must be disjoint' });
      }
    }
  }),
});

export const workshopSearchManifestCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: partitionedManifest,
  persistedSchema: z.discriminatedUnion('schemaVersion', [singleIndexManifest, createEnvelopeSchema(2, partitionedManifest)]),
  migrate: (previous) => previous.data,
  downlevel: [{ schemaVersion: 1, envelopeSchema: singleIndexManifest, lower: (data) => data }],
});

export const workshopSearchArtifactPolicy: SearchArtifactPolicy = {
  manifest: workshopSearchManifestCodec,
  encodeManifest: (data) => workshopSearchManifestCodec.encode({
    ...data, sourceVersion: workshopSourceSchema.parse(data.sourceVersion),
  }),
  documentScope,
  documents: workshopSearchDocumentsCodec,
  validateDocumentKeys(scope, documents, expectedKeys) {
    const parsed = documentScope(scope);
    for (const { key } of documents) {
      const message = workshopSearchKeyIssue(parsed, key);
      if (message !== null) throw new TypeError(message);
    }
    validateSearchDocumentClosure(documents, expectedKeys);
  },
};
