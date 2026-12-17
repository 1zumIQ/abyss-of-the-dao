import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildFortuneData, extractFortunePresetsFromSource } from './fortune-extractor';

function sourceWithCreationScript(replaceString: string) {
  return {
    data: {
      extensions: {
        regex_scripts: [
          {
            scriptName: '开局创造人物2',
            replaceString,
          },
        ],
      },
    },
  };
}

describe('fortune extractor', () => {
  it('rejects executable expressions even if they would produce a valid preset', () => {
    const source = sourceWithCreationScript(`
      const trueFortunePresets = [{ name: 'First', desc: String('computed') }];
    `);
    expect(() => extractFortunePresetsFromSource(source)).toThrow(/literal/u);
  });

  it('extracts ordered fortune pools from the creation script', () => {
    const source = sourceWithCreationScript(`
      const trueFortunePresets = [
        { name: "真·机缘", desc: "更容易撞见高阶机缘。" },
      ];
      const restrictedFortunePresets = [
        { name: "稳扎稳打", desc: "修行速度稳定。" },
      ];
      const femaleEroPresets = [
        { name: "桃花照命", desc: "社交剧情更易展开。" },
      ];
      const neutralEroPresets = [
        { name: "阴阳流转", desc: "体质可随境遇变化。" },
      ];
      const maleEroPresets = [
        { name: "赤阳命格", desc: "阳属性功法更易精进。" },
      ];
      const heavyEroFemalePresets = [
        { name: "红尘劫", desc: "情劫叙事更沉重。" },
      ];
      const heavyEroPresets = [
        { name: "苦厄身", desc: "代价类机缘更常出现。" },
      ];
      const allEroPresets = [...femaleEroPresets, ...maleEroPresets];
    `);

    const fortunes = extractFortunePresetsFromSource(source);

    expect(fortunes.map((fortune) => [fortune.id, fortune.category, fortune.name])).toEqual([
      [1, 'true', '真·机缘'],
      [2, 'restricted', '稳扎稳打'],
      [3, 'female', '桃花照命'],
      [4, 'neutral', '阴阳流转'],
      [5, 'male', '赤阳命格'],
      [6, 'heavy-female', '红尘劫'],
      [7, 'heavy', '苦厄身'],
    ]);
  });

  it('builds category statistics without duplicating aggregate arrays', () => {
    const source = sourceWithCreationScript(`
      const trueFortunePresets = [{ name: "真·机缘", desc: "更容易撞见高阶机缘。" }];
      const restrictedFortunePresets = [{ name: "稳扎稳打", desc: "修行速度稳定。" }];
      const femaleEroPresets = [];
      const neutralEroPresets = [];
      const maleEroPresets = [];
      const heavyEroFemalePresets = [];
      const heavyEroPresets = [];
      const allEroPresets = [...trueFortunePresets, ...restrictedFortunePresets];
    `);

    const data = buildFortuneData(source, new Date('2026-07-03T00:00:00.000Z'), 'v52');

    expect(data).toMatchObject({
      schemaVersion: 1,
      sourceVersion: 'v52',
      generatedAt: '2026-07-03T00:00:00.000Z',
      stats: {
        fortuneCount: 2,
        byCategory: {
          true: 1,
          restricted: 1,
        },
      },
    });
    expect(data.categories.map((category) => category.id)).toEqual(['true', 'restricted']);
  });

  it('appends both companion pools in root order without moving the original presets', () => {
    const source = JSON.parse(fs.readFileSync('data/cards/5.7.0/source.json', 'utf8')) as unknown;
    const data = buildFortuneData(source, new Date(0), 'v57');
    expect(data.stats).toMatchObject({ fortuneCount: 769, byCategory: { tiandao: 10, jiuqi: 10 } });
    expect(data.fortunes[748]).toMatchObject({ id: 749, category: 'heavy' });
    const companions = data.fortunes.slice(749);
    expect(new Set(companions.map((item) => item.spiritRoot)).size).toBe(20);
    expect(companions[0]).toMatchObject({
      id: 750, category: 'tiandao', spiritRoot: '时空灵根', name: '天·杂鱼读档—重来一次吧',
    });
    expect(companions[10]).toMatchObject({
      id: 760, category: 'jiuqi', spiritRoot: '彼岸灵根', name: '玖·彼岸花开—赖床护命',
    });
    expect(companions.every((item) => item.description.includes('仅限一次'))).toBe(true);
  });

  it('rejects incomplete companion mappings', () => {
    const source = sourceWithCreationScript(`const spiritRootConfig = {
      normalTiandao: ["时空灵根"], jiuqiTiandao: ["彼岸灵根"],
      tiandaoBonusFortunes: {}, jiuqiBonusFortunes: {}
    };`);
    expect(() => extractFortunePresetsFromSource(source)).toThrow('Invalid root mapping');
  });

  it('extracts the full current v52 fortune library from the source card', () => {
    const source = JSON.parse(fs.readFileSync('data/cards/5.2.0/source.json', 'utf8')) as unknown;
    const data = buildFortuneData(source, new Date('2026-07-03T00:00:00.000Z'), 'v52');

    expect(data.stats.fortuneCount).toBe(749);
    expect(data.stats.byCategory).toMatchObject({
      true: 199,
      restricted: 113,
      female: 119,
      neutral: 42,
      male: 136,
      heavy: 124,
      'heavy-female': 16,
    });
    expect(data.fortunes[0]).toMatchObject({
      id: 1,
      category: 'true',
      name: '真·天命反派',
    });
  });
});
