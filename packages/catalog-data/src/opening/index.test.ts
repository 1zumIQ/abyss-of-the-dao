import { describe, expect, it } from 'vitest';
import { createOpeningDraft, validateOpeningStart } from '@daoyuan/catalog/opening/rules';
import { OPENING_CORE_VERSIONS } from '@daoyuan/catalog/versioning/cards';
import { OPENING_POOL_NAMES } from '@daoyuan/catalog-data/opening/contracts';
import { createCardManifestExactNameIndex, loadPublishedCardManifestReviewedSnapshot } from '@daoyuan/catalog-data/workshop-card-manifests';
import {
  drawOpeningFortunes, drawOpeningSpiritRoot, getOpeningBuiltinData, getOpeningCardIdentity, getOpeningSelectableFortunes,
  selectOpeningFortune, setOpeningRandomOptions, validateOpeningRandomState,
} from './index';

describe('original card data fidelity', () => {
  it('projects exact supported names, aliases and hashes from reviewed published CardManifest snapshots', async () => {
    const snapshots = await Promise.all(OPENING_CORE_VERSIONS.map(loadPublishedCardManifestReviewedSnapshot));
    const names = createCardManifestExactNameIndex(snapshots.map((snapshot) => snapshot.manifest));
    for (const name of names.entries) {
      const snapshot = snapshots.find((entry) => entry.manifest.coreVersion === name.coreVersion)!;
      expect(getOpeningCardIdentity(name.name)).toEqual({ coreVersion: name.coreVersion, cardManifestHash: snapshot.cardManifestHash });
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

describe('original random behavior', () => {
  it.each([
    [0.44, '凡品', '土灵根'], [0.45, '黄品', '土灵根'], [0.75, '玄品', '冰灵根'],
    [0.90, '地品', '冰灵根'], [0.981, '天品', '暗灵根'],
  ])('keeps the grade probability boundaries and grade-specific attribute pools (%s)', (gradeRoll, grade, attribute) => {
    const rolls = [gradeRoll, 0.999];
    const result = drawOpeningSpiritRoot(createOpeningDraft('normal'), '5.3.0', () => Number(rolls.shift()));
    expect(result.random.spiritRootResult).toContain(`${grade} · ${attribute}`);
    expect(result.random.spiritRootRolls).toBe(1);
  });
  it.each([['normal', 10], ['hard', 3]] as const)('allows exactly the original %s spirit-root attempts', (mode, count) => {
    let draft = createOpeningDraft(mode);
    for (let index = 0; index < count; index += 1) draft = drawOpeningSpiritRoot(draft, '5.2.0', () => 0);
    expect(() => drawOpeningSpiritRoot(draft, '5.2.0', () => 0)).toThrow();
    draft.protagonist.name = '林青';
    expect(validateOpeningStart(draft)).toEqual([]);
  });
  it.each([['simple', 10, 12], ['normal', 10, 10], ['hard', 5, 5]] as const)('preserves %s candidate count and fortune attempts', (mode, count, draws) => {
    let draft = createOpeningDraft(mode);
    for (let index = 0; index < draws; index += 1) draft = drawOpeningFortunes(draft, '5.3.0', () => 0);
    expect(draft.random.candidates).toHaveLength(count);
    expect(draft.random.selected).toEqual([]);
    if (mode !== 'simple') expect(() => drawOpeningFortunes(draft, '5.3.0', () => 0)).toThrow();
    else expect(drawOpeningFortunes(draft, '5.3.0', () => 0).random.fortuneRolls).toBe(13);
  });
  it('retains selected locks, allows deselection, and samples the remaining candidates without duplicate names', () => {
    let draft = drawOpeningFortunes(createOpeningDraft('normal'), '5.3.0', () => 0);
    const locked = draft.random.candidates[5]!;
    draft = selectOpeningFortune(draft, locked, '5.3.0');
    draft = drawOpeningFortunes(draft, '5.3.0', () => 0);
    expect(draft.random.candidates[0]).toEqual(locked);
    expect(draft.random.selected).toEqual([locked]);
    expect(new Set(draft.random.candidates.map((entry) => entry.fortune.name)).size).toBe(10);
    expect(selectOpeningFortune(draft, locked, '5.3.0').random.selected).toEqual([]);
  });
  it('uses 5% true-fortune substitution at the original normal-pool index, not a second uniform pool draw', () => {
    const base = setOpeningRandomOptions(createOpeningDraft('normal'), { cheat: true });
    const values = [0.5, 0.049];
    const result = drawOpeningFortunes(base, '5.3.0', () => values.shift() ?? 0.99);
    const data = getOpeningBuiltinData('5.3.0');
    const index = Math.floor(0.5 * data.restrictedFortunePresets.length);
    expect(result.random.candidates[0]).toEqual({ fortune: { name: data.trueFortunePresets[index]!.name, description: data.trueFortunePresets[index]!.desc }, kind: 'normal', isTrue: true });
    const nonTrue = drawOpeningFortunes(base, '5.3.0', () => 0.05);
    expect(nonTrue.random.candidates.every((entry) => !entry.isTrue)).toBe(true);
  });
  it('keeps two groups of five in ero mode, with a maximum of one selected in each group', () => {
    let draft = setOpeningRandomOptions(createOpeningDraft('hard'), { ero: true });
    draft.protagonist.gender = '女';
    draft = drawOpeningFortunes(draft, '5.3.0', () => 0);
    expect(draft.random.candidates.filter((entry) => entry.kind === 'normal')).toHaveLength(5);
    expect(draft.random.candidates.filter((entry) => entry.kind === 'ero')).toHaveLength(5);
    draft = selectOpeningFortune(draft, draft.random.candidates[0]!, '5.3.0');
    draft = selectOpeningFortune(draft, draft.random.candidates[5]!, '5.3.0');
    draft = selectOpeningFortune(draft, draft.random.candidates[6]!, '5.3.0');
    expect(draft.random.selected.map((entry) => entry.kind)).toEqual(['normal', 'ero']);
    const usedRolls = draft.random.fortuneRolls;
    draft = setOpeningRandomOptions(draft, { ero: false });
    expect(draft.random.fortuneRolls).toBe(usedRolls);
    expect(drawOpeningFortunes(draft, '5.3.0', () => 0).random.candidates).toHaveLength(5);
  });
  it('preserves the original unknown-gender ero pool and the heavy-pool addition', () => {
    const base = setOpeningRandomOptions(createOpeningDraft(), { ero: true });
    const data = getOpeningBuiltinData('5.3.0');
    const withoutHeavy = drawOpeningFortunes(base, '5.3.0', () => 0.999999);
    expect(withoutHeavy.random.candidates[5]?.fortune.name).toBe(data.heavyEroFemalePresets.at(-1)?.name);
    const withHeavy = drawOpeningFortunes(setOpeningRandomOptions(base, { heavy: true }), '5.3.0', () => 0.999999);
    expect(withHeavy.random.candidates.filter((entry) => entry.kind === 'ero')).toHaveLength(5);
  });
  it('allows original simple-mode multi-selection but never accepts Workshop fortunes as random candidates', () => {
    let draft = setOpeningRandomOptions(createOpeningDraft(), { customSelection: true });
    const choices = getOpeningSelectableFortunes(draft, '5.3.0');
    draft = selectOpeningFortune(draft, choices[0]!, '5.3.0');
    draft = selectOpeningFortune(draft, choices[1]!, '5.3.0');
    expect(draft.random.selected).toHaveLength(2);
    expect(() => selectOpeningFortune(draft, { fortune: { name: 'MOD 气运', description: '玩家内容' }, kind: 'normal', isTrue: false }, '5.3.0')).toThrow();
    draft.random.candidates = [{ fortune: { name: 'MOD 气运', description: '玩家内容' }, kind: 'normal', isTrue: false }];
    expect(validateOpeningRandomState('5.3.0', draft).some((issue) => issue.reason.includes('非当前角色卡'))).toBe(true);
  });
  it.each(['cheat', 'customSelection', 'spiritRootRolls'] as const)('reports the %s rule once when composing start and pool validation', (field) => {
    const draft = drawOpeningSpiritRoot(createOpeningDraft('hard'), '5.3.0', () => 0);
    draft.protagonist.name = '林青';
    if (field === 'spiritRootRolls') draft.random.spiritRootRolls = 4;
    else draft.random[field] = true;
    const issues = [...validateOpeningStart(draft), ...validateOpeningRandomState('5.3.0', draft)];
    expect(issues.filter((issue) => issue.field === `random.${field}`)).toHaveLength(1);
  });
  it('rejects a hard-mode locked true fortune before consuming another draw', () => {
    const draft = createOpeningDraft('hard');
    const fortune = getOpeningBuiltinData('5.3.0').trueFortunePresets[0]!;
    const locked = { fortune: { name: fortune.name, description: fortune.desc }, kind: 'normal' as const, isTrue: true };
    draft.random.candidates = [locked]; draft.random.selected = [locked]; draft.random.fortuneRolls = 1;
    expect(() => drawOpeningFortunes(draft, '5.3.0')).toThrow('真气运');
    expect(draft.random.fortuneRolls).toBe(1);
  });
  it('does not grant a never-reachable true-pool index the status of a random result', () => {
    const data = getOpeningBuiltinData('5.3.0');
    const fortune = data.trueFortunePresets[data.restrictedFortunePresets.length + 1]!;
    const draft = createOpeningDraft('normal');
    draft.random.fortuneRolls = 1;
    draft.random.candidates = [{ fortune: { name: fortune.name, description: fortune.desc }, kind: 'normal', isTrue: true }];
    expect(validateOpeningRandomState('5.3.0', draft).some((issue) => issue.reason.includes('索引范围'))).toBe(true);
  });
});
