'use client';

import type {
  CharacterPortraits,
  PortraitAsset,
} from '@daoyuan/catalog/character/domain';
import {
  getImageRequest,
  progressiveImageThumbnailDimensions,
} from '@/platform/image/client';
import {
  decodedImageHandoffFor,
  recordDecodedImageHandoff,
} from '@daoyuan/ui/image/handoff';

const pendingThumbnails = new Map<string, HTMLImageElement>();
const prefetchedThumbnails = new Set<string>();

function uniqueCharacterPortraits(portraits: CharacterPortraits) {
  const uniquePortraits = new Map<string, PortraitAsset>();

  for (const group of [portraits.default, portraits.female, portraits.special]) {
    for (const portrait of group) {
      const url = portrait.url.trim();
      if (url && !uniquePortraits.has(url)) uniquePortraits.set(url, portrait);
    }
  }

  return uniquePortraits.values();
}

export function prefetchCharacterPortraitThumbnails(
  portraits: CharacterPortraits,
  activeOriginalUrl?: string,
) {
  if (typeof window === 'undefined') return;
  const activeUrl = activeOriginalUrl?.trim();
  const queue = Array.from(uniqueCharacterPortraits(portraits));
  let cancelled = false;
  let current: { url: string; image: HTMLImageElement } | undefined;

  const startNextThumbnailPrefetch = () => {
    if (cancelled) return;

    let next: PortraitAsset | undefined;
    while (!next && queue.length > 0) {
      const candidate = queue.shift()!;
      const candidateUrl = candidate.url.trim();
      if (
        candidateUrl !== activeUrl
        && !decodedImageHandoffFor(candidateUrl)
        && !prefetchedThumbnails.has(candidateUrl)
        && !pendingThumbnails.has(candidateUrl)
        && progressiveImageThumbnailDimensions(candidate)
      ) {
        next = candidate;
      }
    }
    if (!next) return;

    const url = next.url.trim();
    const dimensions = progressiveImageThumbnailDimensions(next)!;
    const image = new window.Image();
    const request = getImageRequest({ src: url, ...dimensions });
    const settle = (loaded: boolean) => {
      if (pendingThumbnails.get(url) !== image) return;
      pendingThumbnails.delete(url);
      current = undefined;
      if (loaded) prefetchedThumbnails.add(url);
      queueMicrotask(startNextThumbnailPrefetch);
    };

    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.onload = () => {
      void (async () => {
        if (typeof image.decode === 'function') {
          try {
            await image.decode();
          } catch {
            // A loaded thumbnail remains cacheable when eager decode is unavailable.
          }
        }
        if (pendingThumbnails.get(url) !== image) return;
        recordDecodedImageHandoff(url, image.currentSrc || image.src);
        settle(true);
      })();
    };
    image.onerror = () => settle(false);
    current = { url, image };
    pendingThumbnails.set(url, image);
    image.src = request.src;
  };

  startNextThumbnailPrefetch();

  return () => {
    cancelled = true;
    queue.length = 0;
    if (!current) return;
    const { url, image } = current;
    current = undefined;
    if (pendingThumbnails.get(url) === image) pendingThumbnails.delete(url);
    image.onload = null;
    image.onerror = null;
    image.src = '';
  };
}
