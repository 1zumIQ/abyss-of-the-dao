'use client';

import {
  type MouseEventHandler,
  useEffect,
  useRef,
  useState,
} from 'react';

function routeIdentity(href: string): string {
  const url = new URL(href, window.location.href);
  return `${url.pathname}${url.search}`;
}

function readCursorFromPath(path: string): string | null {
  const url = new URL(path, window.location.href);
  return url.searchParams.get('cursor');
}

export interface RegistryPaginationFocusOptions {
  announcement: string;
  currentPath: string;
  ready: boolean;
  targetId: string;
  /** Advances keyset pagination through the client registry session. */
  onSelectPage: (cursor: string | null) => void;
}

/**
 * Hands keyboard and assistive-technology users to replacement keyset results.
 * A plain left click intercepts the annotated pagination anchor and advances
 * the page through the client registry session; the anchor itself stays a
 * complete navigation path for opening the client-owned results in a new tab.
 */
export function useRegistryPaginationFocus({
  announcement,
  currentPath,
  onSelectPage,
  ready,
  targetId,
}: RegistryPaginationFocusOptions): {
  liveMessage: string;
  onClickCapture: MouseEventHandler<HTMLElement>;
} {
  const [liveMessage, setLiveMessage] = useState('');
  const pendingPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (pendingPathRef.current !== currentPath) return;
    pendingPathRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      if (target instanceof HTMLElement) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start', behavior: 'auto' });
      }
      setLiveMessage(announcement);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [announcement, currentPath, ready, targetId]);

  const onClickCapture: MouseEventHandler<HTMLElement> = (event) => {
    const clicked = event.target;
    if (!(clicked instanceof Element)) return;
    const nextLink = clicked.closest('[data-registry-pagination-next], [data-registry-pagination]');
    if (!(nextLink instanceof HTMLAnchorElement)) return;
    if (
      event.defaultPrevented
      || event.button !== 0
      || event.metaKey
      || event.ctrlKey
      || event.shiftKey
      || event.altKey
    ) return;
    const cursor = readCursorFromPath(nextLink.href);
    event.preventDefault();
    pendingPathRef.current = routeIdentity(nextLink.href);
    onSelectPage(cursor);
  };

  return { liveMessage, onClickCapture };
}
