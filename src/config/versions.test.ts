import { describe, expect, it } from '@jest/globals';
import {
  CONCRETE_VERSION_KEYS,
  DEFAULT_VERSION_KEY,
  LATEST_CONCRETE_VERSION,
  LEGACY_SHARE_VERSION_KEY,
  VERSION_KEYS,
  VERSION_LABELS,
  VERSION_SELECTOR_ORDER,
  normalizeVersionKey,
  resolveConcreteVersionKey,
  versionKeyOrDefault,
} from './versions';

describe('version helpers', () => {
  it('only accepts concrete version keys at runtime', () => {
    expect(CONCRETE_VERSION_KEYS).toEqual(['v49', 'v50', 'v51', 'v52']);
    expect(VERSION_KEYS).toEqual(['v49', 'v50', 'v51', 'v52']);
    expect(VERSION_SELECTOR_ORDER).toEqual(['v52', 'v51', 'v50', 'v49']);
    expect(normalizeVersionKey('v49')).toBe('v49');
    expect(normalizeVersionKey(' V50 ')).toBe('v50');
    expect(normalizeVersionKey('v51')).toBe('v51');
    expect(normalizeVersionKey('v52')).toBe('v52');
    expect(normalizeVersionKey('latest')).toBeUndefined();
    expect(normalizeVersionKey(undefined)).toBeUndefined();
  });

  it('defaults to the current concrete version', () => {
    expect(LATEST_CONCRETE_VERSION).toBe('v52');
    expect(DEFAULT_VERSION_KEY).toBe('v52');
    expect(LEGACY_SHARE_VERSION_KEY).toBe('v51');
    expect(versionKeyOrDefault(undefined)).toBe('v52');
    expect(versionKeyOrDefault('latest')).toBe('v52');
  });

  it('maps concrete versions to themselves for compatibility helpers', () => {
    expect(resolveConcreteVersionKey('v49')).toBe('v49');
    expect(resolveConcreteVersionKey('v50')).toBe('v50');
    expect(resolveConcreteVersionKey('v51')).toBe('v51');
    expect(resolveConcreteVersionKey('v52')).toBe('v52');
  });

  it('has labels for concrete selector options only', () => {
    expect(VERSION_LABELS).toEqual({
      v49: '4.9',
      v50: '5.0',
      v51: '5.1',
      v52: '5.2',
    });
  });
});
