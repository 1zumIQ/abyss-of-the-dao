import { describe, expect, it } from 'vitest';
import {
  buildCharacterData,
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
      identity: '玉灵宫圣女',
      gender: '未知',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      race: '人族',
      images: { v49: 'old.png', v50: 'new.png' },
    });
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
    expect(character.position).toBe('');
    expect(character.identity).toBe('阵天宗宗主');
    expect(character.gender).toBe('女');
    expect(character.world).toBe('玄天界');
    expect(character.realmTier).toBe('合体期');
    expect(character.images.v50).toBe('qiao.png');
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
});
