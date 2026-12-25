import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { buildSearchScopeArtifacts, buildSearchManifest, type CatalogSearchPayload } from '@daoyuan/search/build';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import {
  CATALOG_SEARCH_PINYIN_DICTIONARY_SHA256,
  canonicalizeCatalogSearchDocuments,
  type CatalogSearchDocument,
} from '@daoyuan/search/contracts';
import { CATALOG_SEARCH_SCOPES, type CatalogSearchScope, fortuneSearchKey, wikiEntrySearchKey } from '@daoyuan/content/search/keys';
import {
  catalogSearchArtifactPolicy,
  catalogSearchManifestCodec,
  type CatalogSearchManifest,
} from '@daoyuan/content/search';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { FortuneRecord } from '@daoyuan/content/fortune/domain';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import type { CatalogSearchArtifactKind } from '@daoyuan/search/resource';
import { projectSearchDocument as projectDocument } from '@daoyuan/search/document';
import {
  clearCustomDict,
  customPinyin,
} from 'pinyin-pro';
import * as z from 'zod';
import * as Effect from 'effect/Effect';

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
  scopes: Readonly<Record<CatalogSearchScope, Readonly<Record<CatalogSearchArtifactKind, CatalogSearchPayload>>>>;
}>;

function sha256(value: string): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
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
      'id' | 'name' | 'categoryLabel' | 'description' | 'spiritRoot'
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
          key: fortuneSearchKey(fortune.id),
          title: fortune.name,
          aliases: [],
          keywords: fortune.spiritRoot ? [fortune.categoryLabel, fortune.spiritRoot] : [fortune.categoryLabel],
          content: fortune.description,
        })),
      ),
    });
  } finally {
    clearCustomDict('pinyin');
  }
}

export const buildCatalogSearchVersionArtifacts = Effect.fn('data.build-catalog-search-version-artifacts')(function* ({
  sourceVersion,
  generatedAt,
  projection,
}: Readonly<{
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  projection: CatalogSearchProjection;
}>): Effect.fn.Return<CatalogSearchVersionArtifacts, unknown> {
  const byScope = {} as Record<CatalogSearchScope, Effect.Success<ReturnType<typeof buildSearchScopeArtifacts>>>;
  for (const scope of CATALOG_SEARCH_SCOPES) {
    byScope[scope] = yield* buildSearchScopeArtifacts(
      sourceVersion,
      scope,
      projection[scope],
      catalogSearchArtifactPolicy,
    );
  }
  const built = yield* buildSearchManifest({
    sourceVersion,
    generatedAt,
    scopes: Object.fromEntries(CATALOG_SEARCH_SCOPES.map((scope) => [scope, byScope[scope].descriptor])),
    policy: catalogSearchArtifactPolicy,
  });
  const manifest = catalogSearchManifestCodec.decode(built.manifest);
  const { manifestPayload, searchRevision } = built;

  return Object.freeze({
    manifest,
    manifestPayload,
    searchRevision,
    scopes: Object.freeze(byScope),
  });
});

