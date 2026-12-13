import type { ReactNode } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { LoreCatalogShell } from '@/features/lore/LoreCatalogShell';
import { builtinLoreSource } from '@/features/lore/lore-source';
import { loadCatalogSearchSession, wikiCatalog } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export function LoreCatalogContent({
  children,
  version,
}: {
  children: ReactNode;
  version: VersionKey;
}) {
  return runPromise(Effect.gen(function* () {
    const [data, searchSession] = yield* Effect.all([
      portStep(() => wikiCatalog.getLoreIndexData(version)),
      portStep(() => loadCatalogSearchSession(version)),
    ], { concurrency: 'unbounded' });

    return (
      <CatalogSearchSessionProvider session={searchSession}>
        <LoreCatalogShell source={builtinLoreSource(version)} groups={data.groups}>
          {children}
        </LoreCatalogShell>
      </CatalogSearchSessionProvider>
    );
  }));
}
