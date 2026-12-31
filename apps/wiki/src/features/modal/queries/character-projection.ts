import 'server-only';

import { missingCharacterInVersion } from '@/shared/catalog/character-availability';
import { getCharacterDetailRouteData, type CharacterDetailRouteData } from '@/shared/catalog/character-detail-projection';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { CatalogReader } from '@/shared/catalog/reader';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type FoundModalCharacterRouteData = CharacterDetailRouteData & {
  kind: 'found';
};

export type ModalCharacterRouteData =
  | FoundModalCharacterRouteData
  | ReturnType<typeof missingCharacterInVersion>;

/** The name the route's canonical address spells. */
export function modalCharacterName(data: ModalCharacterRouteData): string {
  return data.kind === 'found' ? data.character.name : data.canonicalName;
}

export function getModalCharacterRouteData(
  catalog: CatalogReader,
  version: VersionKey,
  rawName: string,
): Promise<ModalCharacterRouteData | null> {
  return runPromise(Effect.gen(function* () {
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
