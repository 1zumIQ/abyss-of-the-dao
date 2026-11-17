import type { ReactNode } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { LoreCatalogShell } from '@/features/lore/LoreCatalogShell';
import { builtinLoreSource } from '@/features/lore/lore-source';
import { loadCatalogSearchSession, wikiCatalog } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';

export async function LoreCatalogContent({
  children,
  version,
}: {
  children: ReactNode;
  version: VersionKey;
}) {
  const [data, searchSession] = await Promise.all([
    wikiCatalog.getLoreIndexData(version),
    loadCatalogSearchSession(version),
  ]);

  return (
    <CatalogSearchSessionProvider session={searchSession}>
      <LoreCatalogShell source={builtinLoreSource(version)} groups={data.groups}>
        {children}
      </LoreCatalogShell>
    </CatalogSearchSessionProvider>
  );
}
