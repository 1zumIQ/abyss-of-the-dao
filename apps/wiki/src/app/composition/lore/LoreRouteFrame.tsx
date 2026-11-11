import type { ReactNode } from 'react';
import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { chromeMessages } from '@/app/composition/chrome-messages';

/**
 * The Lore pages' header and main frame: a builtin version's, or the
 * Workshop Lore list's, which has no version.
 */
export function LoreRouteFrame({ version, children }: { version?: VersionKey; children: ReactNode }) {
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
