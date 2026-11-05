'use client';

import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { HeaderLeading } from '@daoyuan/workshop-client/shell/HeaderActions';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import type { MouseEvent, ReactNode } from 'react';

import {
  sessionHistoryMarker,
} from '@daoyuan/workshop-client/browser/session-history';

interface ConsumerBackLinkProps {
  /** Fallback destination when this session has no preceding entry, including direct detail-page visits. */
  fallbackHref: Route;
  children: ReactNode;
}

/**
 * Return with router.back when session history exists, restoring directory scroll and filters without another
 * request. Direct visits or missing/unreadable history markers use ordinary client Link navigation with the
 * pinned session cache.
 */
export function ConsumerBackLink({
  fallbackHref,
  children,
}: ConsumerBackLinkProps) {
  const router = useRouter();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented
      || event.button !== 0
      || event.metaKey
      || event.ctrlKey
      || event.shiftKey
      || event.altKey
    ) return;
    const marker = sessionHistoryMarker(window.history.state);
    if (marker === null || marker.position <= 0) return;
    event.preventDefault();
    router.back();
  };
  return (
    <HeaderLeading><IntentPrefetchLink className="c-pub-back" href={fallbackHref} prefetchMode="full" onClick={onClick}>
      <span aria-hidden="true" className="c-pub-back__icon">←</span>
      {children}
    </IntentPrefetchLink></HeaderLeading>
  );
}
