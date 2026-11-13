'use client';

import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { returnToEarlierEntry } from '@daoyuan/workshop-client/browser/return-navigation';
import { HeaderLeading } from '@daoyuan/workshop-client/shell/HeaderActions';
import type { Route } from 'next';
import type { ReactNode } from 'react';

interface ConsumerBackLinkProps {
  /** The page this link returns to; its earlier session entry is reused when one exists. */
  fallbackHref: Route;
  children: ReactNode;
}

/**
 * Header "Back" link of public pages. It returns to the destination's existing session entry, keeping the
 * directory's sort, filters and scroll, and otherwise navigates to the href with the pinned session cache.
 */
export function ConsumerBackLink({
  fallbackHref,
  children,
}: ConsumerBackLinkProps) {
  return (
    <HeaderLeading><IntentPrefetchLink
      className="c-pub-back"
      href={fallbackHref}
      prefetchMode="full"
      onClick={(event) => { returnToEarlierEntry(event, fallbackHref); }}
    >
      <span aria-hidden="true" className="c-pub-back__icon">←</span>
      {children}
    </IntentPrefetchLink></HeaderLeading>
  );
}
