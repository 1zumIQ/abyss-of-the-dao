import type { ReactNode } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { LoreCatalogShell } from '@/features/lore/LoreCatalogShell';
import { LoreIndexPage } from '@/features/lore/LoreDirectoryPages';
import { builtinLoreSource } from '@/features/lore/lore-source';
import { loadCatalogSearchSession, wikiCatalog } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** A version's Lore shell around a category route's page, or around its index when it is given none. */
export function LoreCatalogContent({
  children,
  version,
}: {
  children?: ReactNode;
  version: VersionKey;
}) {
  return runPromise(Effect.gen(function* () {
    const [data, searchSession] = yield* Effect.all([
      portStep(() => wikiCatalog.getLoreIndexData(version)),
      portStep(() => loadCatalogSearchSession(version)),
    ], { concurrency: 'unbounded' });
    const source = builtinLoreSource(version);

    return (
      <CatalogSearchSessionProvider session={searchSession}>
        <LoreCatalogShell source={source} groups={data.groups}>
          {children ?? <LoreIndexPage source={source} groups={data.groups} />}
        </LoreCatalogShell>
      </CatalogSearchSessionProvider>
    );
  }));
}
