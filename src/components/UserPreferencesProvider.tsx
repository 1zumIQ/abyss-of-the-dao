'use client';

import { createContext, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { VersionKey } from '../config/versions';
import {
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
  sanitizeFavoriteList,
  sanitizeStoredVersion,
} from '../domain/preferences';
import { useLocalStorageState } from '../hooks/useLocalStorage';

type UserPreferencesContextValue = {
  favoriteNames: Set<string>;
  favoriteList: string[];
  defaultVersion: VersionKey;
  setDefaultVersion: (version: VersionKey) => void;
  toggleFavorite: (name: string) => void;
};

const UserPreferencesContext = createContext<UserPreferencesContextValue | null>(null);

function hasSameStringItems(value: unknown, expected: string[]): value is string[] {
  return Array.isArray(value)
    && value.length === expected.length
    && value.every((item, index) => typeof item === 'string' && item === expected[index]);
}

export function UserPreferencesProvider({
  children,
  initialVersion,
}: {
  children: ReactNode;
  initialVersion: VersionKey;
}) {
  const [storedFavoriteList, setStoredFavoriteList] = useLocalStorageState<unknown>(FAVORITES_STORAGE_KEY, []);
  const [storedVersion, setStoredVersion] = useLocalStorageState<unknown>(VERSION_STORAGE_KEY, initialVersion);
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

  const value = useMemo<UserPreferencesContextValue>(() => ({
    favoriteNames,
    favoriteList,
    defaultVersion,
    setDefaultVersion: setStoredVersion,
    toggleFavorite(name: string) {
      setStoredFavoriteList(favoriteNames.has(name)
        ? favoriteList.filter((item) => item !== name)
        : [...favoriteList, name]);
    },
  }), [defaultVersion, favoriteList, favoriteNames, setStoredFavoriteList, setStoredVersion]);

  return (
    <UserPreferencesContext.Provider value={value}>
      {children}
    </UserPreferencesContext.Provider>
  );
}

export function useUserPreferences(): UserPreferencesContextValue {
  const value = useContext(UserPreferencesContext);
  if (!value) {
    throw new Error('useUserPreferences must be used within UserPreferencesProvider');
  }
  return value;
}
