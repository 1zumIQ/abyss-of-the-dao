import { describe, expect, it } from 'vitest';
import {
  buildCharacterData,
  extractReferenceCharacterOverlays,
  extractImageMapFromDeclaration,
  isCharacterEntry,
  parseCharacterEntry,
} from './data-cleaner';

describe('extractImageMapFromDeclaration', () => {
  it('extracts a string URL map from a const object literal', () => {
    const source = 'const charPortraits = { "林若悠": "new.png", "乔梦玉": "qiao.png" };';
    expect(extractImageMapFromDeclaration(source, 'charPortraits')).toEqual({
      林若悠: 'new.png',
      乔梦玉: 'qiao.png',
    });
  });
});

describe('isCharacterEntry', () => {
  it('keeps character entries and excludes non-character lore', () => {
    expect(isCharacterEntry({ comment: '详细人物:林若悠' })).toBe(true);
    expect(isCharacterEntry({ comment: '妖族人物：敖凌霜' })).toBe(true);
    expect(isCharacterEntry({ comment: '地点详情：中央神州' })).toBe(false);
    expect(isCharacterEntry({ comment: '势力详情：广寒宫' })).toBe(false);
    expect(isCharacterEntry({ comment: '详细物品:小绿瓶' })).toBe(false);
    expect(isCharacterEntry({ comment: '详细灵宠:啼魂兽' })).toBe(false);
  });
});

describe('parseCharacterEntry', () => {
  it('parses bold-label character text', () => {
    const character = parseCharacterEntry(
      {
        id: 2,
        comment: '详细人物:林若悠',
        enabled: true,
        keys: ['林若悠', '玉灵宫圣女', '空明幻体'],
        content: [
          '**姓名**：林若悠',
          '**身份**：玉灵宫圣女',
          '**境界**：玄仙初期',
          '**种族**：人族',
          '**外貌**：墨黑软发。',
          '**能力**：空明幻体。',
          '**性格**：天然呆。',
          '**事迹**：误入上古穷奇巢穴。',
        ].join('\n'),
      },
      { 林若悠: 'old.png' },
      { 林若悠: 'new.png' },
    );

    expect(character).toMatchObject({
      id: 2,
      name: '林若悠',
      aliases: ['玉灵宫圣女', '空明幻体'],
      affiliation: '玉灵宫圣女',
      gender: '未知',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      images: { v49: 'old.png', v50: 'new.png' },
    });
    expect(character).not.toHaveProperty('personality');
    expect(character).not.toHaveProperty('ability');
    expect(character).not.toHaveProperty('deeds');
  });

  it('parses colon and bullet label formats', () => {
    const character = parseCharacterEntry(
      {
        id: 251,
        comment: '人物详情：乔梦玉',
        enabled: true,
        keys: ['阵天宗宗主', '乔梦玉'],
        content: [
          '人物设定 · 乔梦玉',
          '基础',
          '· 姓名：乔梦玉',
          '· 身份：阵天宗宗主',
          '· 境界：合体后期',
          '· 种族：人族',
          '· 性别：女',
          '外貌',
          '· 人身：身形颀长清瘦。',
        ].join('\n'),
      },
      {},
      { 乔梦玉: 'qiao.png' },
    );

    expect(character.name).toBe('乔梦玉');
    expect(character.affiliation).toBe('阵天宗宗主');
    expect(character.gender).toBe('女');
    expect(character.world).toBe('玄天界');
    expect(character.realmTier).toBe('合体期');
    expect(character.images.v50).toBe('qiao.png');
  });

  it('does not include adjacent inline fields in the character name', () => {
    const character = parseCharacterEntry(
      {
        id: 312,
        comment: '人物详情：宫银叶',
        enabled: true,
        keys: ['宫银叶'],
        content: '姓名：宫银叶 年龄：24岁\n境界：金丹期',
      },
      {},
      { 宫银叶: 'gong.png' },
    );

    expect(character.name).toBe('宫银叶');
    expect(character.images.v50).toBe('gong.png');
  });

  it('uses known headings as field boundaries', () => {
    const character = parseCharacterEntry(
      {
        id: 313,
        comment: '人物详情：青衣',
        enabled: true,
        keys: ['青衣'],
        content: ['姓名：青衣', '境界：大乘期', '## 角色外观', '青色衣裙。'].join('\n'),
      },
      {},
      {},
    );

    expect(character.realm).toBe('大乘期');
    expect(character.rawText).toContain('## 角色外观');
  });

  it('maps compound identity and realm labels', () => {
    const character = parseCharacterEntry(
      {
        id: 314,
        comment: '人物详情：辟易川',
        enabled: true,
        keys: ['辟易川'],
        content: '姓名：辟易川 身份/称号：北境妖王 实力等级：金丹后期',
      },
      {},
      { 辟易川: 'bi.png' },
    );

    expect(character.name).toBe('辟易川');
    expect(character.affiliation).toBe('北境妖王');
    expect(character.realm).toBe('金丹后期');
    expect(character.images.v50).toBe('bi.png');
  });

  it('uses adjacent label-like sections as boundaries', () => {
    const character = parseCharacterEntry(
      {
        id: 315,
        comment: '妖族人物：青衣',
        enabled: true,
        keys: ['青衣'],
        content: ['姓名：青衣', '身份：柳蛇族最高领袖', '生存事迹: 幼年崛起。', '境界：七阶大圆满妖圣'].join(
          '\n',
        ),
      },
      {},
      {},
    );

    expect(character.affiliation).toBe('柳蛇族最高领袖');
    expect(character.realm).toBe('七阶大圆满妖圣');
  });

  it('only extracts the stable base fields and preserves details in raw markdown', () => {
    const character = parseCharacterEntry(
      {
        id: 316,
        comment: '人物详情：林若悠',
        enabled: false,
        keys: ['林若悠', '玉灵宫圣女'],
        content: [
          '## 角色信息',
          '姓名：林若悠',
          '别名：若悠、小悠',
          '性别：女',
          '世界：仙界',
          '宗门/势力：玉灵宫',
          '境界：玄仙初期',
          '种族：人族',
          '性格：天然呆。',
          '功法/能力：空明幻体。',
          '地位事迹：误入上古穷奇巢穴。',
        ].join('\n'),
      },
      {},
      {},
    );

    expect(character).toMatchObject({
      name: '林若悠',
      aliases: ['玉灵宫圣女', '若悠', '小悠'],
      enabled: false,
      affiliation: '玉灵宫',
      gender: '女',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      rawText: expect.stringContaining('功法/能力：空明幻体。'),
    });
    expect(character).not.toHaveProperty('identity');
    expect(character).not.toHaveProperty('position');
    expect(character).not.toHaveProperty('race');
    expect(character).not.toHaveProperty('appearance');
    expect(character).not.toHaveProperty('personality');
    expect(character).not.toHaveProperty('ability');
    expect(character).not.toHaveProperty('deeds');
  });
});

describe('buildCharacterData', () => {
  it('builds versioned data with stats', () => {
    const source = {
      data: {
        character_book: {
          entries: [
            {
              id: 2,
              comment: '详细人物:林若悠',
              enabled: true,
              keys: ['林若悠'],
              content: '**姓名**：林若悠\n**境界**：玄仙初期',
            },
            {
              id: 27,
              comment: '地点详情：中央神州',
              enabled: true,
              keys: ['中央神州'],
              content: '非人物',
            },
          ],
        },
      },
    };

    const result = buildCharacterData(
      source,
      { 林若悠: 'old.png' },
      { 林若悠: 'new.png' },
      new Date('2026-06-08T00:00:00.000Z'),
    );

    expect(result.schemaVersion).toBe(1);
    expect(result.sourceVersion).toBe('5.0');
    expect(result.stats.sourceEntries).toBe(2);
    expect(result.stats.characterCount).toBe(1);
    expect(result.stats.excludedEntries).toBe(1);
    expect(result.characters[0]?.name).toBe('林若悠');
  });

  it('applies overlays after generated character parsing', () => {
    const source = {
      data: {
        character_book: {
          entries: [
            {
              id: 41,
              comment: '详细人物:青衣',
              enabled: true,
              keys: ['青衣'],
              content: '姓名：青衣\n身份：柳蛇族最高领袖',
            },
          ],
        },
      },
    };

    const result = buildCharacterData(source, {}, {}, new Date('2026-06-08T00:00:00.000Z'), {
      青衣: {
        gender: '女',
        world: '玄天界',
        realm: '合体期',
      },
    });

    expect(result.stats.missingGenderCount).toBe(0);
    expect(result.stats.missingRealmCount).toBe(0);
    expect(result.characters[0]).toMatchObject({
      name: '青衣',
      affiliation: '柳蛇族最高领袖',
      gender: '女',
      world: '玄天界',
      realm: '合体期',
      realmTier: '合体期',
    });
  });

  it('allows overlays to repair generated display names and images', () => {
    const source = {
      data: {
        character_book: {
          entries: [
            {
              id: 151,
              comment: '详细人物:候小妹',
              enabled: true,
              keys: ['候小妹'],
              content: '侯小妹人物设定：\n- 境界：筑基初期',
            },
          ],
        },
      },
    };

    const result = buildCharacterData(source, {}, {}, new Date('2026-06-08T00:00:00.000Z'), {
      候小妹: {
        name: '侯小妹',
        gender: '女',
        images: { v49: 'hou.png' },
      },
    });

    expect(result.characters[0]).toMatchObject({
      name: '侯小妹',
      gender: '女',
      images: { v49: 'hou.png', v50: '' },
    });
  });
});

describe('extractReferenceCharacterOverlays', () => {
  it('converts reference html metadata maps into character overlays', () => {
    const html = `
      <script>
        const characterGenders = { "青衣": "女", "辟易川": "男" };
        const characterWorlds = { "青衣": "玄", "辟易川": "仙" };
        const characterRealms = { "青衣": "合体期", "辟易川": "金丹后期" };
      </script>
    `;

    expect(extractReferenceCharacterOverlays(html)).toEqual({
      青衣: {
        gender: '女',
        world: '玄天界',
        realm: '合体期',
      },
      辟易川: {
        gender: '男',
        world: '仙界',
        realm: '金丹后期',
      },
    });
  });
});
