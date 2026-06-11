import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VERSION_KEY,
  LATEST_CONCRETE_VERSION,
  LEGACY_SHARE_VERSION_KEY,
  dataPathForVersion,
  isConcreteVersionKey,
  normalizeVersionKey,
  resolveConcreteVersionKey,
  versionKeyOrDefault,
} from './version';

describe('shared version helpers', () => {
  it('normalizes supported version keys', () => {
    expect(normalizeVersionKey('v49')).toBe('v49');
    expect(normalizeVersionKey(' V50 ')).toBe('v50');
    expect(normalizeVersionKey('LATEST')).toBe('latest');
    expect(normalizeVersionKey('bad')).toBeUndefined();
    expect(normalizeVersionKey(undefined)).toBeUndefined();
  });

  it('defaults ordinary entry points to latest', () => {
    expect(DEFAULT_VERSION_KEY).toBe('latest');
    expect(versionKeyOrDefault(undefined)).toBe('latest');
    expect(versionKeyOrDefault('bad', 'v49')).toBe('v49');
  });

  it('resolves latest and concrete versions', () => {
    expect(LATEST_CONCRETE_VERSION).toBe('v51');
    expect(LEGACY_SHARE_VERSION_KEY).toBe('v51');
    expect(resolveConcreteVersionKey('latest')).toBe('v51');
    expect(resolveConcreteVersionKey('v49')).toBe('v49');
    expect(isConcreteVersionKey('latest')).toBe(false);
    expect(isConcreteVersionKey('v50')).toBe(true);
  });

  it('maps version keys to public data paths', () => {
    expect(dataPathForVersion('latest')).toBe('data.json');
    expect(dataPathForVersion('v49')).toBe('data/v49.json');
    expect(dataPathForVersion('v50')).toBe('data/v50.json');
    expect(dataPathForVersion('v51')).toBe('data/v51.json');
  });
});
