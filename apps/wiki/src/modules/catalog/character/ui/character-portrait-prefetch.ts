'use client';

import type { CharacterPortraits } from '@daoyuan/catalog/character/domain';
import {
  isOriginalCharacterPortraitLoaded,
  markOriginalCharacterPortraitLoaded,
} from './character-portrait-load-state';

const pendingPortraits = new Map<string, HTMLImageElement>();

function characterPortraitUrls(portraits: CharacterPortraits) {
  const urls = new Set<string>();

  for (const group of [portraits.default, portraits.female, portraits.special]) {
    for (const portrait of group) {
      const url = portrait.url.trim();
      if (url) urls.add(url);
    }
  }

  return urls;
}

function settlePortraitPrefetch(url: string, image: HTMLImageElement, loaded: boolean) {
  if (pendingPortraits.get(url) !== image) return;

  pendingPortraits.delete(url);
  if (loaded) markOriginalCharacterPortraitLoaded(url);
}

export function prefetchCharacterPortraitOriginals(portraits: CharacterPortraits) {
  if (typeof window === 'undefined') return;

  for (const url of characterPortraitUrls(portraits)) {
    if (isOriginalCharacterPortraitLoaded(url) || pendingPortraits.has(url)) continue;

    const image = new window.Image();
    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.onload = () => settlePortraitPrefetch(url, image, true);
    image.onerror = () => settlePortraitPrefetch(url, image, false);
    pendingPortraits.set(url, image);
    image.src = url;
  }
}
