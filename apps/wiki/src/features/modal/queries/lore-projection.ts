import 'server-only';

import type { CharacterLinkEntry } from '@daoyuan/content/character/domain';
import type {
  LoreIndexEntry,
  LoreRecord,
} from '@daoyuan/content/lore/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { CatalogReader } from '@/shared/catalog/reader';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export type ModalLoreRouteData = {
  version: VersionKey;
  entry: LoreRecord;
  loreEntries: LoreIndexEntry[];
  characterLinks: CharacterLinkEntry[];
};

export function getModalLoreRouteData(
  catalog: CatalogReader,
  version: VersionKey,
  rawCategory: string,
  rawEntry: string,
): Promise<ModalLoreRouteData | null> {
  return runPromise(Effect.gen(function* () {
    const loreData = yield* portStep(() => catalog.getLoreEntryData(version, rawCategory, rawEntry));
    if (!loreData) return null;
    // As on the entry's page, the body links its own version's characters.
    const characters = yield* portStep(() => catalog.getCharacterNavigationEntries(version));

    return {
      version,
      entry: loreData.entry,
      loreEntries: loreData.entries,
      characterLinks: characters.map(({ name, aliases }) => ({ name, aliases })),
    };
  }));
}
