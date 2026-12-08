import 'server-only';

import { generatedCatalogSource } from '@daoyuan/data/server';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/content/versioning';

import {
  MODAL_ASSETS_MANIFEST_SCHEMA_VERSION,
  modalAssetsManifestSchema,
  modalCharacterAssetPath,
  modalLinksAssetPath,
  type ModalAssetsManifest,
  type ModalCharacterAssetData,
  type ModalLinksAssetData,
} from '@/features/modal/assets/contracts';
import {
  createVersionAliases,
  loadModalCatalogIndexes,
  projectModalCharacterAsset,
  projectModalLinksAsset,
  requireModalVersionIndex,
  resolveModalCharacterAvailability,
  toModalAssetReference,
  type ModalCatalogIndexes,
} from '@/features/modal/assets/projection';
import type { WikiCatalogProjectionResource } from '@/shared/catalog/projection-resource';

export { createVersionAliases } from '@/features/modal/assets/projection';

export type MaterializedModalCatalogAsset = Readonly<{
  pathname: string;
  body: string;
}>;

export type GeneratedModalCatalogAssets = Readonly<{
  assets: readonly MaterializedModalCatalogAsset[];
  manifest: ModalAssetsManifest;
}>;

let snapshotPromise: Promise<ModalCatalogIndexes> | undefined;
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

async function getModalCatalogSnapshot(): Promise<ModalCatalogIndexes> {
  // eslint-disable-next-line daoyuan-isolate/settled-isolate-state -- the build's asset generator runs in Node; Worker routes never import it.
  snapshotPromise ??= loadModalCatalogIndexes(generatedCatalogSource, PUBLISHED_VERSION_KEYS).catch((error: unknown) => {
    snapshotPromise = undefined;
    throw error;
  });
  return snapshotPromise;
}

/**
 * Generate immutable JSON assets and their typed lookup manifest from the same
 * in-memory projection resources. Runtime modal routes never import this module.
 * Character images are projected through the deployment's asset origin.
 */
export async function generateModalCatalogAssets(
  { assetOrigin }: Readonly<{ assetOrigin: string | null }>,
): Promise<GeneratedModalCatalogAssets> {
  const snapshot = await getModalCatalogSnapshot();
  const generatedVersions = await Promise.all(PUBLISHED_VERSION_KEYS.map(async (version) => {
    const index = requireModalVersionIndex(snapshot, version);
    const [linksResource, characterResources] = await Promise.all([
      memoized(linksResourcePromises, version, () => projectModalLinksAsset(generatedCatalogSource, version)),
      Promise.all(index.characters.map(async (entry) => {
        const resource = await memoized(
          characterResourcePromises,
          `${assetOrigin ?? ''}:${version}:${entry.id}`,
          () => projectModalCharacterAsset(generatedCatalogSource, snapshot, version, entry.id, entry.name, assetOrigin),
        );
        const pathname = modalCharacterAssetPath(version, entry.id, resource.revision);
        return {
          canonicalName: entry.name,
          asset: { pathname, body: resource.body },
          reference: toModalAssetReference(pathname, resource),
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
        linksAsset: toModalAssetReference(linksPathname, linksResource),
        characters: Object.fromEntries(characterResources.map(({ canonicalName, reference }) => (
          [canonicalName, reference]
        ))),
        aliases: createVersionAliases(index.characters),
      },
    };
  }));

  const routeNames = Array.from(new Set(Array.from(snapshot.values()).flatMap((index) => (
    index.characters.flatMap((entry) => [entry.name, ...entry.aliases])
  )))).sort();
  const routes = Object.fromEntries(routeNames.map((routeName) => {
    const availability = resolveModalCharacterAvailability(snapshot, routeName);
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
