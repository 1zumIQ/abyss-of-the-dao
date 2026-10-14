import { notFound } from 'next/navigation';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning';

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

  return (
    <WikiRouteHeader version={version} section="lore">
      <main className="l-app-shell c-character-detail c-lore-page" aria-label="Lore">
        <div className="c-character-detail__stage">
          {children}
        </div>
      </main>
    </WikiRouteHeader>
  );
}
