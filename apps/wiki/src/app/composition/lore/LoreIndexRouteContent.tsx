import type { VersionKey } from '@daoyuan/content/versioning';
import { LoreCatalogShell } from '@/features/lore/LoreCatalogShell';
import { LoreIndexPage } from '@/features/lore/LoreDirectoryPages';
import { builtinLoreSource } from '@/features/lore/lore-source';
import { loadCatalogSearchSession, wikiCatalog } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';

export async function LoreIndexRouteContent({
  version,
}: {
  version: VersionKey;
}) {
  const [data, searchSession] = await Promise.all([
    wikiCatalog.getLoreIndexData(version),
    loadCatalogSearchSession(version),
  ]);
  const source = builtinLoreSource(version);

  return (
    <CatalogSearchSessionProvider session={searchSession}>
      <LoreCatalogShell source={source} groups={data.groups}>
        <LoreIndexPage
          source={source}
          groups={data.groups}
        />
      </LoreCatalogShell>
    </CatalogSearchSessionProvider>
  );
}
