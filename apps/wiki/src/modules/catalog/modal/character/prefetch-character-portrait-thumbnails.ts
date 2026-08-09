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

function settleThumbnailPrefetch(
  url: string,
  image: HTMLImageElement,
  loaded: boolean,
) {
  if (pendingThumbnails.get(url) !== image) return;

  pendingThumbnails.delete(url);
  if (loaded) prefetchedThumbnails.add(url);
}

async function settleLoadedThumbnail(url: string, image: HTMLImageElement) {
  if (typeof image.decode === 'function') {
    try {
      await image.decode();
    } catch {
      // A loaded thumbnail remains cacheable when eager decode is unavailable.
    }
  }
  settleThumbnailPrefetch(url, image, true);
  recordDecodedImageHandoff(url, image.currentSrc || image.src);
}

export function prefetchCharacterPortraitThumbnails(
  portraits: CharacterPortraits,
  activeOriginalUrl?: string,
) {
  if (typeof window === 'undefined') return;
  const activeUrl = activeOriginalUrl?.trim();

  for (const portrait of uniqueCharacterPortraits(portraits)) {
    const url = portrait.url.trim();
    if (
      url === activeUrl
      || decodedImageHandoffFor(url)
      || prefetchedThumbnails.has(url)
      || pendingThumbnails.has(url)
    ) {
      continue;
    }

    const dimensions = progressiveImageThumbnailDimensions(portrait);
    if (!dimensions) continue;

    const image = new window.Image();
    const request = getImageRequest({ src: url, ...dimensions });
    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.onload = () => {
      void settleLoadedThumbnail(url, image);
    };
    image.onerror = () => settleThumbnailPrefetch(url, image, false);
    pendingThumbnails.set(url, image);
    image.src = request.src;
  }
}
