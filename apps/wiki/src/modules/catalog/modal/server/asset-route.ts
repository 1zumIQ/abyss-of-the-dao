import 'server-only';

import { characterPath, isCanonicalRouteName } from '@daoyuan/catalog/character/routes';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/catalog/versioning';
import {
  getAllModalCharacterAssetParams,
  getModalCharacterAssetRouteData,
  type ModalCharacterAssetRouteData,
} from './character-asset-projection';

export type ModalCharacterAssetPageParams = {
  version: string;
  name: string;
};

export type ModalCharacterAssetPageResolution =
  | { kind: 'not-found' }
  | { kind: 'redirect'; href: import('next').Route }
  | { kind: 'render'; version: VersionKey; data: ModalCharacterAssetRouteData };

export async function resolveModalCharacterAssetPage(
  params: ModalCharacterAssetPageParams,
): Promise<ModalCharacterAssetPageResolution> {
  const version = normalizeVersionKey(params.version);
  if (!version) return { kind: 'not-found' };

  const data = await getModalCharacterAssetRouteData(version, params.name);
  if (!data) return { kind: 'not-found' };

  if (data.matchedBy === 'alias' || !isCanonicalRouteName(params.name, data.canonicalName)) {
    return {
      kind: 'redirect',
      href: characterPath(version, data.canonicalName) as import('next').Route,
    };
  }

  return { kind: 'render', version, data };
}

export {
  getAllModalCharacterAssetParams,
  getModalCharacterAssetRouteData,
  type ModalCharacterAssetRouteData,
};
