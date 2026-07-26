import type { ReactNode } from 'react';
import type { LoreIndexData } from '@daoyuan/catalog/lore/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { getLoreIndexData } from '@/modules/catalog/lore/query';
import { LoreCatalogShell } from './LoreCatalogShell';

export function LoreCatalogView({
  children,
  data,
  version,
}: {
  children: ReactNode;
  data: Pick<LoreIndexData, 'generatedAt' | 'groups'> & Readonly<{
    searchIndexRevision: string;
  }>;
  version: VersionKey;
}) {
  return (
    <LoreCatalogShell
      version={version}
      generatedAt={data.generatedAt}
      searchIndexRevision={data.searchIndexRevision}
      groups={data.groups}
    >
      {children}
    </LoreCatalogShell>
  );
}

export async function LoreCatalogContent({
  children,
  version,
}: {
  children: ReactNode;
  version: VersionKey;
}) {
  const data = await getLoreIndexData(version);

  return (
    <LoreCatalogView version={version} data={data}>
      {children}
    </LoreCatalogView>
  );
}
