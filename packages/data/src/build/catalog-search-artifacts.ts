import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { buildSearchScopeArtifacts, buildSearchManifest, type CatalogSearchPayload } from '@daoyuan/search/build';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import {
  CATALOG_SEARCH_PINYIN_DICTIONARY_SHA256,
  canonicalizeCatalogSearchDocuments,
  type CatalogSearchDocument,
} from '@daoyuan/search/contracts';
import {
  wikiEntrySearchKey,
  catalogSearchArtifactPolicy,
  catalogSearchManifestCodec,
  type CatalogSearchManifest,
  type CatalogSearchScope
} from '@daoyuan/content/search';
import type { CharacterRecord } from '@daoyuan/content/character/domain';
import type { FortuneRecord } from '@daoyuan/content/fortune/domain';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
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
          key: wikiEntrySearchKey('character', builtinWikiEntryId(character.id)),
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
          key: wikiEntrySearchKey('lore', builtinWikiEntryId(entry.id)),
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
    characters: await buildSearchScopeArtifacts(
      sourceVersion,
      'characters',
      projection.characters,
      catalogSearchArtifactPolicy,
    ),
    lore: await buildSearchScopeArtifacts(
      sourceVersion,
      'lore',
      projection.lore,
      catalogSearchArtifactPolicy,
    ),
    fortunes: await buildSearchScopeArtifacts(
      sourceVersion,
      'fortunes',
      projection.fortunes,
      catalogSearchArtifactPolicy,
    ),
  };
  const built = buildSearchManifest({
    sourceVersion,
    generatedAt,
    scopes: {
      characters: byScope.characters.descriptor,
      lore: byScope.lore.descriptor,
      fortunes: byScope.fortunes.descriptor,
    },
    policy: catalogSearchArtifactPolicy,
  });
  const manifest = catalogSearchManifestCodec.decode(built.manifest);
  const { manifestPayload, searchRevision } = built;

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

