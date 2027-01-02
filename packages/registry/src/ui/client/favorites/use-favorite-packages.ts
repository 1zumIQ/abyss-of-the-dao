'use client';

import { useSyncExternalStore } from 'react';

import {
  FAVORITE_PACKAGES_STORAGE_KEY,
  decodeStoredFavoritePackages,
  encodeFavoritePackages,
} from '@daoyuan/registry/domain/favorite-packages';
import type { registryMessages } from '@daoyuan/registry/messages';

/**
 * `loading` until the client reads storage (the server and hydration render
 * have no favorites); `unavailable` when the browser refuses storage access;
 * `unreadable` when stored bytes are malformed or from a newer release.
 */
export type FavoritePackagesStatus = 'loading' | 'ready' | 'unavailable' | 'unreadable';

export type FavoritePackages = Readonly<{
  status: FavoritePackagesStatus;
  packageIds: ReadonlySet<string>;
}>;

const NO_PACKAGES: ReadonlySet<string> = new Set();
const LOADING: FavoritePackages = Object.freeze({ status: 'loading', packageIds: NO_PACKAGES });
const UNAVAILABLE: FavoritePackages = Object.freeze({ status: 'unavailable', packageIds: NO_PACKAGES });
const UNREADABLE: FavoritePackages = Object.freeze({ status: 'unreadable', packageIds: NO_PACKAGES });

const listeners = new Set<() => void>();
let snapshotRaw: string | null | undefined;
let snapshot: FavoritePackages | null = null;

/** The stored bytes, `null` when absent, or `undefined` when storage is inaccessible. */
function readRaw(): string | null | undefined {
  try {
    return window.localStorage.getItem(FAVORITE_PACKAGES_STORAGE_KEY);
  } catch {
    // The browser refuses its storage here; the favorite button says so and stays off.
    return undefined;
  }
}

function project(raw: string | null | undefined): FavoritePackages {
  if (raw === undefined) return UNAVAILABLE;
  const stored = decodeStoredFavoritePackages(raw);
  return stored.readable
    ? Object.freeze({ status: 'ready', packageIds: new Set(stored.packageIds) })
    : UNREADABLE;
}

/** Storage is the source of truth, so other tabs' writes are read on the next render. */
function getSnapshot(): FavoritePackages {
  const raw = readRaw();
  if (snapshot === null || raw !== snapshotRaw) {
    snapshotRaw = raw;
    snapshot = project(raw);
  }
  return snapshot;
}

function getServerSnapshot(): FavoritePackages {
  return LOADING;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === FAVORITE_PACKAGES_STORAGE_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Adds or removes one package against the bytes currently stored, so a write
 * from another tab is never lost. Returns false when nothing could be saved:
 * storage is inaccessible or full, or its bytes are unreadable and preserved.
 */
export function setFavoritePackage(packageId: string, favorite: boolean): boolean {
  const raw = readRaw();
  if (raw === undefined) return false;
  const stored = decodeStoredFavoritePackages(raw);
  if (!stored.readable) return false;
  const current = stored.packageIds.includes(packageId);
  if (current === favorite) return true;
  const next = favorite
    ? [...stored.packageIds, packageId]
    : stored.packageIds.filter((id) => id !== packageId);
  try {
    window.localStorage.setItem(FAVORITE_PACKAGES_STORAGE_KEY, encodeFavoritePackages(next));
  } catch {
    // Storage is full or refused; the caller tells the user the favorite was not saved.
    return false;
  }
  for (const listener of [...listeners]) listener();
  return true;
}

/** The browser's favorited packages; shared by every subscriber and kept in step across tabs. */
export function useFavoritePackages(): FavoritePackages {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Whether one package is favorited; a component rerenders only when its own answer changes. */
export function useIsFavoritePackage(packageId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => getSnapshot().packageIds.has(packageId),
    () => false,
  );
}

/** Why this browser keeps no favorites, or null while it can. Favorites never reach a server. */
export function favoritesBlockedMessage(
  status: FavoritePackagesStatus,
): Extract<keyof typeof registryMessages.en, 'saved_favorites_in_this_browser_could_not_be_read' | 'favorites_need_browser_storage_which_is_unavailable_here'> | null {
  if (status === 'unreadable') return 'saved_favorites_in_this_browser_could_not_be_read';
  return status === 'unavailable' ? 'favorites_need_browser_storage_which_is_unavailable_here' : null;
}

export function useFavoritePackagesStatus(): FavoritePackagesStatus {
  return useSyncExternalStore(subscribe, () => getSnapshot().status, () => LOADING.status);
}
