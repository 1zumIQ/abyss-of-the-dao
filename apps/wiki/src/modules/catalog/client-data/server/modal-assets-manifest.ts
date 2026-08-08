import 'server-only';

import { decodeCharacterRouteName } from '@daoyuan/catalog/character/routes';
import type { VersionKey } from '@daoyuan/catalog/versioning';

import type {
  ModalAssetsManifest,
  ModalCharacterAssetRouteResolution,
} from '@/modules/catalog/client-data/domain';
import { modalAssetsManifest } from './generated/modal-assets-manifest';

export type ResolvedModalCharacterAssetData = ModalCharacterAssetRouteResolution;

export function resolveModalCharacterAssetFromManifest(
  manifest: ModalAssetsManifest,
  version: VersionKey,
  rawName: string,
): ResolvedModalCharacterAssetData | null {
  const name = decodeCharacterRouteName(rawName).trim();
  if (!name) return null;

  const bucket = manifest.versions[version];
  const canonicalName = Object.hasOwn(bucket.characters, name)
    ? name
    : Object.hasOwn(bucket.aliases, name)
      ? bucket.aliases[name]
      : undefined;
  if (canonicalName) {
    return {
      kind: 'found',
      version,
      canonicalName,
      matchedBy: canonicalName === name ? 'name' : 'alias',
      characterAsset: bucket.characters[canonicalName]!,
      linksAsset: bucket.linksAsset,
    };
  }

  const route = Object.hasOwn(manifest.routes, name)
    ? manifest.routes[name]
    : undefined;
  return route ? {
    kind: 'missing-in-version',
    version,
    canonicalName: route.canonicalName,
    matchedBy: route.canonicalName === name ? 'name' : 'alias',
    versionsWithCharacter: route.versionsWithCharacter,
  } : null;
}

export function resolveModalCharacterAssetData(
  version: VersionKey,
  rawName: string,
): ResolvedModalCharacterAssetData | null {
  return resolveModalCharacterAssetFromManifest(modalAssetsManifest, version, rawName);
}

export function getAllModalCharacterAssetRouteParams(): Array<{
  version: VersionKey;
  name: string;
}> {
  const canonicalNames = Object.entries(modalAssetsManifest.routes)
    .filter(([name, route]) => name === route.canonicalName)
    .map(([name]) => name);
  return Object.keys(modalAssetsManifest.versions).flatMap((version) => (
    canonicalNames.map((name) => ({ version: version as VersionKey, name }))
  ));
}
