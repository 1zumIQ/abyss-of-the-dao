import { DEFAULT_VERSION_KEY, normalizeVersionKey, type VersionKey } from '../config/versions';

export const FAVORITES_STORAGE_KEY = 'daoyuan_character_gallery_favorites';
export const VERSION_STORAGE_KEY = 'daoyuan_character_gallery_version';

export function sanitizeFavoriteList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function sanitizeStoredVersion(value: unknown, fallback: VersionKey = DEFAULT_VERSION_KEY): VersionKey {
  return normalizeVersionKey(value) ?? fallback;
}
