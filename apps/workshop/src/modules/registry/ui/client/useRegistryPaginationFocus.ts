'use client';

import {
  type MouseEventHandler,
  useEffect,
  useState,
} from 'react';
import { z } from 'zod';

const PAGINATION_FOCUS_STORAGE_KEY = 'daoyuan.workshop.pagination-focus';
const paginationFocusPathSchema = z.string().max(4_096).nullable();

function routeIdentity(href: string): string {
  const url = new URL(href, window.location.href);
  return `${url.pathname}${url.search}`;
}

export interface RegistryPaginationFocusOptions {
  announcement: string;
  currentPath: string;
  ready: boolean;
  targetId: string;
}

/**
 * Hands keyboard and assistive-technology users to replacement keyset results.
 * Storage is best-effort: the SSR link remains the complete navigation path.
 */
export function useRegistryPaginationFocus({
  announcement,
  currentPath,
  ready,
  targetId,
}: RegistryPaginationFocusOptions): {
  liveMessage: string;
  onClickCapture: MouseEventHandler<HTMLElement>;
} {
  const [liveMessage, setLiveMessage] = useState('');

  useEffect(() => {
    if (!ready) return;
    let expectedPath: string | null = null;
    try {
      expectedPath = paginationFocusPathSchema.parse(
        window.sessionStorage.getItem(PAGINATION_FOCUS_STORAGE_KEY),
      );
    } catch {
      return;
    }
    if (expectedPath !== currentPath) return;
    window.sessionStorage.removeItem(PAGINATION_FOCUS_STORAGE_KEY);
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
    const nextLink = clicked.closest('[data-registry-pagination-next]');
    if (!(nextLink instanceof HTMLAnchorElement)) return;
    try {
      window.sessionStorage.setItem(
        PAGINATION_FOCUS_STORAGE_KEY,
        routeIdentity(nextLink.href),
      );
    } catch {
      // Navigation remains fully functional when storage is unavailable.
    }
  };

  return { liveMessage, onClickCapture };
}
