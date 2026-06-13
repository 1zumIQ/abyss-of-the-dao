import { DEFAULT_VERSION_KEY } from '../config/versions';
import {
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
  sanitizeFavoriteList,
  sanitizeStoredVersion,
} from './preferences';

describe('preferences domain helpers', () => {
  it('exports the existing storage keys used by the gallery', () => {
    expect(FAVORITES_STORAGE_KEY).toBe('daoyuan_character_gallery_favorites');
    expect(VERSION_STORAGE_KEY).toBe('daoyuan_character_gallery_version');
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
});
