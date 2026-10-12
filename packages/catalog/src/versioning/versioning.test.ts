import { describe, expect, it } from 'vitest';
import {
  CATALOG_VERSION_REGISTRY,
  DEFAULT_VERSION_KEY,
  PUBLISHED_VERSION_KEYS,
  TERM_INDEX_LATEST_VERSION_KEY,
  getPublishedVersionKeyByCoreVersion,
  getRegisteredVersionKeyByCoreVersion,
  normalizeRegisteredVersionKey,
  normalizeVersionKey,
  versionKeyOrDefault,
  versionPath,
} from './index';

describe('Catalog Versioning', () => {
  it('normalizes only published versions while registry normalization remains explicit', () => {
    expect(normalizeVersionKey(' V50 ')).toBe('v50');
    expect(normalizeVersionKey('latest')).toBeUndefined();
    expect(normalizeVersionKey(undefined)).toBeUndefined();
    expect(normalizeRegisteredVersionKey(' V51 ')).toBe('v51');
    expect(versionKeyOrDefault('latest')).toBe(DEFAULT_VERSION_KEY);
    expect(PUBLISHED_VERSION_KEYS).toContain(DEFAULT_VERSION_KEY);
    expect(PUBLISHED_VERSION_KEYS).toContain(TERM_INDEX_LATEST_VERSION_KEY);
    expect(versionPath('v49')).toBe('/v49');
  });

  it('keeps historical Wiki series URLs while selecting one exact source per series', () => {
    expect(PUBLISHED_VERSION_KEYS).toEqual(expect.arrayContaining(['v49', 'v50', 'v51', 'v52', 'v53', 'v54']));
    const series = CATALOG_VERSION_REGISTRY.find(({ key }) => key === 'v54')!;
    expect(series).toMatchObject({ key: 'v54', label: '5.4' });
    expect(getPublishedVersionKeyByCoreVersion(series.coreVersion)).toBe('v54');
    expect(versionPath('v54')).toBe('/v54');
  });

  it('looks up only exact published core versions without a default fallback', () => {
    expect(getPublishedVersionKeyByCoreVersion('5.2.0')).toBe('v52');
    expect(getPublishedVersionKeyByCoreVersion('5.2')).toBeUndefined();
    expect(getPublishedVersionKeyByCoreVersion(' 5.2.0 ')).toBeUndefined();
    expect(getPublishedVersionKeyByCoreVersion('9.9.9')).toBeUndefined();
    expect(getPublishedVersionKeyByCoreVersion(undefined)).toBeUndefined();
  });

  it('looks up only exact registered core versions without normalization', () => {
    expect(getRegisteredVersionKeyByCoreVersion('4.9.0')).toBe('v49');
    expect(getRegisteredVersionKeyByCoreVersion('5.2.0')).toBe('v52');
    expect(getRegisteredVersionKeyByCoreVersion('5.2')).toBeUndefined();
    expect(getRegisteredVersionKeyByCoreVersion(' 5.2.0 ')).toBeUndefined();
    expect(getRegisteredVersionKeyByCoreVersion('9.9.9')).toBeUndefined();
    expect(getRegisteredVersionKeyByCoreVersion(undefined)).toBeUndefined();
  });
});
