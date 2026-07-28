'use client';

import { useCallback, useSyncExternalStore } from 'react';
import type { WikiPortraitSource } from '@/modules/catalog/character/contracts';

// Portrait URLs are content-addressed, so successful loads stay valid for this page session.
const loadedOriginalPortraitUrls = new Set<string>();
const originalPortraitListeners = new Set<() => void>();

function emitOriginalPortraitChange() {
  for (const listener of originalPortraitListeners) {
    listener();
  }
}

function subscribeToOriginalPortraits(listener: () => void) {
  originalPortraitListeners.add(listener);
  return () => {
    originalPortraitListeners.delete(listener);
  };
}

function originalPortraitNotLoadedOnServer() {
  return false;
}

export function characterPortraitBlurDataURLFor(
  portrait: WikiPortraitSource | undefined,
  delivery: 'thumbnail' | 'original',
) {
  if (!portrait) return undefined;
  const blurDataURL = portrait.blurDataURL?.trim();
  if (!blurDataURL) return undefined;
  if (delivery === 'original' && loadedOriginalPortraitUrls.has(portrait.url)) return undefined;
  return blurDataURL;
}

export function useOriginalCharacterPortraitBlurDataURL(
  portrait: WikiPortraitSource | undefined,
) {
  const originalUrl = portrait?.url;
  const getSnapshot = useCallback(
    () => Boolean(originalUrl && loadedOriginalPortraitUrls.has(originalUrl)),
    [originalUrl],
  );
  useSyncExternalStore(
    subscribeToOriginalPortraits,
    getSnapshot,
    originalPortraitNotLoadedOnServer,
  );

  return characterPortraitBlurDataURLFor(portrait, 'original');
}

export function markOriginalCharacterPortraitLoaded(url: string) {
  if (loadedOriginalPortraitUrls.has(url)) return;
  loadedOriginalPortraitUrls.add(url);
  emitOriginalPortraitChange();
}

export function forgetOriginalCharacterPortraitLoaded(url: string) {
  if (!loadedOriginalPortraitUrls.delete(url)) return;
  emitOriginalPortraitChange();
}
