'use client';

import { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { mergeImportedFavoriteLists, type MigrationDiagnosticCode } from '@/features/preferences/migration/preference-migration';
import { DEFAULT_IMAGE_PREFERENCES, DEFAULT_PORTRAIT_PREFERENCES, DEFAULT_VERSION_COOKIE_NAME, FAVORITES_STORAGE_KEY, IMAGE_PREFERENCES_STORAGE_KEY, PORTRAIT_STORAGE_KEY, VERSION_STORAGE_KEY, buildDefaultVersionCookie, readCookieValue, writeDefaultPortraitCookie, writeDefaultVersionCookie, type AlternatePortraitVariant, type ImagePreferenceKey, type ImagePreferences, type PortraitPreferences } from '@/features/preferences/preferences';
import { encodeFavoriteListPreference, encodeVersionPreference, favoriteListStorageCodec, imagePreferencesStorageCodec, portraitStorageCodec, versionStorageCodec } from '@/features/preferences/preference-storage-codecs';
import { unreadableStoredValue, useLocalStorageState, type LocalStorageStatus } from "./useLocalStorage";

type ImportedPreferences = {
  favorites: WikiEntryId[];
  defaultVersion?: VersionKey;
};

type ImportedPreferencesResult = {
  ok: true;
  favoriteCount: number;
  defaultVersionImported: boolean;
} | {
  ok: false;
  code: MigrationDiagnosticCode;
  error: string;
};

function migrationFailure(code: MigrationDiagnosticCode, error: string): ImportedPreferencesResult {
  return { ok: false, code, error };
}

const migrationDiagnostics = {
  unavailable: 'This environment cannot save migration data.',
  notSaved: 'The browser did not save migration data. Try again or use a manual migration code.',
  unreadable: 'Saved favorites in this browser could not be read, so migration data was not merged.',
} as const;

type UserPreferencesContextValue = {
  favoriteIds: Set<WikiEntryId>;
  favoriteList: WikiEntryId[];
  defaultVersion: VersionKey;
  portraitPreferences: PortraitPreferences;
  imagePreferences: ImagePreferences;
  isFavoriteListHydrated: boolean;
  /** Whether stored favorites match the list in memory, and how to replace them. */
  favoriteStorage: LocalStorageStatus;
  isPortraitHydrated: boolean;
  isVersionHydrated: boolean;
  setDefaultVersion: (version: VersionKey) => void;
  setPortraitPreference: (variant: AlternatePortraitVariant, enabled: boolean) => void;
  setImagePreference: (key: ImagePreferenceKey, enabled: boolean) => void;
  toggleFavorite: (id: WikiEntryId) => void;
  mergeImportedPreferences: (preferences: ImportedPreferences) => ImportedPreferencesResult;
};

const UserPreferencesContext = createContext<UserPreferencesContextValue | null>(null);

function restoreLocalStorageValue(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Best effort rollback only.
  } catch {}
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
  // Favorites are user data: an unreadable stored list is kept, not replaced by `[]`.
  const [favoriteList, setStoredFavoriteList, isFavoriteListHydrated, favoriteStorage] = useLocalStorageState(
    FAVORITES_STORAGE_KEY,
    [],
    favoriteListStorageCodec,
    { preserveUnreadable: true },
  );
  const [defaultVersion, setStoredVersion, isVersionHydrated] = useLocalStorageState(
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
  // The storage codecs and hook own normalization and repair of settings.
  const favoriteIds = useMemo(() => new Set(favoriteList), [favoriteList]);
  const portraitPreferences = storedPortrait;
  const imagePreferences = storedImagePreferences;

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
      return migrationFailure('migration_storage_unavailable', migrationDiagnostics.unavailable);
    }
    const favoriteIssue = favoriteStorage.issue;
    if (favoriteIssue?.kind === 'unreadable' || (favoriteIssue?.kind === 'unavailable' && favoriteIssue.operation === 'read')) {
      // Merging would write over favorites this page could not read.
      return migrationFailure('migration_favorites_unreadable', migrationDiagnostics.unreadable);
    }

    let previousFavoriteListRaw: string | null;
    let previousVersionRaw: string | null;
    let previousDefaultVersionCookie: string | undefined;
    try {
      previousFavoriteListRaw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
      previousVersionRaw = preferences.defaultVersion ? window.localStorage.getItem(VERSION_STORAGE_KEY) : null;
      previousDefaultVersionCookie = preferences.defaultVersion
        ? readCookieValue(DEFAULT_VERSION_COOKIE_NAME)
        : undefined;
    } catch {
      return migrationFailure('migration_storage_unavailable', migrationDiagnostics.unavailable);
    }
    // Another tab, possibly running a newer build, may have written since hydration.
    if (unreadableStoredValue(previousFavoriteListRaw, favoriteListStorageCodec) !== null) {
      return migrationFailure('migration_favorites_unreadable', migrationDiagnostics.unreadable);
    }
    // Favorites another tab stored may not have reached this tab yet; keep them.
    const stored = previousFavoriteListRaw === null
      ? null
      : favoriteListStorageCodec.safeDecodeJson(previousFavoriteListRaw);
    const nextFavoriteList = mergeImportedFavoriteLists(
      preferences.favorites,
      mergeImportedFavoriteLists(favoriteList, stored?.success ? stored.data.data : []),
    );
    const nextFavoriteListRaw = encodeFavoriteListPreference(nextFavoriteList);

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
      if (preferences.defaultVersion) {
        restoreLocalStorageValue(VERSION_STORAGE_KEY, previousVersionRaw);
        restoreDefaultVersionCookie(previousDefaultVersionCookie);
      }

      return migrationFailure('migration_storage_not_saved', migrationDiagnostics.notSaved);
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
  }, [favoriteList, favoriteStorage.issue, setStoredFavoriteList, setStoredVersion]);

  // The favorite toggle is a memoized card prop; creating it inside the context memo
  // would rerender the whole grid after each favorite change.
  const toggleFavorite = useCallback((id: WikiEntryId) => {
    setStoredFavoriteList((previous) => (
      previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id]
    ));
  }, [setStoredFavoriteList]);

  const value = useMemo<UserPreferencesContextValue>(() => ({
    favoriteIds,
    favoriteList,
    defaultVersion,
    portraitPreferences,
    imagePreferences,
    isFavoriteListHydrated,
    favoriteStorage,
    isPortraitHydrated,
    isVersionHydrated,
    setDefaultVersion: setStoredVersion,
    setPortraitPreference,
    setImagePreference,
    toggleFavorite,
    mergeImportedPreferences,
  }), [
    defaultVersion,
    favoriteIds,
    favoriteList,
    favoriteStorage,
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
