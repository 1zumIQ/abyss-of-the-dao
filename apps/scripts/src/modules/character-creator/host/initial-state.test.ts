// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createOpeningDraft } from '@daoyuan/catalog/opening/rules';
import { createOpeningStatData, createUnstartedStatData, isUnstartedMvu } from './initial-state';

describe('unstarted MVU and literal-name initialization', () => {
  it('normalizes only missing engine defaults and rejects progressed or unknown data', () => {
    expect(isUnstartedMvu({ stat_data: {} })).toBe(true);
    expect(isUnstartedMvu({ stat_data: createUnstartedStatData(), unrelatedEngineMetadata: 3 })).toBe(true);
    expect(isUnstartedMvu({ stat_data: { 主角: { 修为: '0' } } })).toBe(false);
    expect(isUnstartedMvu({ stat_data: { 主角: { 姓名: '已游玩' } } })).toBe(false);
    expect(isUnstartedMvu({ stat_data: { unknownSavedField: true } })).toBe(false);
    expect(isUnstartedMvu({})).toBe(false);
    const engineInitial = createUnstartedStatData(); engineInitial.世界.遭遇冷却 = 15;
    expect(isUnstartedMvu({ stat_data: engineInitial })).toBe(true);
    engineInitial.世界.遭遇冷却 = 14;
    expect(isUnstartedMvu({ stat_data: engineInitial })).toBe(false);
    engineInitial.世界.遭遇冷却 = 20;
    expect(isUnstartedMvu({ stat_data: engineInitial })).toBe(true);
    engineInitial.世界.遭遇冷却 = 19;
    expect(isUnstartedMvu({ stat_data: engineInitial })).toBe(false);
  });
  it('builds clean records with literal names and preserves specified proficiency zero', () => {
    const draft = createOpeningDraft('simple'); draft.protagonist.name = '青禾';
    draft.protagonist.techniques = [{ name: '太.初诀', description: '运转周天', proficiency: 0 }];
    draft.protagonist.fortunes = [{ name: '先天道体', description: '道韵自生' }];
    draft.companions = [{ name: '月[明]', realm: '筑基初期', race: '妖族' }];
    const result = createOpeningStatData(draft);
    expect(result).toHaveProperty(['主角', '功法', '太.初诀', '熟练度'], 0);
    expect(result).toHaveProperty(['道侣', '月[明]', '境界'], '筑基初期');
    expect(result).toHaveProperty(['道侣', '月[明]', '亲密'], 100);
    expect(result).not.toHaveProperty(['主角', '气运', '先天道体', '剩余次数']);
  });
});
