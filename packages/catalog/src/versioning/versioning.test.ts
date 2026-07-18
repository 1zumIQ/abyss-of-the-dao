import { describe, expect, it } from '@jest/globals';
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
  getCatalogVersionCapabilities,
  getPublishedVersionKeyByCoreVersion,
  getRegisteredVersionKeyByCoreVersion,
  normalizeRegisteredVersionKey,
  normalizeVersionKey,
  versionKeyOrDefault,
  versionPath,
  type PublishedVersionKey,
  type VersionKey,
} from './index';
import { deriveVersionSelectorOrder } from './policy';

describe('Catalog Versioning', () => {
  it('keeps the compatibility VersionKey bound to public policy, not the registry', () => {
    type Equal<Left, Right> = (
      <Value>() => Value extends Left ? 1 : 2
    ) extends (
      <Value>() => Value extends Right ? 1 : 2
    ) ? true : false;

    const versionKeyIsPublished: Equal<VersionKey, PublishedVersionKey> = true;
    expect(versionKeyIsPublished).toBe(true);
  });

  it('keeps buildable registry identity ordered from old to new', () => {
    expect(CATALOG_VERSION_REGISTRY).toEqual([
      { key: 'v49', label: '4.9', coreVersion: '4.9.0', sourceFile: 'source.json', capabilities: { portraitVariants: false } },
      { key: 'v50', label: '5.0', coreVersion: '5.0.0', sourceFile: 'source.json', capabilities: { portraitVariants: false } },
      { key: 'v51', label: '5.1', coreVersion: '5.1.0', sourceFile: 'source.json', capabilities: { portraitVariants: false } },
      { key: 'v52', label: '5.2', coreVersion: '5.2.0', sourceFile: 'source.json', capabilities: { portraitVariants: true } },
    ]);
    expect(REGISTERED_VERSION_KEYS).toEqual(['v49', 'v50', 'v51', 'v52']);
    expect(CONCRETE_VERSION_KEYS).toEqual(REGISTERED_VERSION_KEYS);
    expect(VERSION_LABELS).toEqual({ v49: '4.9', v50: '5.0', v51: '5.1', v52: '5.2' });
    expect(PUBLISHED_CORE_VERSIONS).toEqual(['4.9.0', '5.0.0', '5.1.0', '5.2.0']);
  });

  it('keeps publication, default, and term-index latest as explicit independent policy', () => {
    expect(CATALOG_VERSION_POLICY).toEqual({
      published: ['v49', 'v50', 'v51', 'v52'],
      default: 'v52',
      termIndexLatest: 'v52',
    });
    expect(PUBLISHED_VERSION_KEYS).toEqual(['v49', 'v50', 'v51', 'v52']);
    expect(VERSION_KEYS).toEqual(PUBLISHED_VERSION_KEYS);
    expect(VERSION_SELECTOR_ORDER).toEqual(['v52', 'v51', 'v50', 'v49']);
    expect(DEFAULT_VERSION_KEY).toBe('v52');
    expect(TERM_INDEX_LATEST_VERSION_KEY).toBe('v52');
  });

  it('normalizes only published versions while registry normalization remains explicit', () => {
    expect(normalizeVersionKey(' V50 ')).toBe('v50');
    expect(normalizeVersionKey('latest')).toBeUndefined();
    expect(normalizeVersionKey(undefined)).toBeUndefined();
    expect(normalizeRegisteredVersionKey(' V51 ')).toBe('v51');
    expect(versionKeyOrDefault('latest')).toBe('v52');
    expect(versionPath('v49')).toBe('/v49');
  });

  it('reads capabilities from registry facts instead of version comparisons', () => {
    expect(getCatalogVersionCapabilities('v51').portraitVariants).toBe(false);
    expect(getCatalogVersionCapabilities('v52').portraitVariants).toBe(true);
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
        coreVersion: '5.3.0',
        sourceFile: 'source.json',
        capabilities: { portraitVariants: false },
      },
    ];

    expect(stagedRegistry.at(-1)?.key).toBe('staged');
    expect(CATALOG_VERSION_POLICY.published).not.toContain('staged');
    expect(getPublishedVersionKeyByCoreVersion('5.3.0')).toBeUndefined();
    expect(deriveVersionSelectorOrder(CATALOG_VERSION_POLICY.published)).toEqual([
      'v52', 'v51', 'v50', 'v49',
    ]);
    expect(CATALOG_VERSION_POLICY.default).toBe('v52');
    expect(CATALOG_VERSION_POLICY.termIndexLatest).toBe('v52');
  });
});
