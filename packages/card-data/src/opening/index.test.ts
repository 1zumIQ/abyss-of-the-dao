import { describe, expect, it } from 'vitest';
import { createOpeningDraft } from '@daoyuan/domain/opening/draft';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { OPENING_POOL_NAMES } from '@daoyuan/card-data/opening/contracts';
import { createCardManifestExactNameIndex } from '@daoyuan/rules/card-manifest-integrity';
import { loadPublishedCardManifestReviewedSnapshot } from '@daoyuan/card-data/manifests';
import { getOpeningBuiltinData, getOpeningCardIdentity, validateOpeningRandomState } from './index';

describe('original card data fidelity', () => {
  it('projects exact supported names, aliases and versions from reviewed published CardManifest snapshots', async () => {
    const snapshots = await Promise.all(OPENING_CORE_VERSIONS.map(loadPublishedCardManifestReviewedSnapshot));
    const names = createCardManifestExactNameIndex(snapshots.map((snapshot) => snapshot.manifest));
    for (const name of names.entries) {
      expect(getOpeningCardIdentity(name.name)).toEqual({ coreVersion: name.coreVersion });
    }
    expect(getOpeningCardIdentity('《道渊》v5.31')).toEqual(getOpeningCardIdentity('《道渊》v5.3'));
    for (const name of ['《道渊》v5.1', ' 《道渊》v5.3', '《道渊》v5.30', '其它角色', null]) expect(getOpeningCardIdentity(name)).toBeNull();
  });
  it('preserves exactly the three shipped description differences', () => {
    const old = getOpeningBuiltinData('5.2.0');
    const current = getOpeningBuiltinData('5.3.0');
    const changes = OPENING_POOL_NAMES.flatMap((pool) => old[pool].flatMap((fortune, index) => JSON.stringify(fortune) === JSON.stringify(current[pool][index]) ? [] : [{ old: fortune, current: current[pool][index] }]));
    expect(changes.map((change) => change.old.name)).toEqual(['三足金乌', '祖龙血脉', '赘婿战神']);
    expect(changes.every((change) => change.old.name === change.current?.name)).toBe(true);
    expect(() => getOpeningBuiltinData('5.4.1')).toThrow();
  });
  it('returns isolated data rather than exposing a mutable shared pool', () => {
    const data = getOpeningBuiltinData('5.3.0');
    data.restrictedFortunePresets[0]!.name = '污染';
    expect(getOpeningBuiltinData('5.3.0').restrictedFortunePresets[0]?.name).not.toBe('污染');
  });
});

describe('versioned random pool admission', () => {
  it('does not grant a never-reachable true-pool index the status of a random result', () => {
    const data = getOpeningBuiltinData('5.3.0');
    const fortune = data.trueFortunePresets[data.restrictedFortunePresets.length + 1]!;
    const draft = createOpeningDraft('normal');
    draft.random.fortuneRolls = 1;
    draft.random.candidates = [{ fortune: { name: fortune.name, description: fortune.desc }, kind: 'normal', isTrue: true }];
    expect(validateOpeningRandomState('5.3.0', draft).some((issue) => issue.field === 'random')).toBe(true);
  });
});
