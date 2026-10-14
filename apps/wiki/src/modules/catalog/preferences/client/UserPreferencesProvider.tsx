'use client';
import { messages } from './messages';

import { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { VersionKey } from '@daoyuan/catalog/versioning/policy';
import { mergeImportedFavoriteLists } from '@/modules/catalog/preferences/migration';
import {
  DEFAULT_IMAGE_PREFERENCES,
  DEFAULT_PORTRAIT_PREFERENCES,
  DEFAULT_VERSION_COOKIE_NAME,
  DEFAULT_PORTRAIT_COOKIE_NAME,
  FAVORITES_STORAGE_KEY,
  IMAGE_PREFERENCES_STORAGE_KEY,
  PORTRAIT_STORAGE_KEY,
  VERSION_STORAGE_KEY,
  buildDefaultVersionCookie,
  readCookieValue,
  sanitizeFavoriteList,
  sanitizeStoredVersion,
  writeDefaultPortraitCookie,
  writeDefaultVersionCookie,
  encodeFavoriteListPreference,
  encodeVersionPreference,
  favoriteListStorageCodec,
  imagePreferencesStorageCodec,
  portraitStorageCodec,
  type AlternatePortraitVariant,
  type ImagePreferenceKey,
  type ImagePreferences,
  type PortraitPreferences,
  type PreferenceStorageCodec,
  versionStorageCodec,
} from '@/modules/catalog/preferences/domain';
import { useLocalStorageState } from './useLocalStorage';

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
  portraitPreferences: PortraitPreferences;
  imagePreferences: ImagePreferences;
  isFavoriteListHydrated: boolean;
  isPortraitHydrated: boolean;
  isVersionHydrated: boolean;
  setDefaultVersion: (version: VersionKey) => void;
  setPortraitPreference: (variant: AlternatePortraitVariant, enabled: boolean) => void;
  setImagePreference: (key: ImagePreferenceKey, enabled: boolean) => void;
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

function normalizeStoredPreference<Data>(
  raw: string | null,
  codec: PreferenceStorageCodec<Data>,
): string | null {
  if (raw === null) return null;
  const decoded = codec.safeDecodeJson(raw);
  return decoded.success ? codec.encodeJson(decoded.data.data) : null;
}

function restoreDefaultVersionCookie(value: string | undefined): void {
  if (typeof document === 'undefined') return;
  if (value) {
    document.cookie = buildDefaultVersionCookie(value as VersionKey);
  } else {
    document.cookie = `${DEFAULT_VERSION_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
  }
}

function restoreDefaultPortraitCookie(value: string | undefined): void {
  if (typeof document === 'undefined') return;
  if (value) {
    document.cookie = `${DEFAULT_PORTRAIT_COOKIE_NAME}=${value}; path=/; max-age=31536000; SameSite=Lax`;
  } else {
    document.cookie = `${DEFAULT_PORTRAIT_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
  }
}

export function UserPreferencesProvider({
  children,
  initialVersion,
}: {
  children: ReactNode;
  initialVersion: VersionKey;
}) {
  const [storedFavoriteList, setStoredFavoriteList, isFavoriteListHydrated] = useLocalStorageState(
    FAVORITES_STORAGE_KEY,
    [],
    favoriteListStorageCodec,
  );
  const [storedVersion, setStoredVersion, isVersionHydrated] = useLocalStorageState(
    VERSION_STORAGE_KEY,
    initialVersion,
    versionStorageCodec,
  );
  const [storedPortrait, setStoredPortrait, isPortraitHydrated] = useLocalStorageState(
    PORTRAIT_STORAGE_KEY,
    DEFAULT_PORTRAIT_PREFERENCES,
    portraitStorageCodec,
  );
  const [storedImagePreferences, setStoredImagePreferences] = useLocalStorageState(
    IMAGE_PREFERENCES_STORAGE_KEY,
    DEFAULT_IMAGE_PREFERENCES,
    imagePreferencesStorageCodec,
  );
  const favoriteList = useMemo(() => sanitizeFavoriteList(storedFavoriteList), [storedFavoriteList]);
  const favoriteNames = useMemo(() => new Set(favoriteList), [favoriteList]);
  const defaultVersion = sanitizeStoredVersion(storedVersion, initialVersion);
  const portraitPreferences = storedPortrait;
  const imagePreferences = storedImagePreferences;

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

  useEffect(() => {
    writeDefaultPortraitCookie(portraitPreferences);
  }, [portraitPreferences]);

  const setPortraitPreference = useCallback((
    variant: AlternatePortraitVariant,
    enabled: boolean,
  ) => {
    setStoredPortrait((previous) => (
      previous[variant] === enabled
        ? previous
        : { ...previous, [variant]: enabled }
    ));
  }, [setStoredPortrait]);

  const setImagePreference = useCallback((
    key: ImagePreferenceKey,
    enabled: boolean,
  ) => {
    setStoredImagePreferences((previous) => (
      previous[key] === enabled
        ? previous
        : { ...previous, [key]: enabled }
    ));
  }, [setStoredImagePreferences]);

  const mergeImportedPreferences = useCallback((preferences: ImportedPreferences): ImportedPreferencesResult => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return { ok: false, error: messages.en.migrationStorageUnavailable };
    }

    const nextFavoriteList = mergeImportedFavoriteLists(preferences.favorites, favoriteList);
    const nextFavoriteListRaw = encodeFavoriteListPreference(nextFavoriteList);
    const previousFavoriteListRaw = normalizeStoredPreference(
      window.localStorage.getItem(FAVORITES_STORAGE_KEY),
      favoriteListStorageCodec,
    );
    const previousVersionRaw = normalizeStoredPreference(
      window.localStorage.getItem(VERSION_STORAGE_KEY),
      versionStorageCodec,
    );
    const previousPortraitRaw = normalizeStoredPreference(
      window.localStorage.getItem(PORTRAIT_STORAGE_KEY),
      portraitStorageCodec,
    );
    const previousDefaultVersionCookie = readCookieValue(DEFAULT_VERSION_COOKIE_NAME);
    const previousDefaultPortraitCookie = readCookieValue(DEFAULT_PORTRAIT_COOKIE_NAME);

    try {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, nextFavoriteListRaw);
      if (window.localStorage.getItem(FAVORITES_STORAGE_KEY) !== nextFavoriteListRaw) {
        throw new Error('Favorite persistence verification failed.');
      }

      if (preferences.defaultVersion) {
        const nextVersionRaw = encodeVersionPreference(preferences.defaultVersion);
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
      restoreLocalStorageValue(PORTRAIT_STORAGE_KEY, previousPortraitRaw);
      restoreDefaultVersionCookie(previousDefaultVersionCookie);
      restoreDefaultPortraitCookie(previousDefaultPortraitCookie);

      return { ok: false, error: messages.en.migrationNotSaved };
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

  // The favorite toggle is a memoized card prop; creating it inside the context memo
  // would rerender the whole grid after each favorite change. Sanitized names stay
  // authoritative, while the preceding effect normalizes storage.
  const toggleFavorite = useCallback((name: string) => {
    setStoredFavoriteList((previous) => {
      const list = sanitizeFavoriteList(previous);
      return list.includes(name)
        ? list.filter((item) => item !== name)
        : [...list, name];
    });
  }, [setStoredFavoriteList]);

  const value = useMemo<UserPreferencesContextValue>(() => ({
    favoriteNames,
    favoriteList,
    defaultVersion,
    portraitPreferences,
    imagePreferences,
    isFavoriteListHydrated,
    isPortraitHydrated,
    isVersionHydrated,
    setDefaultVersion: setStoredVersion,
    setPortraitPreference,
    setImagePreference,
    toggleFavorite,
    mergeImportedPreferences,
  }), [
    defaultVersion,
    favoriteList,
    favoriteNames,
    imagePreferences,
    isFavoriteListHydrated,
    isPortraitHydrated,
    isVersionHydrated,
    mergeImportedPreferences,
    portraitPreferences,
    setImagePreference,
    setPortraitPreference,
    setStoredVersion,
    toggleFavorite,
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

export function useUserPreferencesContext(): UserPreferencesContextValue | null {
  return useContext(UserPreferencesContext);
}
