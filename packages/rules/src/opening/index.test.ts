import { describe, expect, it } from 'vitest';
import {
  applyOpeningAtom,
  applyOpeningPreset,
  switchOpeningMode,
  OPENING_SHARED_PROFILE_FIELDS,
  validateOpeningStart,
} from './index';
import {
  createOpeningDraft,
} from '@daoyuan/domain/opening/draft';
import type { OpeningPartialValues, OpeningPresetData } from '@daoyuan/domain/opening/contracts';

const entryId = 'entry_00000000-0000-7000-8000-000000000001';
const partial = (values: OpeningPartialValues): OpeningPresetData => ({ entryId, displayName: '局部组合', scope: 'partial', values });

describe('opening draft application', () => {
  it('replaces scalars, keeps omitted fields, appends list items and never edits its inputs', () => {
    const current = createOpeningDraft();
    current.protagonist.appearance = '原容貌';
    current.protagonist.techniques = [{ name: '旧功法', description: '旧说明' }];
    const before = structuredClone(current);
    const result = applyOpeningPreset(current, partial({ protagonist: { gender: '女', appearance: '', techniques: [{ name: '新功法', description: '新说明', proficiency: 0 }] } }));
    expect(result.draft.protagonist).toMatchObject({ race: '人族', gender: '女', appearance: '', techniques: [{ name: '旧功法', description: '旧说明' }, { name: '新功法', description: '新说明', proficiency: 0 }] });
    expect(current).toEqual(before);
    expect(result.previous).toEqual(before);
  });
  it('collects even identical-name conflicts and applies nothing until every choice is resolved', () => {
    const current = createOpeningDraft();
    current.protagonist.fortunes = [{ name: '天命', description: '同文' }, { name: '剑骨', description: '旧文' }];
    const preset = partial({ protagonist: { gender: '女', fortunes: [{ name: '天命', description: '同文' }, { name: '剑骨', description: '新文' }, { name: '福缘', description: '追加' }] } });
    const pending = applyOpeningPreset(current, preset);
    expect(pending.conflicts.map((conflict) => conflict.name)).toEqual(['天命', '剑骨']);
    expect(pending.draft).toBe(current);
    expect(pending.changed).toBe(false);
    const accepted = applyOpeningPreset(current, preset, { resolutions: { 'protagonist.fortunes:天命': 'keep', 'protagonist.fortunes:剑骨': 'replace' } });
    expect(accepted.draft.protagonist.fortunes).toEqual([{ name: '天命', description: '同文' }, { name: '剑骨', description: '新文' }, { name: '福缘', description: '追加' }]);
  });
  it('does not create undo records when all fields are skipped or existing items are kept', () => {
    const current = createOpeningDraft('hard');
    const result = applyOpeningPreset(current, partial({ protagonist: { spiritRoot: '自选灵根', fortunes: [{ name: '福缘', description: '' }] }, companions: [{ name: '洛璃' }] }));
    expect(result.skipped.map((issue) => issue.field)).toEqual(['protagonist.spiritRoot', 'protagonist.fortunes', 'companions']);
    expect(result.previous).toBeNull();
    const simple = createOpeningDraft();
    simple.companions = [{ name: '洛璃' }];
    expect(applyOpeningPreset(simple, partial({ companions: [{ name: '洛璃' }] }), { resolutions: { 'companions:洛璃': 'keep' } }).changed).toBe(false);
  });
  it('resets complete lists and random session while applying only fields allowed by its adopted mode', () => {
    const current = createOpeningDraft();
    current.companions = [{ name: '旧人' }];
    current.random.fortuneRolls = 5;
    const result = applyOpeningPreset(current, { entryId, displayName: '新局', scope: 'complete', values: { mode: 'normal', protagonist: { name: '新主角', realm: '化神', spiritRoot: '手动' } } });
    expect(result.draft).toMatchObject({ mode: 'normal', protagonist: { name: '新主角', realm: '未修炼', race: '人族', spiritRoot: '', fortunes: [], techniques: [] }, companions: [], opening: { kind: 'generated', scene: '' }, random: { fortuneRolls: 0, spiritRootRolls: 0, spiritRootResult: null } });
    expect(result.skipped).toHaveLength(2);
    expect(result.previous).toEqual(current);
  });
  it('applies current-companion fields and resolves rename collision by retaining the edited final person', () => {
    const current = createOpeningDraft();
    current.companions = [{ name: '甲', clothing: '青衣', backstory: '甲的经历' }, { name: '乙', clothing: '白衣' }];
    const preset = partial({ companion: { name: '乙', clothing: '红衣' } });
    expect(applyOpeningPreset(current, preset).skipped).toEqual([expect.objectContaining({ field: 'companion' })]);
    expect(applyOpeningPreset(current, preset, { companionIndex: 0 }).changed).toBe(false);
    const result = applyOpeningPreset(current, preset, { companionIndex: 0, resolutions: { 'companion.name:乙': 'replace' } });
    expect(result.draft.companions).toEqual([{ name: '乙', clothing: '红衣', backstory: '甲的经历' }]);
  });
  it('selecting a protagonist profile does not import cultivation lists; scalar cross-target is explicit', () => {
    const current = createOpeningDraft();
    current.companions = [{ name: '道侣' }];
    const result = applyOpeningAtom(current, 'protagonist', { name: '林青', fortunes: [{ name: '不应导入', description: '' }] });
    expect(result.draft.protagonist.fortunes).toEqual([]);
    const realm = applyOpeningAtom(current, 'companions.realm', '金丹', { target: 'protagonist' });
    expect(realm.draft.protagonist.realm).toBe('金丹');
    expect(realm.draft.companions).toEqual(current.companions);
    expect(() => applyOpeningAtom(current, 'protagonist.spiritRoot', '火灵根', { target: 'companion', companionIndex: 0 }))
      .toThrow(expect.objectContaining({ code: 'fieldTargetMismatch' }));
  });
  it('replaces opening semantics without retaining an invisible second body', () => {
    const current = createOpeningDraft();
    const result = applyOpeningAtom(current, 'opening', { kind: 'fixed', text: '山门初见。' });
    expect(result.draft.opening).toEqual({ kind: 'fixed', text: '山门初见。' });
    expect(result.previous?.opening).toEqual({ kind: 'generated', scene: '' });
  });
  it('keeps the current draft when selecting the same opening with reordered properties', () => {
    const current = createOpeningDraft();
    current.opening = { text: '山门初见。', kind: 'fixed' };
    const result = applyOpeningAtom(current, 'opening', { kind: 'fixed', text: '山门初见。' });
    expect(result.draft).toBe(current);
    expect(result.previous).toBeNull();
  });
});

describe('mode and start rules', () => {
  it('preserves common profile and techniques during a reversible mode switch', () => {
    const current = createOpeningDraft();
    current.protagonist = { ...current.protagonist, name: '林青', realm: '金丹', spiritRoot: '火灵根', techniques: [{ name: '剑诀', description: '' }], fortunes: [{ name: '福缘', description: '' }] };
    current.companions = [{ name: '洛璃' }];
    current.random = { ...current.random, cheat: true, ero: true, heavy: true, customSelection: true, fortuneRolls: 8 };
    const result = switchOpeningMode(current, 'hard');
    expect(result.draft).toMatchObject({ protagonist: { name: '林青', realm: '未修炼', spiritRoot: '', fortunes: [], techniques: current.protagonist.techniques }, companions: [], random: { cheat: false, ero: false, heavy: false, customSelection: false, fortuneRolls: 0 } });
    expect(result.skipped).toHaveLength(4);
  });
  it.each(['normal', 'hard'] as const)('requires a local spirit-root draw but does not require a fortune in %s mode', (mode) => {
    const draft = createOpeningDraft(mode);
    draft.protagonist.name = '林青';
    expect(validateOpeningStart(draft).map((issue) => issue.field)).toContain('protagonist.spiritRoot');
    draft.random.spiritRootRolls = 1;
    draft.random.spiritRootResult = '凡品 · 金灵根 (杂乱不堪，四/五灵根混杂)';
    expect(validateOpeningStart(draft)).toEqual([]);
  });
});

describe('live draft text', () => {
  it('names the profile field whose text cannot be stored', () => {
    const draft = createOpeningDraft();
    draft.protagonist.name = '林青';
    expect(validateOpeningStart(draft)).toEqual([]);
    draft.protagonist.gender = '女\ud800';
    expect(validateOpeningStart(draft)).toEqual([{ field: 'protagonist.gender', code: 'malformedText' }]);
  });
  it('lets a protagonist and a companion exchange exactly the profile fields both have', () => {
    expect([...OPENING_SHARED_PROFILE_FIELDS].sort()).toEqual(['appearance', 'gender', 'name', 'race', 'realm']);
  });
});

describe('random candidate constraints', () => {
  it.each(['too many', 'duplicate', 'without a draw'] as const)('rejects candidates %s independently of version data', (kind) => {
    const draft = createOpeningDraft(kind === 'without a draw' ? 'simple' : 'hard');
    draft.protagonist.name = '林青';
    draft.random.fortuneRolls = kind === 'without a draw' ? 0 : 1;
    draft.random.customSelection = kind === 'without a draw';
    draft.random.candidates = Array.from({ length: kind === 'too many' ? 6 : kind === 'duplicate' ? 2 : 1 }, (_, index) => ({
      fortune: { name: kind === 'duplicate' ? '重复气运' : `气运-${index}`, description: '' }, kind: 'normal', isTrue: false,
    }));
    expect(validateOpeningStart(draft).filter((issue) => issue.field === 'random.candidates')).toHaveLength(1);
  });
});
