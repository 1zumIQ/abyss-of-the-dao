import 'server-only';

import { normalizeVersionKey, type VersionKey } from '@daoyuan/catalog/versioning';
import {
  getModalLoreRouteData,
  type ModalLoreRouteData,
} from './lore-projection';

export type ModalLorePageParams = {
  version: string;
  category: string;
  entry: string;
};

export type ModalLorePageResolution =
  | { kind: 'not-found' }
  | { kind: 'render'; version: VersionKey; data: ModalLoreRouteData };

export async function resolveModalLorePage(
  params: ModalLorePageParams,
): Promise<ModalLorePageResolution> {
  const version = normalizeVersionKey(params.version);
  if (!version) return { kind: 'not-found' };

  const data = await getModalLoreRouteData(version, params.category, params.entry);
  return data ? { kind: 'render', version, data } : { kind: 'not-found' };
}
