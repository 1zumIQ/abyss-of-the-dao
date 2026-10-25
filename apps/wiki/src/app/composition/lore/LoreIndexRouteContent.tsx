import type { VersionKey } from '@daoyuan/content/versioning';
import { LoreCatalogShell } from './LoreCatalogShell';
import { LoreIndexPage } from './LoreDirectoryPages';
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
