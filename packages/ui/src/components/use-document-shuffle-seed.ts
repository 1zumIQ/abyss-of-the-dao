'use client';

import { useSyncExternalStore } from 'react';

import { getOrCreateDocumentShuffleSeed } from '@daoyuan/ui/stable-random';

function createShuffleSeed(): number {
  const seed = new Uint32Array(1);
  window.crypto.getRandomValues(seed);
  return seed[0] ?? 0;
}

function subscribeToShuffleSeed(): () => void {
  return () => undefined;
}

function getShuffleSeedSnapshot(): number | null {
  return typeof document === 'undefined'
    ? null
    : getOrCreateDocumentShuffleSeed(document, createShuffleSeed);
}

/** The server cannot know this document's seed, and must not render an order
 * the client would immediately replace. */
function getServerShuffleSeedSnapshot(): null {
  return null;
}

/**
 * The stable-random seed of the current document, shared by every surface that
 * orders content differently on each visit. A null seed means "not hydrated
 * yet"; each caller decides what to show before that, rather than deriving a
 * score from a placeholder seed.
 */
export function useDocumentShuffleSeed(): number | null {
  return useSyncExternalStore(
    subscribeToShuffleSeed,
    getShuffleSeedSnapshot,
    getServerShuffleSeedSnapshot,
  );
}
