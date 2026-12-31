import 'server-only';

import { characterPath, isCanonicalRouteName } from '@daoyuan/content/character/routes';
import { normalizeVersionKey } from '@daoyuan/content/versioning';
import type { CatalogReader } from '@/shared/catalog/reader';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { getModalCharacterRouteData, modalCharacterName, type ModalCharacterRouteData } from './character-projection';
import { getModalLoreRouteData, type ModalLoreRouteData } from './lore-projection';

export type ModalCharacterPageParams = {
  version: string;
  name: string;
};

export type ModalCharacterPageResolution =
  | { kind: 'not-found' }
  | { kind: 'redirect'; href: import('next').Route }
  | { kind: 'render'; data: ModalCharacterRouteData };

/** A character route's data, or the canonical route of a name written another way. */
export function resolveModalCharacterPage(
  catalog: CatalogReader,
  params: ModalCharacterPageParams,
): Promise<ModalCharacterPageResolution> {
  return runPromise(Effect.gen(function* () {
    const version = normalizeVersionKey(params.version);
    if (!version) return { kind: 'not-found' };

    const data = yield* portStep(() => getModalCharacterRouteData(catalog, version, params.name));
    if (!data) return { kind: 'not-found' };

    const name = modalCharacterName(data);
    return isCanonicalRouteName(params.name, name)
      ? { kind: 'render', data }
      : { kind: 'redirect', href: characterPath(version, name) as import('next').Route };
  }));
}

export type ModalLorePageParams = {
  version: string;
  category: string;
  entry: string;
};

export type ModalLorePageResolution =
  | { kind: 'not-found' }
  | { kind: 'render'; data: ModalLoreRouteData };

export function resolveModalLorePage(
  catalog: CatalogReader,
  params: ModalLorePageParams,
): Promise<ModalLorePageResolution> {
  return runPromise(Effect.gen(function* () {
    const version = normalizeVersionKey(params.version);
    if (!version) return { kind: 'not-found' };

    const data = yield* portStep(() => getModalLoreRouteData(catalog, version, params.category, params.entry));
    return data ? { kind: 'render', data } : { kind: 'not-found' };
  }));
}
