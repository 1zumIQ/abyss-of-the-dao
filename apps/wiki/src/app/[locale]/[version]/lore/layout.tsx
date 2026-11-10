import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { chromeMessages } from '@/app/composition/chrome-messages';
import { requirePublishedVersion } from '@/platform/catalog';

export default async function LoreRoutesLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ version: string }>;
}) {
  const { version: rawVersion } = await params;
  // Above every Suspense boundary of the segment: the version rule, and on
  // published Datasets the request's catalog and the version's manifest, so
  // unusable bytes fail the response status instead of a streamed shell.
  const version = await requirePublishedVersion(rawVersion);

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
