import type { VersionKey } from '@daoyuan/content/versioning';
import { LoreCatalogShell } from '@/features/lore/LoreCatalogShell';
import { LoreIndexPage } from '@/features/lore/LoreDirectoryPages';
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

  return (
    <CatalogSearchSessionProvider session={searchSession}>
      <LoreCatalogShell version={version} groups={data.groups}>
        <LoreIndexPage
          version={version}
          groups={data.groups}
        />
      </LoreCatalogShell>
    </CatalogSearchSessionProvider>
  );
}
