import type { ReactNode } from 'react';
import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { chromeMessages } from '@/app/composition/chrome-messages';

type LoreRouteFrameProps = {
  version?: VersionKey;
  children: ReactNode;
};

/**
 * Builtin and Workshop Lore use the same directory and its navigation controls.
 */
export function LoreRouteFrame({ version, children }: LoreRouteFrameProps) {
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
