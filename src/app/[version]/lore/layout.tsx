import { notFound } from 'next/navigation';
import { LoreCatalogShell } from '../../../components/LoreCatalogShell';
import { WikiRouteHeader } from '../../../components/WikiRouteHeader';
import { normalizeVersionKey } from '@/modules/catalog/versioning';
import { getLoreIndexRouteData } from '../../../server/lore-data';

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

  const data = await getLoreIndexRouteData(version);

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
