// @vitest-environment node

import { describe, expect, it } from 'vitest';
import * as z from 'zod';
import { createOpeningDraft, openingDraftSchema } from '@daoyuan/domain/opening/draft';
import { HostOperationEndedError } from '@daoyuan/tavern-runtime/host-operations';
import type { CreatorMessageKey } from '../i18n';
import { prepareOpeningMvu } from './mvu-update';
import { jsonObjectSchema } from '../persistence/contracts';
import { createMvuValidator } from './fixtures/mvu-validator';

const technique = z.object({ 描述: z.string().prefault(''), 类型: z.string().prefault('未知'),
  境界: z.string().prefault('未入门'), 熟练度: z.number().min(0).max(100).prefault(0) });
const schema = z.looseObject({
  主角: z.looseObject({ 姓名: z.string(), 性别: z.enum(['男', '女', '未知']),
    境界: z.string(), 灵根: z.string(), 功法: z.record(z.string(), technique),
    气运: z.record(z.string(), z.object({ 效果: z.string().prefault(''), 类型: z.string().prefault('被动') })) }),
  道侣: z.record(z.string(), z.looseObject({ 性别: z.string().prefault('未知'),
    境界: z.string().prefault('未知'), 亲密: z.number().prefault(100),
    外观: z.object({ 整体: z.string().prefault('') }).prefault({}) })),
});
const signal = new AbortController().signal;
function fixture() {
  const draft = createOpeningDraft('simple');
  draft.protagonist.name = '青禾'; draft.protagonist.appearance = '青衫';
  const variables = { initialized_lorebooks: { 原卡: [] }, stat_data: {
    世界: { 遭遇冷却: 15 }, 主角: { 姓名: '未知', 性别: '未知', 境界: '凡人（DC:0）', 灵根: '未知',
      种族: '人族', 外貌: { 形态模式: '人形', 整体: '' }, 衣着: {}, 饰品: {}, 体质: {},
      修为: 0, 功法: {}, 气运: {} }, 道侣: {} } };
  return { draft, variables };
}

describe('opening MVU same-path updates', () => {
  it('accepts the reported extended shape and preserves it without mapping appearance', async () => {
    const { draft, variables } = fixture();
    const original = structuredClone(variables);
    const result = await prepareOpeningMvu(variables, draft, createMvuValidator(schema), signal);
    expect(result.statData).toEqual({ ...original.stat_data, 主角: { ...original.stat_data.主角, 姓名: '青禾' } });
    expect(result.skipped).toEqual([expect.stringContaining('主角.容貌')]);
    expect(variables).toEqual(original);
  });
  it('skips wrong types, rejected enum values, and catch/coercion replacements', async () => {
    const { draft, variables } = fixture();
    draft.protagonist.gender = '自定义'; draft.protagonist.realm = '不可用';
    const input = { ...variables, stat_data: { ...variables.stat_data,
      主角: { ...variables.stat_data.主角, 容貌: {} } } };
    const currentSchema = schema.extend({ 主角: schema.shape.主角.extend({ 境界: z.literal('凡人（DC:0）').catch('凡人（DC:0）') }) });
    const result = await prepareOpeningMvu(input, draft, createMvuValidator(currentSchema), signal);
    expect(result.statData.主角).toMatchObject({ 姓名: '青禾', 性别: '未知', 境界: '凡人（DC:0）', 容貌: {} });
    expect(result.skipped).toEqual(expect.arrayContaining([
      expect.stringContaining('主角.性别'), expect.stringContaining('主角.容貌'), expect.stringContaining('主角.境界'),
    ]));
  });
  it('uses schema defaults for new literal-name entries and preserves existing progress and extensions', async () => {
    const { draft, variables } = fixture();
    const name = '月.[明]"\\\n\t\r华';
    const techniqueName = '太.\n初\t诀\r"\\终';
    draft.protagonist.techniques = [{ name: techniqueName, description: '运转周天', proficiency: 0 }];
    draft.companions = [{ name, realm: '筑基', appearance: '青衫' }, { name: '新人', realm: '金丹' }];
    const input = { ...variables, stat_data: { ...variables.stat_data,
      道侣: { [name]: { 性别: '女', 境界: '炼气', 亲密: 23, 外观: { 整体: '原有外观' }, 扩展: true } } } };
    const result = await prepareOpeningMvu(input, openingDraftSchema.parse(draft), createMvuValidator(schema), signal);
    expect(result.statData).toHaveProperty(['主角', '功法', techniqueName], { 描述: '运转周天', 类型: '未知', 境界: '未入门', 熟练度: 0 });
    expect(result.statData).toHaveProperty(['道侣', name], { 性别: '女', 境界: '筑基', 亲密: 23, 外观: { 整体: '原有外观' }, 扩展: true });
    expect(result.statData).toHaveProperty(['道侣', '新人'], { 性别: '未知', 境界: '金丹', 亲密: 100, 外观: { 整体: '' } });
    expect(result.skipped).toContainEqual(expect.stringContaining(`${name}.外观`));
  });
  it('initializes own named records that also exist on Object.prototype', async () => {
    const { draft, variables } = fixture();
    draft.protagonist.techniques = [{ name: 'toString', description: '运转周天' }];
    draft.protagonist.fortunes = [{ name: 'hasOwnProperty', description: '福缘深厚' }];
    draft.companions = [{ name: 'valueOf', realm: '筑基' }];
    const result = await prepareOpeningMvu(variables, openingDraftSchema.parse(draft), createMvuValidator(schema), signal);
    expect(result.statData).toHaveProperty(['主角', '功法'], {
      toString: { 描述: '运转周天', 类型: '未知', 境界: '未入门', 熟练度: 0 },
    });
    expect(result.statData).toHaveProperty(['主角', '气运'], {
      hasOwnProperty: { 效果: '福缘深厚', 类型: '被动' },
    });
    expect(result.statData).toHaveProperty(['道侣'], {
      valueOf: { 性别: '未知', 境界: '筑基', 亲密: 100, 外观: { 整体: '' } },
    });
    expect(result.skipped).toEqual([expect.stringContaining('主角.容貌')]);
  });
  it('does not write unvalidated fields when no Zod command listener accepts them', async () => {
    const { draft, variables } = fixture();
    const result = await prepareOpeningMvu(variables, draft, async () => {}, signal);
    expect(result.statData).toEqual(variables.stat_data);
    expect(result.skipped).toContainEqual(expect.stringContaining('主角.姓名'));
  });
  it('issues no further field validation once its opening has ended', async () => {
    const { draft, variables } = fixture();
    const opening = new AbortController();
    const ended = new HostOperationEndedError('session-invalid');
    const validate = createMvuValidator(schema);
    let calls = 0;
    const result = prepareOpeningMvu(variables, draft, async (...args) => {
      calls += 1;
      await validate(...args);
      opening.abort(ended);
    }, opening.signal);
    await expect(result).rejects.toBe(ended);
    expect(calls).toBe(1);
  });
  it('reports missing MVU separately from an already opened chat', async () => {
    await expect(prepareOpeningMvu({}, createOpeningDraft(), createMvuValidator(schema), signal)).rejects
      .toMatchObject({ key: 'MVU variables for this opening are not initialized. Check MVU and the variable script before retrying.' satisfies CreatorMessageKey });
  });
  it('decodes the variable tree once however many fields it validates on isolated copies', async () => {
    const { draft, variables } = fixture();
    draft.protagonist.techniques = [{ name: '太初诀', description: '运转周天', proficiency: 3 }];
    draft.companions = [{ name: '明月', realm: '筑基', appearance: '青衫' }];
    const candidates: unknown[] = [];
    const validate = createMvuValidator(schema);
    // Count every run of the variable-tree schema.
    const tree = jsonObjectSchema as unknown as { _zod: { run: (...args: unknown[]) => unknown } };
    const run = tree._zod.run;
    let runs = 0;
    let native = false;
    tree._zod.run = (...args) => { if (!native) runs += 1; return run.apply(tree._zod, args); };
    try {
      const result = await prepareOpeningMvu(variables, draft, async (candidate, commands) => {
        candidates.push(candidate);
        // The fixture's own Zod stands in for native MVU and is not counted.
        native = true;
        try { await validate(candidate, commands); } finally { native = false; }
      }, signal);
      expect(result.statData).toMatchObject({ 主角: { 姓名: '青禾', 功法: { 太初诀: { 熟练度: 3 } } }, 道侣: { 明月: { 境界: '筑基' } } });
    } finally { tree._zod.run = run; }
    // The input, its stat_data and the result; no validated field decodes the tree again.
    expect(runs).toBe(3);
    expect(candidates.length).toBeGreaterThan(4);
    // Each validation mutates its own copy, never another's or the result's.
    expect(new Set(candidates).size).toBe(candidates.length);
  });
});

it.each([true, false])('writes the 5.7 companion effect with counter support %s', async (supported) => {
  const { variables, draft } = fixture();
  draft.protagonist.spiritRoot = '时空灵根';
  const current = schema.extend({ 主角: schema.shape.主角.extend({
    气运: z.record(z.string(), z.object({
      效果: z.string().prefault(''),
      ...(supported ? { 剩余次数: z.number().nullable().prefault(null) } : {}),
    })),
  }) });
  const result = await prepareOpeningMvu(variables, draft, createMvuValidator(current), signal, '5.7.0');
  const path = ['主角', '气运', '天·杂鱼读档—重来一次吧'];
  expect(result.statData).toHaveProperty([...path, '效果'], expect.stringContaining('仅限一次'));
  if (supported) expect(result.statData).toHaveProperty([...path, '剩余次数'], 1);
  else expect(result.statData).not.toHaveProperty([...path, '剩余次数']);
});
