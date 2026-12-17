import 'server-only';

import { missingCharacterInVersion } from '@/shared/catalog/character-availability';
import { getCharacterDetailRouteData, type CharacterDetailRouteData } from '@/shared/catalog/character-detail-projection';
import type { CatalogReader } from '@/shared/catalog/reader';
import { requireWikiCatalogVersion } from '@/shared/catalog/version';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type FoundModalCharacterRouteData = CharacterDetailRouteData & {
  kind: 'found';
};

export type ModalCharacterRouteData =
  | FoundModalCharacterRouteData
  | ReturnType<typeof missingCharacterInVersion>;

export function getModalCharacterRouteData(
  catalog: CatalogReader,
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterRouteData | null> {
  return runPromise(Effect.gen(function* () {
    const version = requireWikiCatalogVersion(versionValue);
    const routeData = yield* portStep(() => getCharacterDetailRouteData(catalog, version, rawName));
    if (routeData) {
      return {
        kind: 'found',
        ...routeData,
      };
    }

    const availability = yield* portStep(() => catalog.getCharacterVersionAvailability(rawName));
    return availability ? missingCharacterInVersion(version, availability) : null;
  }));
}
