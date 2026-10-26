import 'server-only';

import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import type { CatalogReader } from '@daoyuan/catalog-data/server/catalog';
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
  catalog: CatalogReader,
  params: ModalLorePageParams,
): Promise<ModalLorePageResolution> {
  const version = normalizeVersionKey(params.version);
  if (!version) return { kind: 'not-found' };

  const data = await getModalLoreRouteData(catalog, version, params.category, params.entry);
  return data ? { kind: 'render', version, data } : { kind: 'not-found' };
}
