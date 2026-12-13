import 'server-only';

import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import type { CatalogReader } from '@/shared/catalog/reader';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  getModalLoreRouteData,
  type ModalLoreRouteData,
} from "./lore-projection";

export type ModalLorePageParams = {
  version: string;
  category: string;
  entry: string;
};

export type ModalLorePageResolution =
  | { kind: 'not-found' }
  | { kind: 'render'; version: VersionKey; data: ModalLoreRouteData };

export function resolveModalLorePage(
  catalog: CatalogReader,
  params: ModalLorePageParams,
): Promise<ModalLorePageResolution> {
  return runPromise(Effect.gen(function* () {
    const version = normalizeVersionKey(params.version);
    if (!version) return { kind: 'not-found' };

    const data = yield* portStep(() => getModalLoreRouteData(catalog, version, params.category, params.entry));
    return data ? { kind: 'render', version, data } : { kind: 'not-found' };
  }));
}
