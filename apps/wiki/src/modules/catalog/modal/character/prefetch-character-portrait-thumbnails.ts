'use client';

import type {
  CharacterPortraits,
  PortraitAsset,
} from '@daoyuan/catalog/character/domain';
import {
  decodedImageHandoffFor,
  recordDecodedImageHandoff,
} from '@daoyuan/ui/image/handoff';
import { resolvePortraitPreviewImage } from './portrait-preview-image';

const pendingThumbnails = new Map<string, HTMLImageElement>();
const prefetchedThumbnails = new Set<string>();

function isSameBrowserResource(
  resourceUrl: string | undefined,
  expectedResourceUrl: string,
) {
  if (!resourceUrl) return false;

  return new URL(resourceUrl, window.location.href).href
    === new URL(expectedResourceUrl, window.location.href).href;
}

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
) {
  if (typeof window === 'undefined') return;
  const queue = Array.from(uniqueCharacterPortraits(portraits));
  let cancelled = false;
  let current: { resourceUrl: string; image: HTMLImageElement } | undefined;

  const startNextThumbnailPrefetch = () => {
    if (cancelled) return;

    let next: ReturnType<typeof resolvePortraitPreviewImage>;
    while (!next && queue.length > 0) {
      const candidate = queue.shift()!;
      const previewImage = resolvePortraitPreviewImage(candidate);
      if (!previewImage) continue;
      if (
        !isSameBrowserResource(
          decodedImageHandoffFor(previewImage.sourceUrl),
          previewImage.resourceUrl,
        )
        && !prefetchedThumbnails.has(previewImage.resourceUrl)
        && !pendingThumbnails.has(previewImage.resourceUrl)
      ) {
        next = previewImage;
      }
    }
    if (!next) return;

    const { sourceUrl, resourceUrl } = next;
    const image = new window.Image();
    const settle = (loaded: boolean) => {
      if (pendingThumbnails.get(resourceUrl) !== image) return;
      pendingThumbnails.delete(resourceUrl);
      current = undefined;
      if (loaded) prefetchedThumbnails.add(resourceUrl);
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
        if (pendingThumbnails.get(resourceUrl) !== image) return;
        recordDecodedImageHandoff(sourceUrl, image.currentSrc || image.src);
        settle(true);
      })();
    };
    image.onerror = () => settle(false);
    current = { resourceUrl, image };
    pendingThumbnails.set(resourceUrl, image);
    image.src = resourceUrl;
  };

  startNextThumbnailPrefetch();

  return () => {
    cancelled = true;
    queue.length = 0;
    if (!current) return;
    const { resourceUrl, image } = current;
    current = undefined;
    if (pendingThumbnails.get(resourceUrl) === image) pendingThumbnails.delete(resourceUrl);
    image.onload = null;
    image.onerror = null;
    image.src = '';
  };
}
