'use client';

import { useCallback, useSyncExternalStore } from 'react';

type CharacterPortraitLoadState = Readonly<{
  thumbnailUrl?: string;
  originalLoaded: boolean;
}>;

const EMPTY_PORTRAIT_LOAD_STATE: CharacterPortraitLoadState = {
  originalLoaded: false,
};

// Portrait URLs are content-addressed, so decoded resources stay valid for this page session.
const portraitLoadStates = new Map<string, CharacterPortraitLoadState>();
const portraitLoadListeners = new Map<string, Set<() => void>>();

function portraitLoadStateFor(url: string | undefined): CharacterPortraitLoadState {
  return url ? portraitLoadStates.get(url) ?? EMPTY_PORTRAIT_LOAD_STATE : EMPTY_PORTRAIT_LOAD_STATE;
}

function subscribeToPortraitLoadState(url: string | undefined, listener: () => void) {
  if (!url) return () => undefined;

  const listeners = portraitLoadListeners.get(url) ?? new Set();
  listeners.add(listener);
  portraitLoadListeners.set(url, listeners);

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) portraitLoadListeners.delete(url);
  };
}

function updatePortraitLoadState(
  url: string,
  update: (current: CharacterPortraitLoadState) => CharacterPortraitLoadState,
) {
  const current = portraitLoadStateFor(url);
  const next = update(current);
  if (next === current) return;

  portraitLoadStates.set(url, next);
  for (const listener of portraitLoadListeners.get(url) ?? []) {
    listener();
  }
}

function portraitLoadStateOnServer() {
  return EMPTY_PORTRAIT_LOAD_STATE;
}

export function useCharacterPortraitLoadState(originalUrl: string | undefined) {
  const subscribe = useCallback(
    (listener: () => void) => subscribeToPortraitLoadState(originalUrl, listener),
    [originalUrl],
  );
  const getSnapshot = useCallback(
    () => portraitLoadStateFor(originalUrl),
    [originalUrl],
  );

  return useSyncExternalStore(
    subscribe,
    getSnapshot,
    portraitLoadStateOnServer,
  );
}

export function rememberCharacterPortraitThumbnail(originalUrl: string, thumbnailUrl: string) {
  const normalizedUrl = thumbnailUrl.trim();
  if (!normalizedUrl) return;

  updatePortraitLoadState(originalUrl, (current) => (
    current.thumbnailUrl === normalizedUrl
      ? current
      : { ...current, thumbnailUrl: normalizedUrl }
  ));
}

export function rememberCharacterPortraitThumbnailFromImage(
  originalUrl: string,
  image: HTMLImageElement,
) {
  const currentSrc = image.currentSrc || image.src;
  if (!currentSrc) return;

  // Keep the exact browser-selected resource so every consumer reuses the
  // optimized thumbnail without asking Next.js to resolve the source again.
  rememberCharacterPortraitThumbnail(
    originalUrl,
    new URL(currentSrc, window.location.href).href,
  );
}

export function isCharacterPortraitThumbnailLoaded(url: string) {
  return Boolean(portraitLoadStateFor(url).thumbnailUrl);
}

export function markOriginalCharacterPortraitLoaded(url: string) {
  updatePortraitLoadState(url, (current) => (
    current.originalLoaded
      ? current
      : { ...current, originalLoaded: true }
  ));
}

export function isOriginalCharacterPortraitLoaded(url: string) {
  return portraitLoadStateFor(url).originalLoaded;
}

export function forgetOriginalCharacterPortraitLoaded(url: string) {
  updatePortraitLoadState(url, (current) => (
    current.originalLoaded
      ? { ...current, originalLoaded: false }
      : current
  ));
}
