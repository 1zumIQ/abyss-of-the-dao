import 'server-only';

import { characterPath, isCanonicalRouteName } from '@daoyuan/catalog/character/routes';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/catalog/versioning';
import type { ModalRouteDescriptorHint } from '@/modules/catalog/client-data/domain';
import { getModalCharacterRouteData, type ModalCharacterRouteData } from './character-projection';
import {
  getModalCharacterAssetRouteData,
  type ModalCharacterAssetRouteData,
} from './character-asset-projection';
import { getModalLoreRouteData, type ModalLoreRouteData } from './lore-projection';

export type ModalCharacterPageParams = {
  version: string;
  name: string;
};

export type ModalLorePageParams = {
  version: string;
  category: string;
  entry: string;
};

export type ModalCharacterPageResolution =
  | { kind: 'not-found' }
  | { kind: 'redirect'; href: import('next').Route }
  | { kind: 'render'; version: VersionKey; data: ModalCharacterRouteData };

export type ModalCharacterAssetPageResolution =
  | { kind: 'not-found' }
  | { kind: 'redirect'; href: import('next').Route }
  | { kind: 'render'; version: VersionKey; data: ModalCharacterAssetRouteData };

export type ModalLorePageResolution =
  | { kind: 'not-found' }
  | { kind: 'render'; version: VersionKey; data: ModalLoreRouteData };

export async function resolveModalCharacterPage(
  params: ModalCharacterPageParams,
): Promise<ModalCharacterPageResolution> {
  const version = normalizeVersionKey(params.version);
  if (!version) return { kind: 'not-found' };

  const data = await getModalCharacterRouteData(version, params.name);
  if (!data) return { kind: 'not-found' };

  if (data.matchedBy === 'alias' || !isCanonicalRouteName(params.name, data.canonicalName)) {
    return {
      kind: 'redirect',
      href: characterPath(version, data.canonicalName) as import('next').Route,
    };
  }

  return { kind: 'render', version, data };
}

export async function resolveModalCharacterAssetPage(
  params: ModalCharacterPageParams,
  descriptorHint?: ModalRouteDescriptorHint,
): Promise<ModalCharacterAssetPageResolution> {
  const version = normalizeVersionKey(params.version);
  if (!version) return { kind: 'not-found' };

  const data = descriptorHint
    ? descriptorHint.resolution
    : await getModalCharacterAssetRouteData(version, params.name);
  if (!data) return { kind: 'not-found' };

  if (data.matchedBy === 'alias' || !isCanonicalRouteName(params.name, data.canonicalName)) {
    return {
      kind: 'redirect',
      href: characterPath(version, data.canonicalName) as import('next').Route,
    };
  }

  return { kind: 'render', version, data };
}

export async function resolveModalLorePage(
  params: ModalLorePageParams,
): Promise<ModalLorePageResolution> {
  const version = normalizeVersionKey(params.version);
  if (!version) return { kind: 'not-found' };

  const data = await getModalLoreRouteData(version, params.category, params.entry);
  return data ? { kind: 'render', version, data } : { kind: 'not-found' };
}
