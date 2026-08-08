import 'server-only';

import type { CharacterNavigationEntry } from '@daoyuan/catalog/character/domain';
import {
  loadDatasetCharacter,
  loadDatasetIndex,
  loadLoreIndex,
  type DatasetIndex,
} from '@daoyuan/catalog-data/server';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';

import { projectCharacterAssetOrigin } from '@/modules/catalog/character/query';
import { parseAssetOriginConfig } from '@/platform/assets/config';
import {
  MODAL_ASSETS_MANIFEST_SCHEMA_VERSION,
  modalAssetsManifestSchema,
  modalCharacterAssetCodec,
  modalCharacterAssetPath,
  modalLinksAssetCodec,
  modalLinksAssetPath,
  type ModalAssetsManifest,
  type ModalCharacterAssetData,
  type ModalLinksAssetData,
  type WikiCatalogAssetReference,
} from '@/modules/catalog/client-data/domain';
import {
  createWikiCatalogProjectionResource,
  type WikiCatalogProjectionResource,
} from '../projection-resource';

type PublishedDatasetIndex = DatasetIndex & { sourceVersion: VersionKey };

type ModalCatalogSnapshot = Readonly<{
  indexes: ReadonlyMap<VersionKey, PublishedDatasetIndex>;
}>;

export type MaterializedModalCatalogAsset = Readonly<{
  pathname: string;
  body: string;
}>;

export type GeneratedModalCatalogAssets = Readonly<{
  assets: readonly MaterializedModalCatalogAsset[];
  manifest: ModalAssetsManifest;
}>;

let snapshotPromise: Promise<ModalCatalogSnapshot> | undefined;
const characterResourcePromises = new Map<
  string,
  Promise<WikiCatalogProjectionResource<ModalCharacterAssetData>>
>();
const linksResourcePromises = new Map<
  VersionKey,
  Promise<WikiCatalogProjectionResource<ModalLinksAssetData>>
>();

function memoized<Key, Value>(
  map: Map<Key, Promise<Value>>,
  key: Key,
  load: () => Promise<Value>,
): Promise<Value> {
  const existing = map.get(key);
  if (existing) return existing;

  const pending = load().catch((error: unknown) => {
    map.delete(key);
    throw error;
  });
  map.set(key, pending);
  return pending;
}

async function getModalCatalogSnapshot(): Promise<ModalCatalogSnapshot> {
  snapshotPromise ??= Promise.all(PUBLISHED_VERSION_KEYS.map(async (version) => {
    const index = await loadDatasetIndex(version);
    if (index.sourceVersion !== version) {
      throw new Error(`Modal Catalog index identity mismatch for ${version}`);
    }
    return [version, { ...index, sourceVersion: version }] as const;
  })).then((entries) => ({
    indexes: new Map<VersionKey, PublishedDatasetIndex>(entries),
  })).catch((error: unknown) => {
    snapshotPromise = undefined;
    throw error;
  });
  return snapshotPromise;
}

function requireVersionIndex(
  snapshot: ModalCatalogSnapshot,
  version: VersionKey,
): PublishedDatasetIndex {
  const index = snapshot.indexes.get(version);
  if (!index) throw new Error(`Missing modal Catalog index for ${version}`);
  return index;
}

function findCharacterIndexEntry(index: DatasetIndex, name: string) {
  return index.characters.find((character) => (
    character.name === name || character.aliases.includes(name)
  ));
}

function resolveAvailability(snapshot: ModalCatalogSnapshot, name: string) {
  const matches = PUBLISHED_VERSION_KEYS.flatMap((version) => {
    const entry = findCharacterIndexEntry(requireVersionIndex(snapshot, version), name);
    return entry ? [{
      version,
      canonicalName: entry.name,
      matchedBy: entry.name === name ? 'name' as const : 'alias' as const,
    }] : [];
  });
  if (matches.length === 0) return null;

  const canonical = matches.find((match) => match.matchedBy === 'name') ?? matches[0];
  return {
    canonicalName: canonical.canonicalName,
    versions: matches.map((match) => match.version),
  };
}

function assetOriginCacheKey(): string {
  return [
    process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER,
    process.env.DAOYUAN_ASSET_ORIGIN,
    process.env.NEXT_PUBLIC_ASSET_CDN_BASE_URL,
  ].join(':');
}

function resolveBuildAssetOrigin(): string | null {
  const provider = resolvePlatformProvider(
    process.env,
    'DAOYUAN_WIKI_PLATFORM_PROVIDER',
  );
  return parseAssetOriginConfig(
    process.env,
    provider === 'cloudflare'
      ? 'DAOYUAN_ASSET_ORIGIN'
      : 'NEXT_PUBLIC_ASSET_CDN_BASE_URL',
  ).origin;
}

async function getCharacterAssetResource(
  snapshot: ModalCatalogSnapshot,
  version: VersionKey,
  characterId: number,
  canonicalName: string,
): Promise<WikiCatalogProjectionResource<ModalCharacterAssetData>> {
  const key = `${assetOriginCacheKey()}:${version}:${characterId}`;
  return memoized(characterResourcePromises, key, async () => {
    const [file, availability] = await Promise.all([
      loadDatasetCharacter(version, characterId),
      Promise.resolve(resolveAvailability(snapshot, canonicalName)),
    ]);
    if (!availability || !availability.versions.includes(version)) {
      throw new Error(`Missing modal character availability for ${canonicalName}`);
    }

    return createWikiCatalogProjectionResource(modalCharacterAssetCodec, {
      sourceVersion: version,
      generatedAt: requireVersionIndex(snapshot, version).generatedAt,
      character: projectCharacterAssetOrigin(file.character, resolveBuildAssetOrigin()),
      versionsWithCharacter: availability.versions,
    });
  });
}

async function getLinksAssetResource(
  snapshot: ModalCatalogSnapshot,
  version: VersionKey,
): Promise<WikiCatalogProjectionResource<ModalLinksAssetData>> {
  return memoized(linksResourcePromises, version, async () => {
    const [index, loreIndex] = await Promise.all([
      Promise.resolve(requireVersionIndex(snapshot, version)),
      loadLoreIndex(version),
    ]);
    const generatedAt = new Date(Math.max(
      Date.parse(index.generatedAt),
      Date.parse(loreIndex.generatedAt),
    )).toISOString();

    return createWikiCatalogProjectionResource(modalLinksAssetCodec, {
      sourceVersion: version,
      generatedAt,
      charactersForNavigation: index.characters.map<CharacterNavigationEntry>((entry) => ({
        id: entry.id,
        name: entry.name,
        aliases: [...entry.aliases],
      })),
      loreEntriesForLinks: loreIndex.entries.map((entry) => ({
        id: entry.id,
        category: entry.category,
        title: entry.title,
        keys: [...entry.keys],
      })),
    });
  });
}

function toAssetReference(
  pathname: string,
  resource: WikiCatalogProjectionResource<ModalCharacterAssetData | ModalLinksAssetData>,
): WikiCatalogAssetReference {
  return {
    pathname,
    identity: {
      sourceVersion: resource.data.sourceVersion,
      generatedAt: resource.data.generatedAt,
      revision: resource.revision,
    },
  };
}

type ModalAliasSource = Pick<DatasetIndex['characters'][number], 'aliases' | 'name'>;

export function createVersionAliases(
  characters: readonly ModalAliasSource[],
): Record<string, string> {
  const canonicalNames = new Set(characters.map((entry) => entry.name));
  const aliases = new Map<string, string>();
  for (const entry of characters) {
    for (const alias of entry.aliases) {
      if (canonicalNames.has(alias)) continue;
      const existing = aliases.get(alias);
      if (existing && existing !== entry.name) {
        throw new Error(`Ambiguous modal character alias ${alias}`);
      }
      aliases.set(alias, entry.name);
    }
  }
  return Object.fromEntries(aliases);
}

/**
 * Generate immutable JSON assets and their typed lookup manifest from the same
 * in-memory projection resources. Runtime modal routes never import this module.
 */
export async function generateModalCatalogAssets(): Promise<GeneratedModalCatalogAssets> {
  const snapshot = await getModalCatalogSnapshot();
  const generatedVersions = await Promise.all(PUBLISHED_VERSION_KEYS.map(async (version) => {
    const index = requireVersionIndex(snapshot, version);
    const [linksResource, characterResources] = await Promise.all([
      getLinksAssetResource(snapshot, version),
      Promise.all(index.characters.map(async (entry) => {
        const resource = await getCharacterAssetResource(
          snapshot,
          version,
          entry.id,
          entry.name,
        );
        const pathname = modalCharacterAssetPath(version, entry.id, resource.revision);
        return {
          canonicalName: entry.name,
          asset: { pathname, body: resource.body },
          reference: toAssetReference(pathname, resource),
        };
      })),
    ]);
    const linksPathname = modalLinksAssetPath(version, linksResource.revision);
    return {
      version,
      assets: [
        { pathname: linksPathname, body: linksResource.body },
        ...characterResources.map(({ asset }) => asset),
      ],
      manifest: {
        linksAsset: toAssetReference(linksPathname, linksResource),
        characters: Object.fromEntries(characterResources.map(({ canonicalName, reference }) => (
          [canonicalName, reference]
        ))),
        aliases: createVersionAliases(index.characters),
      },
    };
  }));

  const routeNames = Array.from(new Set(Array.from(snapshot.indexes.values()).flatMap((index) => (
    index.characters.flatMap((entry) => [entry.name, ...entry.aliases])
  )))).sort();
  const routes = Object.fromEntries(routeNames.map((routeName) => {
    const availability = resolveAvailability(snapshot, routeName);
    if (!availability) throw new Error(`Missing modal route availability for ${routeName}`);
    return [routeName, {
      canonicalName: availability.canonicalName,
      versionsWithCharacter: availability.versions,
    }];
  }));
  const manifest = modalAssetsManifestSchema.parse({
    schemaVersion: MODAL_ASSETS_MANIFEST_SCHEMA_VERSION,
    routes,
    versions: Object.fromEntries(generatedVersions.map((entry) => (
      [entry.version, entry.manifest]
    ))),
  });

  return {
    assets: generatedVersions.flatMap((entry) => entry.assets),
    manifest,
  };
}
