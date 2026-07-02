'use client';

import { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { VersionKey } from '../config/versions';
import { mergeImportedFavoriteLists } from '../domain/preferenceMigration';
import {
  DEFAULT_VERSION_COOKIE_NAME,
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
  buildDefaultVersionCookie,
  readCookieValue,
  sanitizeFavoriteList,
  sanitizeStoredVersion,
  writeDefaultVersionCookie,
} from '../domain/preferences';
import { useLocalStorageState } from '../hooks/useLocalStorage';

type ImportedPreferences = {
  favorites: string[];
  defaultVersion?: VersionKey;
};

type ImportedPreferencesResult = {
  ok: true;
  favoriteCount: number;
  defaultVersionImported: boolean;
} | {
  ok: false;
  error: string;
};

type UserPreferencesContextValue = {
  favoriteNames: Set<string>;
  favoriteList: string[];
  defaultVersion: VersionKey;
  isFavoriteListHydrated: boolean;
  isVersionHydrated: boolean;
  setDefaultVersion: (version: VersionKey) => void;
  toggleFavorite: (name: string) => void;
  mergeImportedPreferences: (preferences: ImportedPreferences) => ImportedPreferencesResult;
};

const UserPreferencesContext = createContext<UserPreferencesContextValue | null>(null);

function hasSameStringItems(value: unknown, expected: string[]): value is string[] {
  return Array.isArray(value)
    && value.length === expected.length
    && value.every((item, index) => typeof item === 'string' && item === expected[index]);
}

function restoreLocalStorageValue(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Best effort rollback only.
  }
}

function restoreDefaultVersionCookie(value: string | undefined): void {
  if (typeof document === 'undefined') return;
  if (value) {
    document.cookie = buildDefaultVersionCookie(value as VersionKey);
  } else {
    document.cookie = `${DEFAULT_VERSION_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
  }
}

export function UserPreferencesProvider({
  children,
  initialVersion,
}: {
  children: ReactNode;
  initialVersion: VersionKey;
}) {
  const [storedFavoriteList, setStoredFavoriteList, isFavoriteListHydrated] = useLocalStorageState<unknown>(FAVORITES_STORAGE_KEY, []);
  const [storedVersion, setStoredVersion, isVersionHydrated] = useLocalStorageState<unknown>(VERSION_STORAGE_KEY, initialVersion);
  const favoriteList = useMemo(() => sanitizeFavoriteList(storedFavoriteList), [storedFavoriteList]);
  const favoriteNames = useMemo(() => new Set(favoriteList), [favoriteList]);
  const defaultVersion = sanitizeStoredVersion(storedVersion, initialVersion);

  useEffect(() => {
    if (!hasSameStringItems(storedFavoriteList, favoriteList)) {
      setStoredFavoriteList(favoriteList);
    }
  }, [favoriteList, setStoredFavoriteList, storedFavoriteList]);

  useEffect(() => {
    if (storedVersion !== defaultVersion) {
      setStoredVersion(defaultVersion);
    }
  }, [defaultVersion, setStoredVersion, storedVersion]);

  useEffect(() => {
    writeDefaultVersionCookie(defaultVersion);
  }, [defaultVersion]);

  const mergeImportedPreferences = useCallback((preferences: ImportedPreferences): ImportedPreferencesResult => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return { ok: false, error: '当前环境无法保存迁移数据。' };
    }

    const nextFavoriteList = mergeImportedFavoriteLists(preferences.favorites, favoriteList);
    const nextFavoriteListRaw = JSON.stringify(nextFavoriteList);
    const previousFavoriteListRaw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    const previousVersionRaw = window.localStorage.getItem(VERSION_STORAGE_KEY);
    const previousDefaultVersionCookie = readCookieValue(DEFAULT_VERSION_COOKIE_NAME);

    try {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, nextFavoriteListRaw);
      if (window.localStorage.getItem(FAVORITES_STORAGE_KEY) !== nextFavoriteListRaw) {
        throw new Error('Favorite persistence verification failed.');
      }

      if (preferences.defaultVersion) {
        const nextVersionRaw = JSON.stringify(preferences.defaultVersion);
        window.localStorage.setItem(VERSION_STORAGE_KEY, nextVersionRaw);
        if (window.localStorage.getItem(VERSION_STORAGE_KEY) !== nextVersionRaw) {
          throw new Error('Version persistence verification failed.');
        }

        writeDefaultVersionCookie(preferences.defaultVersion);
        if (readCookieValue(DEFAULT_VERSION_COOKIE_NAME) !== preferences.defaultVersion) {
          throw new Error('Version cookie verification failed.');
        }
      }
    } catch {
      restoreLocalStorageValue(FAVORITES_STORAGE_KEY, previousFavoriteListRaw);
      restoreLocalStorageValue(VERSION_STORAGE_KEY, previousVersionRaw);
      restoreDefaultVersionCookie(previousDefaultVersionCookie);

      return { ok: false, error: '浏览器没有保存迁移数据，请重试或使用手动迁移码。' };
    }

    setStoredFavoriteList(nextFavoriteList);
    if (preferences.defaultVersion) {
      setStoredVersion(preferences.defaultVersion);
    }

    return {
      ok: true,
      favoriteCount: preferences.favorites.length,
      defaultVersionImported: Boolean(preferences.defaultVersion),
    };
  }, [favoriteList, setStoredFavoriteList, setStoredVersion]);

  const value = useMemo<UserPreferencesContextValue>(() => ({
    favoriteNames,
    favoriteList,
    defaultVersion,
    isFavoriteListHydrated,
    isVersionHydrated,
    setDefaultVersion: setStoredVersion,
    toggleFavorite(name: string) {
      setStoredFavoriteList(favoriteNames.has(name)
        ? favoriteList.filter((item) => item !== name)
        : [...favoriteList, name]);
    },
    mergeImportedPreferences,
  }), [
    defaultVersion,
    favoriteList,
    favoriteNames,
    isFavoriteListHydrated,
    isVersionHydrated,
    mergeImportedPreferences,
    setStoredFavoriteList,
    setStoredVersion,
  ]);

  return (
    <UserPreferencesContext value={value}>
      {children}
    </UserPreferencesContext>
  );
}

export function useUserPreferences(): UserPreferencesContextValue {
  const value = useContext(UserPreferencesContext);
  if (!value) {
    throw new Error('useUserPreferences must be used within UserPreferencesProvider');
  }
  return value;
}
