import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import {
  getOpeningEffectiveFortunes,
  getOpeningEffectiveSpiritRoot,
  type OpeningDraft,
} from '@daoyuan/catalog/opening/rules';

// v52/v53 share this ZOD initialization. Only absent default fields normalize;
// coercions, unknown fields and progressed values are never accepted as a new chat.
export function createUnstartedStatData() {
  const craft = () => ({ 阶级: '未入门', 熟练度: 0, 成功率: 0, 次数: 0 });
  return {
    世界: { 当前时间: '未知', 当前地点: '未知', 危机程度: '无', 遭遇冷却: 0, 动向: {} },
    主角: {
      姓名: '未知', 性别: '未知', 容貌: '未知', 身形: '未知', 衣着: '未知',
      境界: '凡人（DC:0）', 宗门: '无', 宗门贡献: 0, 所在界: '玄天界',
      生命: 100, 精血: 100, 灵力: 100, 修为: 0, 神识: 100, 道心: 50,
      神念: '无', 气运: {}, 灵根: '未知', 状态: '无异常',
      炼丹: craft(), 炼器: craft(), 储物袋: {}, 功法: {}, 器物: {},
    },
    道侣: {}, 灵宠: {}, 人物: {}, 机遇: {}, 绝色榜: {}, 玉简: {}, $器灵台词: [],
  };
}

function containsOnlyDefaults(input: unknown, defaults: unknown): boolean {
  if (Array.isArray(defaults)) return Array.isArray(input) && input.length === 0;
  if (defaults && typeof defaults === 'object') {
    const parsed = z.record(z.string(), z.unknown()).safeParse(input);
    if (!parsed.success) return false;
    return Object.entries(parsed.data).every(([key, value]) => Object.hasOwn(defaults, key)
      && containsOnlyDefaults(value, Reflect.get(defaults, key)));
  }
  return input === defaults;
}

export function isUnstartedMvu(input: unknown): boolean {
  const parsed = z.object({ stat_data: z.unknown() }).safeParse(input);
  if (!parsed.success) return false;
  // Source [initvar] starts at 20; ZOD registration later clamps it to 15.
  // Empty schema initialization and the original editor's reset use 0.
  return [0, 15, 20].some((cooldown) => {
    const defaults = createUnstartedStatData();
    defaults.世界.遭遇冷却 = cooldown;
    return containsOnlyDefaults(parsed.data.stat_data, defaults);
  });
}

export function createOpeningStatData(draft: OpeningDraft): Record<string, unknown> {
  const initial = createUnstartedStatData();
  const p = draft.protagonist;
  return {
    ...initial,
    主角: {
      ...initial.主角,
      姓名: p.name, 性别: p.gender || '未知', 容貌: p.appearance || '未知',
      境界: p.realm || '未修炼', 灵根: getOpeningEffectiveSpiritRoot(draft) || '未知',
      功法: Object.fromEntries(p.techniques.map((item) => [item.name, {
        描述: item.description, 类型: item.type || '未知', 境界: item.realm || '未入门',
        熟练度: item.proficiency ?? 0,
      }])),
      气运: Object.fromEntries(getOpeningEffectiveFortunes(draft).map((item) => [item.name, {
        效果: item.description, 类型: '被动', 使用状态: '常驻', 压制状态: '正常',
      }])),
    },
    道侣: Object.fromEntries(draft.companions.map((item) => [item.name, {
      性别: item.gender || '未知', 种族: item.race || '人族', 境界: item.realm || '未知',
      性格: item.personality || '未知', 外观: item.appearance || '未知',
      神通: item.abilities || '无', 背景: item.backstory || '',
      状态: '正常', 亲密: 100, 生命: 100, 灵力: 100, 修为: 0, 道心: 50,
      身高: '未知', 心声: '无',
    }])),
  };
}

export function createOpeningSetting(draft: OpeningDraft): string {
  return `本聊天开局设定（人物事实）：\n${canonicalizeJson({
    protagonist: { ...draft.protagonist, spiritRoot: getOpeningEffectiveSpiritRoot(draft),
      fortunes: getOpeningEffectiveFortunes(draft) },
    companions: draft.companions,
  })}`;
}
