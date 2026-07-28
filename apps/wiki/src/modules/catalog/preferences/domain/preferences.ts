import { DEFAULT_VERSION_KEY, normalizeVersionKey, type VersionKey } from '@daoyuan/catalog/versioning';
import { normalizePortraitVariant, type PortraitVariant } from '@daoyuan/catalog/character/domain';

export const FAVORITES_STORAGE_KEY = 'daoyuan_character_gallery_favorites';
export const VERSION_STORAGE_KEY = 'daoyuan_character_gallery_version';
export const PORTRAIT_STORAGE_KEY = 'daoyuan_character_gallery_portrait';
export const DEFAULT_VERSION_COOKIE_NAME = 'default-version';
export const DEFAULT_PORTRAIT_COOKIE_NAME = 'default-portrait';

export function sanitizeFavoriteList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function sanitizeStoredVersion(value: unknown, fallback: VersionKey = DEFAULT_VERSION_KEY): VersionKey {
  return normalizeVersionKey(value) ?? fallback;
}

export function sanitizeStoredPortrait(value: unknown, fallback: PortraitVariant = 'male'): PortraitVariant {
  const portrait = normalizePortraitVariant(value);
  // The gallery-wide default only supports the gender variants; per-character specials never persist.
  return portrait === 'female' ? 'female' : fallback;
}

export function buildDefaultVersionCookie(version: VersionKey, maxAgeSeconds = 31536000): string {
  return `${DEFAULT_VERSION_COOKIE_NAME}=${version}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax`;
}

export function buildDefaultPortraitCookie(portrait: PortraitVariant, maxAgeSeconds = 31536000): string {
  return `${DEFAULT_PORTRAIT_COOKIE_NAME}=${portrait}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax`;
}

export function writeDefaultVersionCookie(version: VersionKey): void {
  if (typeof document === 'undefined') return;
  document.cookie = buildDefaultVersionCookie(version);
}

export function writeDefaultPortraitCookie(portrait: PortraitVariant): void {
  if (typeof document === 'undefined') return;
  document.cookie = buildDefaultPortraitCookie(portrait);
}

export function readCookieValue(name: string, cookieString = typeof document === 'undefined' ? '' : document.cookie): string | undefined {
  const prefix = `${name}=`;
  return cookieString
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(prefix))
    ?.slice(prefix.length);
}
