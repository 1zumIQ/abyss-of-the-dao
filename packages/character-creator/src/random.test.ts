import { describe, expect, it } from 'vitest';
import { OpeningRuleError, type OpeningIssueCode } from '@daoyuan/domain/opening/issues';
import { createOpeningDraft } from '@daoyuan/domain/opening/draft';
import { validateOpeningStart } from '@daoyuan/rules/opening';
import { getOpeningBuiltinData, validateOpeningRandomState } from '@daoyuan/card-data/opening';
import { drawOpeningFortunes, drawOpeningSpiritRoot, getOpeningSelectableFortunes, selectOpeningFortune, setOpeningRandomOptions } from './random';
import { shippedHardDraw } from './persistence/fixtures/shipped-hard-draw';

const ruleError = (code: OpeningIssueCode) => expect.objectContaining({ name: OpeningRuleError.name, code });

describe('original random behavior', () => {
  it.each([
    [0.44, '凡品', '土灵根'], [0.45, '黄品', '土灵根'], [0.75, '玄品', '冰灵根'],
    [0.90, '地品', '冰灵根'], [0.981, '天品', '暗灵根'],
  ])('keeps the grade probability boundaries and grade-specific attribute pools (%s)', (gradeRoll, grade, attribute) => {
    const rolls = [gradeRoll, 0.999];
    const result = drawOpeningSpiritRoot(createOpeningDraft('normal'), '5.3.0', () => Number(rolls.shift()));
    expect(result.random.spiritRootResult).toContain(`${grade} · ${attribute}`);
    expect(result.random.spiritRootRolls).toBe(1);
    expect(validateOpeningRandomState('5.3.0', result)).toEqual([]);
  });
  it('rejects an attribute from another grade even when the card lists it', () => {
    const draft = drawOpeningSpiritRoot(createOpeningDraft('normal'), '5.3.0', () => 0);
    draft.random.spiritRootResult = draft.random.spiritRootResult!.replace('金灵根', '暗灵根');
    expect(validateOpeningRandomState('5.3.0', draft)).toContainEqual({
      field: 'random.spiritRootResult', code: 'spiritRootNotOriginal',
    });
  });
  it.each([['normal', 10], ['hard', 3]] as const)('allows exactly the original %s spirit-root attempts', (mode, count) => {
    let draft = createOpeningDraft(mode);
    for (let index = 0; index < count; index += 1) draft = drawOpeningSpiritRoot(draft, '5.2.0', () => 0);
    expect(() => drawOpeningSpiritRoot(draft, '5.2.0', () => 0)).toThrow(ruleError('spiritRootRollsExhausted'));
    draft.protagonist.name = '林青';
    expect(validateOpeningStart(draft)).toEqual([]);
  });
  it.each([['simple', 10, 12], ['normal', 10, 10], ['hard', 5, 5]] as const)('preserves %s candidate count and fortune attempts', (mode, count, draws) => {
    let draft = createOpeningDraft(mode);
    for (let index = 0; index < draws; index += 1) draft = drawOpeningFortunes(draft, '5.3.0', () => 0);
    expect(draft.random.candidates).toHaveLength(count);
    expect(draft.random.selected).toEqual([]);
    if (mode !== 'simple') expect(() => drawOpeningFortunes(draft, '5.3.0', () => 0)).toThrow(ruleError('fortuneRollsExhausted'));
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
  it('replaces a selected fortune with the same-named one from another pool, and deselects only the exact one', () => {
    // 5.6.0 lists this name in both the standard and the intimacy pool.
    const draft = setOpeningRandomOptions(createOpeningDraft(), { customSelection: true, ero: true });
    const [standard, extra] = (['normal', 'ero'] as const).map((kind) => getOpeningSelectableFortunes(draft, '5.6.0')
      .find((entry) => entry.kind === kind && entry.fortune.name.includes('吞噬进化'))!);
    expect(standard!.fortune.name).toBe(extra!.fortune.name);
    const first = selectOpeningFortune(draft, standard!, '5.6.0');
    const second = selectOpeningFortune(first, extra!, '5.6.0');
    expect(second.random.selected).toEqual([extra]);
    expect(selectOpeningFortune(second, extra!, '5.6.0').random.selected).toEqual([]);
  });
  it('keeps free-choice candidates isolated from picks and drops choices when their pool is disabled', () => {
    const draft = setOpeningRandomOptions(createOpeningDraft(), { customSelection: true, ero: true });
    const pool = getOpeningSelectableFortunes(draft, '5.6.0');
    const extra = pool.find((candidate) => candidate.kind === 'ero')!;
    const picked = selectOpeningFortune(draft, extra, '5.6.0');
    picked.random.selected[0]!.fortune.name = 'Edited';
    expect(getOpeningSelectableFortunes(picked, '5.6.0')).toBe(pool);
    expect(extra.fortune.name).not.toBe('Edited');
    const standardOnly = setOpeningRandomOptions(draft, { ero: false });
    expect(() => selectOpeningFortune(standardOnly, extra, '5.6.0')).toThrow(ruleError('fortuneUnavailable'));
  });

  it('allows original simple-mode multi-selection but never accepts Workshop fortunes as random candidates', () => {
    let draft = setOpeningRandomOptions(createOpeningDraft(), { customSelection: true });
    const choices = getOpeningSelectableFortunes(draft, '5.3.0');
    draft = selectOpeningFortune(draft, choices[0]!, '5.3.0');
    draft = selectOpeningFortune(draft, choices[1]!, '5.3.0');
    expect(draft.random.selected).toHaveLength(2);
    expect(() => selectOpeningFortune(draft, { fortune: { name: 'MOD 气运', description: '玩家内容' }, kind: 'normal', isTrue: false }, '5.3.0'))
      .toThrow(ruleError('fortuneUnavailable'));
    draft.random.candidates = [{ fortune: { name: 'MOD 气运', description: '玩家内容' }, kind: 'normal', isTrue: false }];
    expect(validateOpeningRandomState('5.3.0', draft).some((issue) => issue.field === 'random')).toBe(true);
  });
  it.each(['cheat', 'customSelection', 'spiritRootRolls'] as const)('reports the %s rule once when composing start and pool validation', (field) => {
    const draft = drawOpeningSpiritRoot(createOpeningDraft('hard'), '5.3.0', () => 0);
    draft.protagonist.name = '林青';
    if (field === 'spiritRootRolls') draft.random.spiritRootRolls = 4;
    else draft.random[field] = true;
    const issues = [...validateOpeningStart(draft), ...validateOpeningRandomState('5.3.0', draft)];
    expect(issues.filter((issue) => issue.field === `random.${field}`)).toHaveLength(1);
  });
  it('lets a saved 5.7.1 hard-mode draft with ten candidates continue after the player resets the draw', () => {
    const draft = createOpeningDraft('hard');
    draft.protagonist.name = '林青';
    draft.random = shippedHardDraw('5.7.1');
    const issues = (value: typeof draft) => [...validateOpeningStart(value, '5.7.1'), ...validateOpeningRandomState('5.7.1', value)];
    // A new opening follows the 5.7 rules, and a draw never builds on candidates they refuse.
    expect(issues(draft)).toEqual([{ field: 'random.candidates', code: 'unverifiedFortuneCandidates' }]);
    expect(() => drawOpeningFortunes(draft, '5.7.1')).toThrow(ruleError('unverifiedFortuneCandidates'));
    // Turning the extra fortunes off keeps the standard choice; the next draw follows the 5.7 rules.
    const reset = setOpeningRandomOptions(draft, { ero: false }, '5.7.1');
    expect(reset.random.selected).toEqual([draft.random.selected[0]]);
    expect(issues(reset)).toEqual([]);
    const drawn = drawOpeningFortunes(setOpeningRandomOptions(reset, { ero: true }, '5.7.1'), '5.7.1');
    expect(drawn.random.candidates).toHaveLength(5);
    expect(issues(drawn)).toEqual([]);
  });
  it('rejects a hard-mode locked true fortune before consuming another draw', () => {
    const draft = createOpeningDraft('hard');
    const fortune = getOpeningBuiltinData('5.3.0').trueFortunePresets[0]!;
    const locked = { fortune: { name: fortune.name, description: fortune.desc }, kind: 'normal' as const, isTrue: true };
    draft.random.candidates = [locked]; draft.random.selected = [locked]; draft.random.fortuneRolls = 1;
    expect(() => drawOpeningFortunes(draft, '5.3.0')).toThrow(ruleError('trueFortunesUnavailable'));
    expect(draft.random.fortuneRolls).toBe(1);
  });
});
