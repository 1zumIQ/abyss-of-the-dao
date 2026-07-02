import { notFound } from 'next/navigation';
import { LoreDirectory } from '../../../components/LoreDirectory';
import { WikiRouteHeader } from '../../../components/WikiRouteHeader';
import { normalizeVersionKey } from '../../../config/versions';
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
          <article className="c-character-detail__shell c-lore-page__shell">
            <LoreDirectory version={version} groups={data.groups} />
            <section className="c-character-detail__reader-panel c-lore-page__reader">
              {children}
            </section>
          </article>
        </div>
      </main>
    </>
  );
}
