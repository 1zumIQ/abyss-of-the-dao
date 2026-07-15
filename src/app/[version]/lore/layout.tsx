import { notFound } from 'next/navigation';
import { LoreCatalogShell } from '@/app/composition/lore/LoreCatalogShell';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { normalizeVersionKey } from '@/modules/catalog/versioning';
import { getLoreIndexData } from '@/modules/catalog/lore/query';

export default async function LoreRoutesLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ version: string }>;
}) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await getLoreIndexData(version);

  return (
    <>
      <WikiRouteHeader version={version} section="lore" />
      <main className="l-app-shell c-character-detail c-lore-page" aria-label="设定集">
        <div className="c-character-detail__stage">
          <LoreCatalogShell version={version} groups={data.groups}>
            {children}
          </LoreCatalogShell>
        </div>
      </main>
    </>
  );
}
