import { createHash } from 'node:crypto';
import fs from 'node:fs';
import {
  CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  CATALOG_SEARCH_FORMAT,
  CATALOG_SEARCH_LIMITS,
  CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  CATALOG_SEARCH_PINYIN_DICTIONARY_SHA256,
  canonicalizeCatalogSearchDocuments,
  catalogSearchDocumentSchema,
  catalogSearchDocumentsCodec,
  catalogSearchManifestCodec,
  catalogSearchRevisionDescriptorSchema,
  validateCatalogSearchDocumentClosure,
  type CatalogSearchDocument,
  type CatalogSearchManifest,
  type CatalogSearchManifestData,
  type CatalogSearchScope,
  type CatalogSearchScopeDescriptor,
} from '@daoyuan/catalog/search';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import type { FortuneRecord } from '@daoyuan/catalog/fortune/domain';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  buildOramaSnapshot,
  restoreOramaSnapshot,
} from '@daoyuan/search/orama';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import {
  clearCustomDict,
  customPinyin,
  pinyin,
} from 'pinyin-pro';
import { z } from 'zod';

const pinyinDictionarySchema = z.strictObject({
  schemaVersion: z.literal(1),
  entries: z.record(z.string().min(1), z.string().min(1)),
});

export type CatalogSearchPinyinDictionary = z.infer<
  typeof pinyinDictionarySchema
>;

export type CatalogSearchProjection = Readonly<
  Record<CatalogSearchScope, readonly CatalogSearchDocument[]>
>;

export type CatalogSearchPayload = Readonly<{
  bytes: string;
  sha256: `sha256:${string}`;
}>;

export type CatalogSearchVersionArtifacts = Readonly<{
  manifest: CatalogSearchManifest;
  manifestPayload: CatalogSearchPayload;
  searchRevision: `sha256:${string}`;
  scopes: Readonly<Record<CatalogSearchScope, Readonly<{
    orama: CatalogSearchPayload;
    legacy: CatalogSearchPayload;
  }>>>;
}>;

function sha256(value: string): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

const prettyJsonIndent = 2;

function formatPayloadBytes(value: unknown, pretty: boolean): string {
  const canonical = canonicalizeJson(value);
  if (!pretty) return canonical;
  return `${JSON.stringify(JSON.parse(canonical) as unknown, null, prettyJsonIndent)}\n`;
}

function payload(value: unknown, pretty = false): CatalogSearchPayload {
  const bytes = formatPayloadBytes(value, pretty);
  return Object.freeze({ bytes, sha256: sha256(bytes) });
}

function assertPayloadBudget(
  label: string,
  value: CatalogSearchPayload,
  maximumBytes: number,
): void {
  const actualBytes = Buffer.byteLength(value.bytes, 'utf8');
  if (actualBytes > maximumBytes) {
    throw new TypeError(
      `${label} is ${actualBytes} bytes, exceeding the ${maximumBytes} byte limit`,
    );
  }
}

function stableUnique(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = normalizeSearchQuery(value);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

const pinyinOptions = Object.freeze({
  toneType: 'none',
  v: true,
  nonZh: 'removed',
  toneSandhi: false,
  segmentit: 1,
} as const);

function compactPinyin(value: string, pattern: 'pinyin' | 'first'): string {
  return pinyin(value, {
    ...pinyinOptions,
    pattern,
    separator: '',
  }).replaceAll(/[^a-z]/gu, '');
}

function projectDocument(
  input: Omit<CatalogSearchDocument, 'title' | 'aliases' | 'keywords' | 'content' | 'pinyin' | 'pinyinInitials'> & {
    title: string;
    aliases: readonly string[];
    keywords: readonly string[];
    content: string;
  },
): CatalogSearchDocument {
  const title = normalizeSearchQuery(input.title);
  const aliases = stableUnique(input.aliases);
  const keywords = stableUnique(input.keywords);
  const pinyinValues = stableUnique([title, ...aliases, ...keywords])
    .map((value) => compactPinyin(value, 'pinyin'))
    .filter(Boolean);

  return {
    key: input.key,
    title,
    aliases,
    keywords,
    content: normalizeSearchQuery(input.content),
    pinyin: [...new Set(pinyinValues)],
    pinyinInitials: compactPinyin(title, 'first'),
  };
}

export function decodeCatalogSearchPinyinDictionary(
  value: unknown,
): CatalogSearchPinyinDictionary {
  const dictionary = pinyinDictionarySchema.parse(value);
  const dictionaryHash = sha256(canonicalizeJson(dictionary));
  if (dictionaryHash !== CATALOG_SEARCH_PINYIN_DICTIONARY_SHA256) {
    throw new TypeError(
      `Catalog search pinyin dictionary fingerprint changed: ${dictionaryHash}`,
    );
  }
  return dictionary;
}

export function readCatalogSearchPinyinDictionary(
  pathname: string,
): CatalogSearchPinyinDictionary {
  const value: unknown = JSON.parse(fs.readFileSync(pathname, 'utf8'));
  return decodeCatalogSearchPinyinDictionary(value);
}

export function buildCatalogSearchProjection({
  characters,
  lore,
  fortunes,
  dictionary,
}: Readonly<{
  characters: Readonly<{
    sourceVersion: ConcreteVersionKey;
    generatedAt: string;
    characters: readonly Pick<
      CharacterRecord,
      | 'id'
      | 'name'
      | 'aliases'
      | 'affiliation'
      | 'affiliations'
      | 'realm'
      | 'realmTier'
      | 'world'
      | 'rawText'
    >[];
  }>;
  lore: Readonly<{
    sourceVersion: ConcreteVersionKey;
    generatedAt: string;
    entries: readonly Pick<
      LoreRecord,
      'id' | 'title' | 'keys' | 'category' | 'rawText'
    >[];
  }>;
  fortunes: Readonly<{
    sourceVersion: ConcreteVersionKey;
    generatedAt: string;
    fortunes: readonly Pick<
      FortuneRecord,
      'id' | 'name' | 'categoryLabel' | 'description'
    >[];
  }>;
  dictionary: CatalogSearchPinyinDictionary;
}>): CatalogSearchProjection {
  if (
    characters.sourceVersion !== lore.sourceVersion
    || characters.sourceVersion !== fortunes.sourceVersion
    || characters.generatedAt !== lore.generatedAt
    || characters.generatedAt !== fortunes.generatedAt
  ) {
    throw new TypeError('Catalog search projection inputs must share source identity');
  }

  clearCustomDict('pinyin');
  customPinyin(dictionary.entries);
  try {
    return Object.freeze({
      characters: canonicalizeCatalogSearchDocuments(
        characters.characters.map((character) => projectDocument({
          key: `character:${character.id}`,
          title: character.name,
          aliases: character.aliases,
          keywords: [
            character.affiliation,
            ...(character.affiliations ?? []),
            character.realm,
            character.realmTier,
            character.world,
          ],
          content: character.rawText,
        })),
      ),
      lore: canonicalizeCatalogSearchDocuments(
        lore.entries.map((entry) => projectDocument({
          key: `lore:${entry.id}`,
          title: entry.title,
          aliases: [],
          keywords: [...entry.keys, entry.category],
          content: entry.rawText,
        })),
      ),
      fortunes: canonicalizeCatalogSearchDocuments(
        fortunes.fortunes.map((fortune) => projectDocument({
          key: `fortune:${fortune.id}`,
          title: fortune.name,
          aliases: [],
          keywords: [fortune.categoryLabel],
          content: fortune.description,
        })),
      ),
    });
  } finally {
    clearCustomDict('pinyin');
  }
}

async function buildScopeArtifacts(
  sourceVersion: ConcreteVersionKey,
  generatedAt: string,
  scope: CatalogSearchScope,
  documents: readonly CatalogSearchDocument[],
): Promise<Readonly<{
  descriptor: CatalogSearchScopeDescriptor;
  orama: CatalogSearchPayload;
  legacy: CatalogSearchPayload;
}>> {
  if (documents.length > CATALOG_SEARCH_LIMITS.documentsPerScope) {
    throw new TypeError(`${scope} exceeds the Catalog search document limit`);
  }
  const documentSetHash = sha256(canonicalizeJson(documents));
  const rawSnapshot = z.json().parse(
    JSON.parse(await buildOramaSnapshot(documents)) as unknown,
  );
  const expectedKeys = new Set(documents.map(({ key }) => key));
  const restored = await restoreOramaSnapshot({
    snapshot: rawSnapshot,
    documentCount: documents.length,
    decodeDocument: (value) => catalogSearchDocumentSchema.parse(value),
    validateDocuments: (value) => validateCatalogSearchDocumentClosure(
      scope,
      value.map((document) => catalogSearchDocumentSchema.parse(document)),
      expectedKeys,
    ),
  });
  const restoredDocuments = z.array(catalogSearchDocumentSchema)
    .parse(restored.documents);
  if (canonicalizeJson(restoredDocuments) !== canonicalizeJson(documents)) {
    throw new TypeError(`${scope} Orama snapshot changed the canonical documents`);
  }
  const orama = payload(rawSnapshot);
  const legacy = payload(catalogSearchDocumentsCodec.encode({
    sourceVersion,
    scope,
    documentSetHash,
    documents: [...documents],
  }), true);
  assertPayloadBudget(`${scope}.orama.json`, orama, CATALOG_SEARCH_LIMITS.oramaBytes);
  assertPayloadBudget(`${scope}.legacy.json`, legacy, CATALOG_SEARCH_LIMITS.legacyBytes);

  return Object.freeze({
    descriptor: {
      documentCount: documents.length,
      documentSetHash,
      artifacts: {
        orama: { sha256: orama.sha256 },
        legacy: { sha256: legacy.sha256 },
      },
    },
    orama,
    legacy,
  });
}

export async function buildCatalogSearchVersionArtifacts({
  sourceVersion,
  generatedAt,
  projection,
}: Readonly<{
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  projection: CatalogSearchProjection;
}>): Promise<CatalogSearchVersionArtifacts> {
  const byScope = {
    characters: await buildScopeArtifacts(
      sourceVersion,
      generatedAt,
      'characters',
      projection.characters,
    ),
    lore: await buildScopeArtifacts(
      sourceVersion,
      generatedAt,
      'lore',
      projection.lore,
    ),
    fortunes: await buildScopeArtifacts(
      sourceVersion,
      generatedAt,
      'fortunes',
      projection.fortunes,
    ),
  };
  const descriptor = catalogSearchRevisionDescriptorSchema.parse({
    schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
    data: {
      sourceVersion,
      format: CATALOG_SEARCH_FORMAT,
      scopes: {
        characters: byScope.characters.descriptor,
        lore: byScope.lore.descriptor,
        fortunes: byScope.fortunes.descriptor,
      },
    },
  });
  const searchRevision = sha256(canonicalizeJson(descriptor));
  // The served manifest keeps generatedAt (consumers compare it against their
  // identity), but the revision itself is content-addressed without it.
  const manifestData: CatalogSearchManifestData = {
    ...descriptor.data,
    generatedAt,
    searchRevision,
  };
  const manifest = catalogSearchManifestCodec.encode(manifestData);
  const manifestPayload = payload(manifest, true);
  assertPayloadBudget(
    'manifest.json',
    manifestPayload,
    CATALOG_SEARCH_LIMITS.manifestBytes,
  );

  return Object.freeze({
    manifest,
    manifestPayload,
    searchRevision,
    scopes: Object.freeze({
      characters: Object.freeze({
        orama: byScope.characters.orama,
        legacy: byScope.characters.legacy,
      }),
      lore: Object.freeze({
        orama: byScope.lore.orama,
        legacy: byScope.lore.legacy,
      }),
      fortunes: Object.freeze({
        orama: byScope.fortunes.orama,
        legacy: byScope.fortunes.legacy,
      }),
    }),
  });
}

export const catalogSearchArtifactVersions = Object.freeze({
  documents: CATALOG_SEARCH_DOCUMENTS_SCHEMA_VERSION,
  manifest: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
});
