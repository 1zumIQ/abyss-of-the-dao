'use client';

import { track } from '@vercel/analytics';
import {
  Analytics,
  type BeforeSend,
  type BeforeSendEvent,
} from '@vercel/analytics/next';
import { useMemo } from 'react';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

export const MODAL_OPEN_SAMPLE_RATE = 0.1;

type VercelWikiAnalyticsDependencies = {
  random?: () => number;
  trackModalOpen?: (kind: WikiEntryKind) => void;
};

const MODAL_PAGEVIEW_PATTERNS: ReadonlyArray<{
  kind: WikiEntryKind;
  pattern: RegExp;
}> = [
  { kind: 'character', pattern: /^\/modal\/v\d+\/characters\/[^/]+\/?$/u },
  { kind: 'lore', pattern: /^\/modal\/v\d+\/lore\/[^/]+\/[^/]+\/?$/u },
  { kind: 'character', pattern: /^\/v\d+\/modal\/v\d+\/characters\/[^/]+\/?$/u },
  { kind: 'lore', pattern: /^\/v\d+\/modal\/v\d+\/lore\/[^/]+\/[^/]+\/?$/u },
  { kind: 'character', pattern: /^\/changelog\/\(\.\.\)v\d+\/characters\/[^/]+\/?$/u },
  { kind: 'lore', pattern: /^\/changelog\/\(\.\.\)v\d+\/lore\/[^/]+\/[^/]+\/?$/u },
];

function modalKindFromUrl(url: string): WikiEntryKind | undefined {
  let pathname: string;
  try {
    pathname = new URL(url, 'https://daoyuan.invalid').pathname;
  } catch {
    return undefined;
  }
  if (pathname === '/embed' || pathname.startsWith('/embed/')) {
    return undefined;
  }
  return MODAL_PAGEVIEW_PATTERNS.find(({ pattern }) => (
    pattern.test(pathname)
  ))?.kind;
}

export function createVercelWikiAnalyticsBeforeSend({
  random = Math.random,
  trackModalOpen = () => undefined,
}: VercelWikiAnalyticsDependencies = {}): BeforeSend {
  return (event: BeforeSendEvent) => {
    if (event.type !== 'pageview') return event;

    const modalKind = modalKindFromUrl(event.url);
    if (!modalKind) return event;

    if (random() < MODAL_OPEN_SAMPLE_RATE) {
      trackModalOpen(modalKind);
    }
    return null;
  };
}

function trackSampledModalOpen(kind: WikiEntryKind): void {
  track('modal_open_sampled', {
    kind,
    sample_rate: MODAL_OPEN_SAMPLE_RATE,
  });
}

export function VercelWikiAnalytics() {
  const beforeSend = useMemo(() => createVercelWikiAnalyticsBeforeSend({
    trackModalOpen: trackSampledModalOpen,
  }), []);

  return <Analytics beforeSend={beforeSend} />;
}
