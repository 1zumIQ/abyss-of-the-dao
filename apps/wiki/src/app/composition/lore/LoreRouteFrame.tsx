import type { ReactNode } from 'react';
import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { chromeMessages } from '@/app/composition/chrome-messages';

type LoreRouteFrameProps = {
  children: ReactNode;
} & (
  | { version?: VersionKey; breadcrumbs?: never }
  /** A Workshop Lore entry, outside builtin versions, names its own breadcrumbs. */
  | { version?: never; breadcrumbs: readonly Readonly<{ label: string; href?: string }>[] }
);

/**
 * The Lore pages' header and main frame: a builtin version's, the Workshop
 * Lore list's, which has no version, or a Workshop Lore entry's.
 */
export function LoreRouteFrame({ version, breadcrumbs, children }: LoreRouteFrameProps) {
  const main = (
    <main className="l-app-shell c-character-detail c-lore-page" aria-labelledby="lore-main-label">
      <span id="lore-main-label" className="sr-only">
        <LocalizedMessage message={selectMessage(chromeMessages, 'lore')} />
      </span>
      <div className="c-character-detail__stage">
        {children}
      </div>
    </main>
  );
  return breadcrumbs
    ? <WikiRouteHeader section="workshop" breadcrumbs={breadcrumbs}>{main}</WikiRouteHeader>
    : <WikiRouteHeader version={version} section="lore">{main}</WikiRouteHeader>;
}
