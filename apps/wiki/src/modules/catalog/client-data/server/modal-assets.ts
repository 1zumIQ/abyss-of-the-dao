import 'server-only';

import type { CharacterNavigationEntry } from '@daoyuan/catalog/character/domain';
import { decodeCharacterRouteName } from '@daoyuan/catalog/character/routes';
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

import { projectCharacterAssetOrigin } from '@/modules/catalog/character/query';
import {
  modalCharacterAssetCodec,
  modalCharacterAssetPath,
  modalLinksAssetCodec,
  modalLinksAssetPath,
  modalRouteDescriptorAssetPath,
  modalRouteDescriptorCodec,
  type ModalCharacterAssetRouteResolution,
  type ModalCharacterAssetData,
  type ModalLinksAssetData,
  type WikiCatalogAssetReference,
} from '@/modules/catalog/client-data/domain';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  createWikiCatalogProjectionResource,
  type WikiCatalogProjectionResource,
} from './projection-resource';

type PublishedDatasetIndex = DatasetIndex & { sourceVersion: VersionKey };

type ModalCatalogSnapshot = Readonly<{
  indexes: ReadonlyMap<VersionKey, PublishedDatasetIndex>;
  knownCharacterNames: readonly string[];
}>;

export type ResolvedModalCharacterAssetData = ModalCharacterAssetRouteResolution;

export type MaterializedModalCatalogAsset = Readonly<{
  pathname: string;
  body: string;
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
  })).then((entries) => {
    const indexes = new Map<VersionKey, PublishedDatasetIndex>(entries);
    const knownCharacterNames = Array.from(new Set(entries.flatMap(([, index]) => (
      index.characters.map((character) => character.name)
    ))));
    return { indexes, knownCharacterNames };
  }).catch((error: unknown) => {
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
    matchedBy: canonical.matchedBy,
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
      character: projectCharacterAssetOrigin(file.character),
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

export async function resolveModalCharacterAssetData(
  version: VersionKey,
  rawName: string,
): Promise<ResolvedModalCharacterAssetData | null> {
  const name = decodeCharacterRouteName(rawName).trim();
  if (!name) return null;

  const snapshot = await getModalCatalogSnapshot();
  const entry = findCharacterIndexEntry(requireVersionIndex(snapshot, version), name);
  if (!entry) {
    const availability = resolveAvailability(snapshot, name);
    return availability ? {
      kind: 'missing-in-version',
      version,
      canonicalName: availability.canonicalName,
      matchedBy: availability.matchedBy,
      versionsWithCharacter: availability.versions,
    } : null;
  }

  const [characterResource, linksResource] = await Promise.all([
    getCharacterAssetResource(snapshot, version, entry.id, entry.name),
    getLinksAssetResource(snapshot, version),
  ]);
  return {
    kind: 'found',
    version,
    canonicalName: entry.name,
    matchedBy: entry.name === name ? 'name' : 'alias',
    characterAsset: toAssetReference(
      modalCharacterAssetPath(version, entry.id, characterResource.revision),
      characterResource,
    ),
    linksAsset: toAssetReference(
      modalLinksAssetPath(version, linksResource.revision),
      linksResource,
    ),
  };
}

export async function getAllModalCharacterAssetRouteParams(): Promise<Array<{
  version: VersionKey;
  name: string;
}>> {
  const { knownCharacterNames } = await getModalCatalogSnapshot();
  return PUBLISHED_VERSION_KEYS.flatMap((version) => (
    knownCharacterNames.map((name) => ({ version, name }))
  ));
}

export async function getAllMaterializedModalCatalogAssets(): Promise<
  MaterializedModalCatalogAsset[]
> {
  const snapshot = await getModalCatalogSnapshot();
  const versionAssets = await Promise.all(PUBLISHED_VERSION_KEYS.map(async (version) => {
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
        return {
          pathname: modalCharacterAssetPath(version, entry.id, resource.revision),
          body: resource.body,
        };
      })),
    ]);
    return [
      {
        pathname: modalLinksAssetPath(version, linksResource.revision),
        body: linksResource.body,
      },
      ...characterResources,
    ];
  }));
  return versionAssets.flat();
}

/**
 * Build the tiny route-to-asset descriptors consumed by the Cloudflare entry.
 * This intentionally performs projection and hashing only during catalog sync;
 * deployed modal requests read one descriptor asset and never rebuild payloads.
 */
export async function getAllMaterializedModalRouteDescriptors(): Promise<
  MaterializedModalCatalogAsset[]
> {
  const snapshot = await getModalCatalogSnapshot();
  const routeNames = Array.from(new Set(
    Array.from(snapshot.indexes.values()).flatMap((index) => (
      index.characters.flatMap((entry) => [entry.name, ...entry.aliases])
    )),
  ));

  const descriptorAssets = await Promise.all(PUBLISHED_VERSION_KEYS.flatMap((version) => (
    routeNames.map(async (routeName) => {
      const resolution = await resolveModalCharacterAssetData(version, routeName);
      return {
        pathname: modalRouteDescriptorAssetPath(version, routeName),
        body: canonicalizeJson(modalRouteDescriptorCodec.encode({
          sourceVersion: version,
          routeName,
          resolution,
        })),
      };
    })
  )));
  return descriptorAssets;
}
