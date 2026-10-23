// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createOpeningDraft } from '@daoyuan/catalog/opening/rules';
import { createOpeningSettingEntries } from './opening-setting';

describe('opening setting prose', () => {
  it('renders Chinese character, technique, fortune and companion facts without losing user text', () => {
    const draft = createOpeningDraft('simple');
    Object.assign(draft.protagonist, {
      name: '青禾', gender: '女', race: '人族', appearance: '青衫\n腰悬旧玉',
      identity: '游方散修', realm: '筑基', spiritRoot: '木灵根',
      techniques: [
        { name: '长春诀', description: '第一式：吐纳。\n第二式：归元。', type: '心法', realm: '入门', proficiency: 0 },
        { name: '御风术', description: '踏风而行。' },
      ],
      fortunes: [{ name: '天缘', description: '故人曾说：“莫忘来路。”' }, { name: '道体', description: '亲近草木。' }],
    });
    draft.companions = [{ name: '明月', gender: '女', race: '妖族', realm: '金丹', age: '百岁',
      appearance: '银发', clothing: '白衣', personality: '沉静', abilities: '御剑', backstory: '曾在山中相救。' },
    { name: '清霜', backstory: '同行故友。' }];
    const entries = createOpeningSettingEntries(draft);
    const text = entries.map((entry) => entry.content).join('\n\n');
    for (const fact of [
      '姓名: 青禾', '性别: 女', '种族: 人族', '容貌: 青衫\n腰悬旧玉', '身份: 游方散修', '修为: 筑基', '灵根: 木灵根',
      '【青禾的主修功法-长春诀】', '类型: 心法', '境界: 入门', '熟练度: 0',
      '第一式：吐纳。\n第二式：归元。', '【青禾的主修功法-御风术】\n踏风而行。',
      '【青禾的天道气运-天缘】\n故人曾说：“莫忘来路。”', '【青禾的天道气运-道体】\n亲近草木。',
      '【user的天定道侣-明月】', '种族: 妖族', '修为: 金丹', '年龄: 百岁', '容貌: 银发', '衣着: 白衣',
      '性情: 沉静', '功法能力: 御剑', '羁绊渊源: 曾在山中相救。', '【user的天定道侣-清霜】', '羁绊渊源: 同行故友。',
    ]) expect(text).toContain(fact);
    expect(entries.map((entry) => entry.comment)).toEqual([
      '青禾-人物设定', '青禾-功法设定-长春诀', '青禾-功法设定-御风术',
      '青禾-气运命格-天缘', '青禾-气运命格-道体', '天命道侣-明月', '天命道侣-清霜',
    ]);
    expect(entries.find((entry) => entry.comment === '青禾-功法设定-长春诀')?.content).not.toContain('御风术');
    expect(text).not.toMatch(/"(?:protagonist|companions|techniques|fortunes)"|undefined|\\n/u);
  });

  it('omits absent optional facts and empty lists instead of inventing settings', () => {
    const draft = createOpeningDraft('simple'); draft.protagonist.name = '林青';
    const entries = createOpeningSettingEntries(draft);
    const text = entries.map((entry) => entry.content).join('\n\n');
    expect(text).toContain('姓名: 林青');
    expect(text).not.toMatch(/主修功法|天道气运|天定道侣|衣着:|羁绊渊源:|undefined/u);
  });

  it('uses the selected random results rather than stale manual spirit root and fortunes', () => {
    const draft = createOpeningDraft('hard'); draft.protagonist.name = '林青';
    draft.protagonist.spiritRoot = '旧手填灵根';
    draft.protagonist.fortunes = [{ name: '旧手填气运', description: '不可使用' }];
    draft.random.spiritRootResult = '木火双灵根';
    draft.random.selected = [{ fortune: { name: '天缘', description: '缘法深厚' }, kind: 'normal', isTrue: false }];
    const entries = createOpeningSettingEntries(draft);
    const text = entries.map((entry) => entry.content).join('\n\n');
    expect(text).toContain('灵根: 木火双灵根'); expect(text).toContain('【林青的天道气运-天缘】\n缘法深厚');
    expect(text).not.toContain('旧手填');
  });
});
