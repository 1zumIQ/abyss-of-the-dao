import 'server-only';

import { decodeCharacterRouteName } from '@daoyuan/content/character/routes';
import type { VersionKey } from '@daoyuan/content/versioning';

import type {
  ModalAssetsManifest,
  ModalCharacterAssetRouteResolution,
} from '@/features/modal/assets/contracts';
import { modalAssetsManifest } from '@/features/modal/assets/generated/manifest';

export type ResolvedModalCharacterAssetData = ModalCharacterAssetRouteResolution;

function resolveModalCharacterAssetFromManifest(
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
  if (!route) return null;
  // The aliases the latest version that has the character knows it by.
  const latest = route.versionsWithCharacter.at(-1);
  const aliases = latest
    ? Object.entries(manifest.versions[latest].aliases)
      .flatMap(([alias, canonical]) => (canonical === route.canonicalName ? [alias] : []))
      .sort()
    : [];
  return {
    kind: 'missing-in-version',
    version,
    canonicalName: route.canonicalName,
    matchedBy: route.canonicalName === name ? 'name' : 'alias',
    versionsWithCharacter: route.versionsWithCharacter,
    aliases,
  };
}

export function resolveModalCharacterAssetData(
  version: VersionKey,
  rawName: string,
): ResolvedModalCharacterAssetData | null {
  return resolveModalCharacterAssetFromManifest(modalAssetsManifest, version, rawName);
}
