import type { VersionKey } from '@daoyuan/content/versioning';
import { LoreCatalogShell } from '@daoyuan/catalog-lore/views/LoreCatalogShell';
import { LoreIndexPage } from '@daoyuan/catalog-lore/views/LoreDirectoryPages';
import { wikiCatalog } from '@/platform/catalog';

export async function LoreIndexRouteContent({
  version,
}: {
  version: VersionKey;
}) {
  const data = await wikiCatalog.getLoreIndexData(version);

  return (
    <LoreCatalogShell version={version} generatedAt={data.generatedAt} groups={data.groups}>
      <LoreIndexPage
        version={version}
        groups={data.groups}
      />
    </LoreCatalogShell>
  );
}
