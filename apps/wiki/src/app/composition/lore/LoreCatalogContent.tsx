import type { ReactNode } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { LoreCatalogShell } from '@daoyuan/catalog-lore/views/LoreCatalogShell';
import { wikiCatalog } from '@/platform/catalog';

export async function LoreCatalogContent({
  children,
  version,
}: {
  children: ReactNode;
  version: VersionKey;
}) {
  const data = await wikiCatalog.getLoreIndexData(version);

  return (
    <LoreCatalogShell version={version} generatedAt={data.generatedAt} groups={data.groups}>
      {children}
    </LoreCatalogShell>
  );
}
