import { describe, expect, it } from 'vitest';

import { cardBundles, cardDlcs, effectiveBuiltinDlcs, installedBuiltinDlcsOn, injectionId } from './bundles';

// Shipped built-in DLC identities.
const CREATOR = 'dlc:daoyuan.character_creator';
const MVU = 'dlc:daoyuan.mvu_statusbar';
const CHIYU = 'dlc:daoyuan.chiyu_statusbar';
const QIYUE = 'dlc:daoyuan.qiyue_statusbar';
const JUBAOQIANKUN = 'dlc:daoyuan.jubaoqiankun';

describe('built-in DLCs per card', () => {
  it.each([
    // Each card names the status bar after its own Regex.
    ['5.4.2', 'bc2fa25b-fbb8-460e-914f-d79c7178ddf2', '道渊状态栏 V1.9.5'],
    ['5.6.0', '003721a0-476b-47b6-bc87-0967f596bdcf', '【吃鱼】道渊状态栏 V1.9.6'],
  ])('offers %s its own Regex-only DLCs without Worldbook members', (version, regexId, displayName) => {
    const bundles = cardBundles(version);
    expect(bundles.map(({ packageId }) => packageId).sort()).toEqual([CHIYU, CREATOR, MVU].sort());
    expect(bundles.find(({ packageId }) => packageId === CHIYU)).toMatchObject({ version, displayName, regexIds: [regexId], uids: [] });
  });

  it('keeps the Worldbook content DLCs and the third status bar on 5.7.0', () => {
    expect(cardBundles('5.7.0')).toHaveLength(11);
    expect(cardBundles('5.4.0')).toEqual([]);
  });

  it('keeps ownership across a patch that rotated the third status bar identity', () => {
    const patch = cardBundles('5.7.1');
    expect(patch.map(bundle => bundle.packageId)).toEqual(cardBundles('5.7.0').map(bundle => bundle.packageId));
    expect(patch.find(bundle => bundle.packageId === QIYUE)).toMatchObject({
      version: '5.7.1', displayName: '【123321】MVU状态栏 · 绮月三景', regexIds: ['8e789e4e-53e6-4a19-9fc7-785a67ddb362'],
    });
  });
});

describe('installed built-in DLCs after an in-place card upgrade', () => {
  const preinstalled570 = cardBundles('5.7.0').map(({ packageId }) => packageId);

  it.each([
    ['the Regex DLCs', [CHIYU, CREATOR, MVU]],
    ['injection alone', [injectionId]],
  ])('installs every DLC 5.6.0 did not offer when it recorded %s', (_name, recorded) => {
    const installed = installedBuiltinDlcsOn('5.7.0', recorded, '5.6.0');
    for (const id of preinstalled570.filter(id => !cardDlcs('5.6.0').some(dlc => dlc.packageId === id))) {
      expect(installed).toContain(id);
    }
    expect(installed).toEqual(expect.arrayContaining(recorded));
  });

  it('keeps a removal recorded on the earlier card', () => {
    expect(installedBuiltinDlcsOn('5.7.0', [CREATOR, MVU], '5.6.0')).not.toContain(CHIYU);
    expect(installedBuiltinDlcsOn('5.7.0', [CREATOR, MVU], '5.6.0')).toContain(QIYUE);
  });

  it('keeps every removal recorded on the same card', () => {
    expect(installedBuiltinDlcsOn('5.7.0', [MVU], '5.7.0')).toEqual([MVU]);
    expect(installedBuiltinDlcsOn('5.7.0', [], '5.7.0')).not.toContain(JUBAOQIANKUN);
  });
});

describe('effective built-in DLCs of a captured card', () => {
  const preinstalled = (version: string) => cardBundles(version).map(({ packageId }) => packageId).sort();

  it('reads a recorded membership on the captured card', () => {
    expect(effectiveBuiltinDlcs('5.7.0', { installedBuiltinDlcs: [CREATOR, MVU], coreVersion: '5.6.0' }))
      .toEqual(installedBuiltinDlcsOn('5.7.0', [CREATOR, MVU], '5.6.0'));
    expect(effectiveBuiltinDlcs('5.7.0', { installedBuiltinDlcs: [], coreVersion: '5.7.0' })).toEqual([]);
  });

  it('installs the preinstalled DLCs without a record, and injection only on evidence', () => {
    expect(effectiveBuiltinDlcs('5.7.0', null)).toEqual(preinstalled('5.7.0'));
    expect(effectiveBuiltinDlcs('5.6.0', {}, true)).toEqual([...preinstalled('5.6.0'), injectionId].sort());
    expect(effectiveBuiltinDlcs('5.4.0', null, true)).toEqual([injectionId]);
  });

  it('records nothing for a card that offers or installs no built-in DLC', () => {
    expect(effectiveBuiltinDlcs('5.1.0', null, true)).toBeUndefined();
    expect(effectiveBuiltinDlcs('5.4.0', null)).toBeUndefined();
  });
});
