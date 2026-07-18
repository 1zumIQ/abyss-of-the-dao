import { describe, expect, it } from '@jest/globals';

import { parseCardNameCoreVersion } from './card-name';

const supportedCoreVersions = new Set([
  '4.9.0',
  '5.0.0',
  '5.1.0',
  '5.2.0',
]);

describe('parseCardNameCoreVersion', () => {
  it.each([
    ['《道渊》4.9版本', '4.9.0'],
    ['《道渊》v5.0', '5.0.0'],
    ['《道渊》v5.1', '5.1.0'],
    ['《道渊》v5.2', '5.2.0'],
    ['道渊 版本：V 5.2.0', '5.2.0'],
  ])('recognizes the supported card name %s', (cardName, coreVersion) => {
    expect(parseCardNameCoreVersion(cardName, supportedCoreVersions)).toEqual({
      success: true,
      coreVersion,
    });
  });

  it('ignores versions before the first DaoYuan marker', () => {
    expect(parseCardNameCoreVersion(
      'archive 1.0.0 / 《道渊》v5.2',
      supportedCoreVersions,
    )).toEqual({ success: true, coreVersion: '5.2.0' });
  });

  it.each([
    '道渊 v5.2.0-beta.1 then v5.1',
    '道渊 5.2.0+workshop then 5.1',
    '道渊 5.2.0.1 then 5.1',
    '道渊 v5.2rc1 then 5.1',
  ])('rejects the first malformed candidate instead of skipping it: %s', (cardName) => {
    expect(parseCardNameCoreVersion(cardName, supportedCoreVersions)).toEqual({
      success: false,
      reason: 'invalid_version',
    });
  });

  it('requires the first DaoYuan marker', () => {
    expect(parseCardNameCoreVersion('another card v5.2', supportedCoreVersions)).toEqual({
      success: false,
      reason: 'missing_marker',
    });
  });

  it('distinguishes a missing version from a malformed version', () => {
    expect(parseCardNameCoreVersion('《道渊》 release', supportedCoreVersions)).toEqual({
      success: false,
      reason: 'missing_version',
    });
    expect(parseCardNameCoreVersion('《道渊》v5', supportedCoreVersions)).toEqual({
      success: false,
      reason: 'invalid_version',
    });
  });

  it('requires an exact supported manifest version without fallback', () => {
    expect(parseCardNameCoreVersion('《道渊》v5.3', supportedCoreVersions)).toEqual({
      success: false,
      reason: 'unsupported_version',
    });
    expect(parseCardNameCoreVersion(
      '《道渊》v5.3 then v5.2',
      supportedCoreVersions,
    )).toEqual({
      success: false,
      reason: 'unsupported_version',
    });
    expect(parseCardNameCoreVersion('《道渊》v5.2', new Set(['5.2']))).toEqual({
      success: false,
      reason: 'unsupported_version',
    });
  });

  it('supports an authoritative lookup callback', () => {
    const admitted: string[] = [];
    const result = parseCardNameCoreVersion('《道渊》v5.2', (coreVersion) => {
      admitted.push(coreVersion);
      return coreVersion === '5.2.0';
    });

    expect(admitted).toEqual(['5.2.0']);
    expect(result).toEqual({ success: true, coreVersion: '5.2.0' });
  });

  it('rejects non-canonical numeric versions through semver validation', () => {
    expect(parseCardNameCoreVersion('《道渊》v05.2', supportedCoreVersions)).toEqual({
      success: false,
      reason: 'invalid_version',
    });
  });
});
