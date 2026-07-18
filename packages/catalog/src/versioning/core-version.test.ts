import { describe, expect, it } from '@jest/globals';

import { extractDaoYuanCoreVersion } from './core-version';

describe('extractDaoYuanCoreVersion', () => {
  it.each([
    ['《道渊》4.9版本', '4.9.0'],
    ['《道渊》v5.0', '5.0.0'],
    ['《道渊》v5.1', '5.1.0'],
    ['《道渊》v5.2', '5.2.0'],
    ['道渊 版本：V 5.2.0', '5.2.0'],
  ])('extracts the canonical version from %s', (cardName, coreVersion) => {
    expect(extractDaoYuanCoreVersion(cardName)).toEqual({ success: true, coreVersion });
  });

  it('starts at the first DaoYuan marker and ignores earlier versions', () => {
    expect(extractDaoYuanCoreVersion('archive 1.0.0 / 《道渊》v5.2')).toEqual({
      success: true,
      coreVersion: '5.2.0',
    });
  });

  it.each([
    '道渊 v5.2.0-beta.1 then v5.1',
    '道渊 5.2.0+workshop then 5.1',
    '道渊 5.2.0.1 then 5.1',
    '道渊 v5.2rc1 then 5.1',
    '道渊 v05.2 then 5.1',
  ])('rejects the first malformed candidate instead of skipping it: %s', (cardName) => {
    expect(extractDaoYuanCoreVersion(cardName)).toEqual({
      success: false,
      reason: 'invalid_version',
    });
  });

  it('distinguishes a missing marker from a missing version', () => {
    expect(extractDaoYuanCoreVersion('another card v5.2')).toEqual({
      success: false,
      reason: 'missing_marker',
    });
    expect(extractDaoYuanCoreVersion('《道渊》 release')).toEqual({
      success: false,
      reason: 'missing_version',
    });
  });
});
