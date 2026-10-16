import { notFound } from 'next/navigation';
import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { chromeMessages } from '@/app/composition/chrome-messages';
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
      <main className="l-app-shell c-character-detail c-lore-page" aria-labelledby="lore-main-label">
        <span id="lore-main-label" className="sr-only">
          <LocalizedMessage message={selectMessage(chromeMessages, 'lore')} />
        </span>
        <div className="c-character-detail__stage">
          {children}
        </div>
      </main>
    </WikiRouteHeader>
  );
}
