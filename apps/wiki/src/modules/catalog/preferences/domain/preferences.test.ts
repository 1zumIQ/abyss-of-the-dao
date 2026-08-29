import { describe, expect, it } from 'vitest';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning';
import {
  DEFAULT_PORTRAIT_PREFERENCES,
  DEFAULT_PORTRAIT_COOKIE_NAME,
  DEFAULT_VERSION_COOKIE_NAME,
  FAVORITES_STORAGE_KEY,
  PORTRAIT_STORAGE_KEY,
  VERSION_STORAGE_KEY,
  buildDefaultPortraitCookie,
  buildDefaultVersionCookie,
  excludedImageThemesFor,
  portraitPreferencesFromVariant,
  readCookieValue,
  resolvePreferredPortraitVariant,
  sanitizeFavoriteList,
  sanitizeStoredVersion,
} from './preferences';

describe('preferences domain helpers', () => {
  it('exports the existing storage keys used by the gallery', () => {
    expect(FAVORITES_STORAGE_KEY).toBe('daoyuan_character_gallery_favorites');
    expect(VERSION_STORAGE_KEY).toBe('daoyuan_character_gallery_version');
    expect(PORTRAIT_STORAGE_KEY).toBe('daoyuan_character_gallery_portrait');
    expect(DEFAULT_VERSION_COOKIE_NAME).toBe('default-version');
    expect(DEFAULT_PORTRAIT_COOKIE_NAME).toBe('default-portrait');
  });

  it('keeps only string favorite names', () => {
    expect(sanitizeFavoriteList(['林若悠', 1, null, '乔梦玉'])).toEqual(['林若悠', '乔梦玉']);
    expect(sanitizeFavoriteList({ bad: true })).toEqual([]);
  });

  it('normalizes stored versions to concrete versions with an optional fallback', () => {
    expect(sanitizeStoredVersion('v49')).toBe('v49');
    expect(sanitizeStoredVersion('latest')).toBe(DEFAULT_VERSION_KEY);
    expect(sanitizeStoredVersion('bad')).toBe(DEFAULT_VERSION_KEY);
    expect(sanitizeStoredVersion(null)).toBe(DEFAULT_VERSION_KEY);
    expect(sanitizeStoredVersion('latest', 'v50')).toBe('v50');
    expect(sanitizeStoredVersion('bad', 'v50')).toBe('v50');
  });

  it('migrates scalar portrait variants to independent preferences', () => {
    expect(portraitPreferencesFromVariant('female')).toEqual({ female: true, special: false });
    expect(portraitPreferencesFromVariant(' FEMALE ')).toEqual({ female: true, special: false });
    expect(portraitPreferencesFromVariant('male')).toEqual(DEFAULT_PORTRAIT_PREFERENCES);
    expect(portraitPreferencesFromVariant('special')).toEqual({ female: false, special: true });
    expect(portraitPreferencesFromVariant('bad')).toBeUndefined();
    expect(portraitPreferencesFromVariant(null)).toBeUndefined();
  });

  it('resolves special before female when both preferences and capabilities are enabled', () => {
    expect(resolvePreferredPortraitVariant(
      { female: true, special: true },
      { female: true, special: true },
    )).toBe('special');
    expect(resolvePreferredPortraitVariant(
      { female: true, special: true },
      { female: true, special: false },
    )).toBe('female');
    expect(resolvePreferredPortraitVariant(
      { female: true, special: true },
      { female: false, special: false },
    )).toBe('male');
  });

  it('projects disabled image preferences to one excluded theme set', () => {
    expect([...excludedImageThemesFor({ nai: false, real: false })]).toEqual(['nai', 'real']);
    expect([...excludedImageThemesFor({ nai: true, real: false })]).toEqual(['real']);
    expect([...excludedImageThemesFor({ nai: false, real: true })]).toEqual(['nai']);
    expect(excludedImageThemesFor({ nai: true, real: true })).toEqual(new Set());
  });

  it('builds and reads the default-version cookie value', () => {
    expect(buildDefaultVersionCookie('v49')).toBe('default-version=v49; path=/; max-age=31536000; SameSite=Lax');
    expect(readCookieValue('default-version', 'foo=1; default-version=v50; bar=2')).toBe('v50');
    expect(readCookieValue('missing', 'foo=1')).toBeUndefined();
  });

  it('builds and reads the default-portrait cookie value', () => {
    expect(buildDefaultPortraitCookie({ female: true, special: false })).toBe('default-portrait=female; path=/; max-age=31536000; SameSite=Lax');
    expect(buildDefaultPortraitCookie({ female: true, special: true })).toBe('default-portrait=female+special; path=/; max-age=31536000; SameSite=Lax');
    expect(readCookieValue('default-portrait', 'foo=1; default-portrait=male; bar=2')).toBe('male');
  });
});
