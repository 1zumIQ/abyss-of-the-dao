import type { VersionKey } from '@daoyuan/catalog/versioning';
import { getLoreIndexData } from '@/modules/catalog/lore/query';
import { LoreCatalogView } from './LoreCatalogContent';
import { LoreIndexPage } from './LoreDirectoryPages';

export async function LoreIndexRouteContent({
  version,
}: {
  version: VersionKey;
}) {
  const data = await getLoreIndexData(version);

  return (
    <LoreCatalogView version={version} data={data}>
      <LoreIndexPage
        version={version}
        groups={data.groups}
      />
    </LoreCatalogView>
  );
}
