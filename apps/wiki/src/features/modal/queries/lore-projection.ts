import 'server-only';

import type { LoreRecord } from '@daoyuan/content/lore/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { bodyLinkSources, type BodyLinkSources } from '@/shared/catalog/body-link-sources';
import type { CatalogReader } from '@/shared/catalog/reader';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export type ModalLoreRouteData = {
  version: VersionKey;
  entry: LoreRecord;
  bodyLinks: BodyLinkSources;
};

export function getModalLoreRouteData(
  catalog: CatalogReader,
  version: VersionKey,
  rawCategory: string,
  rawEntry: string,
): Promise<ModalLoreRouteData | null> {
  return runPromise(Effect.gen(function* () {
    // As on the entry's page, the body links its own version's characters.
    const [loreData, characters] = yield* Effect.all([
      portStep(() => catalog.getLoreEntryData(version, rawCategory, rawEntry)),
      portStep(() => catalog.getCharacterNavigationEntries(version)),
    ], { concurrency: 'unbounded' });
    if (!loreData) return null;

    return {
      version,
      entry: loreData.entry,
      bodyLinks: bodyLinkSources(version, loreData.entry.rawText, characters, loreData.entries),
    };
  }));
}
