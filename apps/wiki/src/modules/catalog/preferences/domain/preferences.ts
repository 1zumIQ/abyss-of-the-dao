import { DEFAULT_VERSION_KEY, type VersionKey } from '@daoyuan/catalog/versioning/policy';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning/normalization';
import {
  OPT_IN_CHARACTER_IMAGE_THEMES,
  normalizePortraitVariant,
  type OptInCharacterImageTheme,
  type PortraitVariant,
} from '@daoyuan/catalog/character/domain';

export const FAVORITES_STORAGE_KEY = 'daoyuan_character_gallery_favorites';
export const VERSION_STORAGE_KEY = 'daoyuan_character_gallery_version';
export const PORTRAIT_STORAGE_KEY = 'daoyuan_character_gallery_portrait';
export const IMAGE_PREFERENCES_STORAGE_KEY = 'daoyuan_character_gallery_image';
export const DEFAULT_VERSION_COOKIE_NAME = 'default-version';
export const DEFAULT_PORTRAIT_COOKIE_NAME = 'default-portrait';

export type PortraitPreferences = Readonly<{
  female: boolean;
  special: boolean;
}>;

export type AlternatePortraitVariant = keyof PortraitPreferences;

export type PortraitCapabilities = Readonly<{
  female: boolean;
  special: boolean;
}>;

export const DEFAULT_PORTRAIT_PREFERENCES: PortraitPreferences = {
  female: false,
  special: false,
};

export type ImagePreferences = Readonly<Record<OptInCharacterImageTheme, boolean>>;

export type ImagePreferenceKey = keyof ImagePreferences;

export const DEFAULT_IMAGE_PREFERENCES: ImagePreferences = {
  nai: false,
  real: false,
};

export function excludedImageThemesFor(preferences: ImagePreferences): ReadonlySet<string> {
  const excludedThemes = new Set<string>();
  for (const theme of OPT_IN_CHARACTER_IMAGE_THEMES) {
    if (!preferences[theme]) excludedThemes.add(theme);
  }
  return excludedThemes;
}

export function sanitizeFavoriteList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function sanitizeStoredVersion(value: unknown, fallback: VersionKey = DEFAULT_VERSION_KEY): VersionKey {
  return normalizeVersionKey(value) ?? fallback;
}

export function portraitPreferencesForVariant(variant: PortraitVariant): PortraitPreferences {
  return {
    female: variant === 'female',
    special: variant === 'special',
  };
}

export function portraitPreferencesFromVariant(
  value: unknown,
): PortraitPreferences | undefined {
  const variant = normalizePortraitVariant(value);
  return variant ? portraitPreferencesForVariant(variant) : undefined;
}

export function resolvePreferredPortraitVariant(
  preferences: PortraitPreferences,
  capabilities: PortraitCapabilities,
): PortraitVariant {
  if (preferences.special && capabilities.special) return 'special';
  if (preferences.female && capabilities.female) return 'female';
  return 'male';
}

export function buildDefaultVersionCookie(version: VersionKey, maxAgeSeconds = 31536000): string {
  return `${DEFAULT_VERSION_COOKIE_NAME}=${version}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax`;
}

export function defaultPortraitCookieValue(preferences: PortraitPreferences): string {
  if (preferences.female && preferences.special) return 'female+special';
  if (preferences.special) return 'special';
  if (preferences.female) return 'female';
  return 'male';
}

export function buildDefaultPortraitCookie(
  preferences: PortraitPreferences,
  maxAgeSeconds = 31536000,
): string {
  return `${DEFAULT_PORTRAIT_COOKIE_NAME}=${defaultPortraitCookieValue(preferences)}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax`;
}

export function writeDefaultVersionCookie(version: VersionKey): void {
  if (typeof document === 'undefined') return;
  document.cookie = buildDefaultVersionCookie(version);
}

export function writeDefaultPortraitCookie(preferences: PortraitPreferences): void {
  if (typeof document === 'undefined') return;
  document.cookie = buildDefaultPortraitCookie(preferences);
}

export function readCookieValue(name: string, cookieString = typeof document === 'undefined' ? '' : document.cookie): string | undefined {
  const prefix = `${name}=`;
  return cookieString
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(prefix))
    ?.slice(prefix.length);
}
