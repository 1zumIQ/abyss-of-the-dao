import { describe, expect, it } from 'vitest';
import {
  CATALOG_VERSION_POLICY,
  CATALOG_VERSION_REGISTRY,
  CONCRETE_VERSION_KEYS,
  DEFAULT_VERSION_KEY,
  PUBLISHED_CORE_VERSIONS,
  PUBLISHED_VERSION_KEYS,
  REGISTERED_VERSION_KEYS,
  TERM_INDEX_LATEST_VERSION_KEY,
  VERSION_KEYS,
  VERSION_LABELS,
  VERSION_SELECTOR_ORDER,
  getPublishedVersionKeyByCoreVersion,
  getRegisteredVersionKeyByCoreVersion,
  normalizeRegisteredVersionKey,
  normalizeVersionKey,
  versionKeyOrDefault,
  versionPath,
} from './index';
import { deriveVersionSelectorOrder } from './policy';

describe('Catalog Versioning', () => {
  it('derives registry projections from one ordered source of truth', () => {
    expect(REGISTERED_VERSION_KEYS).toEqual(
      CATALOG_VERSION_REGISTRY.map(({ key }) => key),
    );
    expect(CONCRETE_VERSION_KEYS).toEqual(REGISTERED_VERSION_KEYS);
    expect(VERSION_LABELS).toEqual(Object.fromEntries(
      CATALOG_VERSION_REGISTRY.map(({ key, label }) => [key, label]),
    ));
    expect(PUBLISHED_CORE_VERSIONS).toEqual(
      CATALOG_VERSION_POLICY.published.map(
        (key) => CATALOG_VERSION_REGISTRY.find((entry) => entry.key === key)?.coreVersion,
      ),
    );
  });

  it('derives public selectors while keeping default policies explicit', () => {
    expect(PUBLISHED_VERSION_KEYS).toEqual(CATALOG_VERSION_POLICY.published);
    expect(VERSION_KEYS).toEqual(PUBLISHED_VERSION_KEYS);
    expect(VERSION_SELECTOR_ORDER).toEqual(
      deriveVersionSelectorOrder(PUBLISHED_VERSION_KEYS),
    );
    expect(PUBLISHED_VERSION_KEYS).toContain(DEFAULT_VERSION_KEY);
    expect(PUBLISHED_VERSION_KEYS).toContain(TERM_INDEX_LATEST_VERSION_KEY);
    expect(REGISTERED_VERSION_KEYS).toEqual(
      expect.arrayContaining([...PUBLISHED_VERSION_KEYS]),
    );
  });

  it('normalizes only published versions while registry normalization remains explicit', () => {
    expect(normalizeVersionKey(' V50 ')).toBe('v50');
    expect(normalizeVersionKey('latest')).toBeUndefined();
    expect(normalizeVersionKey(undefined)).toBeUndefined();
    expect(normalizeRegisteredVersionKey(' V51 ')).toBe('v51');
    expect(versionKeyOrDefault('latest')).toBe(DEFAULT_VERSION_KEY);
    expect(versionPath('v49')).toBe('/v49');
  });

  it('keeps the published Wiki series stable while v54 selects its latest exact source', () => {
    expect(PUBLISHED_VERSION_KEYS).toEqual(['v49', 'v50', 'v51', 'v52', 'v53', 'v54']);
    expect(CATALOG_VERSION_REGISTRY.find(({ key }) => key === 'v54')).toEqual({
      key: 'v54',
      label: '5.4',
      coreVersion: '5.4.2',
      sourceFile: 'data/cards/5.4.2/source.json',
    });
    expect(getPublishedVersionKeyByCoreVersion('5.4.2')).toBe('v54');
    expect(getRegisteredVersionKeyByCoreVersion('5.4.0')).toBeUndefined();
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

  it('does not publish a staged Registry entry or change independent policy values', () => {
    const stagedRegistry = [
      ...CATALOG_VERSION_REGISTRY,
      {
        key: 'staged',
        label: 'staged',
        coreVersion: '5.5.0',
        sourceFile: 'data/cards/5.5.0/source.json',
      },
    ];

    expect(stagedRegistry.at(-1)?.key).toBe('staged');
    expect(CATALOG_VERSION_POLICY.published).not.toContain('staged');
    expect(getPublishedVersionKeyByCoreVersion('5.5.0')).toBeUndefined();
    expect(deriveVersionSelectorOrder(CATALOG_VERSION_POLICY.published)).toEqual(
      [...CATALOG_VERSION_POLICY.published].reverse(),
    );
  });
});
