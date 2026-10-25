import type { VersionKey } from '@daoyuan/content/versioning';
import { getLoreIndexData } from '@/modules/catalog/lore/query';
import { LoreCatalogShell } from './LoreCatalogShell';
import { LoreIndexPage } from './LoreDirectoryPages';

export async function LoreIndexRouteContent({
  version,
}: {
  version: VersionKey;
}) {
  const data = await getLoreIndexData(version);

  return (
    <LoreCatalogShell version={version} generatedAt={data.generatedAt} groups={data.groups}>
      <LoreIndexPage
        version={version}
        groups={data.groups}
      />
    </LoreCatalogShell>
  );
}
