import type { ReactNode } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { getLoreIndexData } from '@/modules/catalog/lore/query';
import { LoreCatalogShell } from './LoreCatalogShell';

export async function LoreCatalogContent({
  children,
  version,
}: {
  children: ReactNode;
  version: VersionKey;
}) {
  const data = await getLoreIndexData(version);

  return (
    <LoreCatalogShell version={version} generatedAt={data.generatedAt} groups={data.groups}>
      {children}
    </LoreCatalogShell>
  );
}
