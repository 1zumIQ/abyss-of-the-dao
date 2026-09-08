import { describe, expect, it } from 'vitest';
import {
  buildCharacterData,
  buildLoreData,
  classifyLoreEntry,
  cleanupAffiliation,
  deriveLoreTitle,
  extractAffiliationMap,
  extractKnownFactions,
  isCharacterEntry,
  mergeCharacterOverlayMaps,
  parseCharacterEntry,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
} from './data-cleaner';
import { resolveExtractionConfig, type CompiledExtractionConfig } from './extraction-config';
import {
  appendSourceImageHistory,
  applySourceImageOverrides,
  flattenSourceImages,
} from '../images/portrait-sources';

const defaultTestConfig: CompiledExtractionConfig = resolveExtractionConfig(
  {
    $schema: 2,
    $all: {
      imageDiscovery: 'legacy',
      categories: {
        character: { label: '人物' },
        excluded: { label: '系统指令' },
        lore: [
          '境界体系', '宗门体系', '经济体系', '数值体系', '炼丹炼器',
          '种族', '势力', '妖族势力', '地点', '秘境', '物品', '灵宠',
          '功法神通', '世界规则', '叙事机制', '其它底层机制',
        ],
      },
      classification: [
        { bucket: 'character', match: { any: ['(苏千媚|长孙镜华|孔灵月)'] } },
        {
          bucket: 'character',
          match: {
            any: ['(人物详情|详细人物|人物详细|详情人物|仙界人物详情|妖族人物|详细人物设定)'],
            none: ['(地点|势力|物品|灵宠|秘境|功法|境界|体系|规则|状态栏|战斗|时间|变量|内容控制|地图)'],
          },
        },
        { bucket: 'lore:宗门体系', match: { any: ['^(玄天界宗门体系|玄天界主要势力与组织|玄天界关键人物|仙界关键人物)$'] } },
        { bucket: 'lore:经济体系', match: { any: ['^(玄天界灵石体系|灵石|突破丹药)$'] } },
        { bucket: 'lore:数值体系', match: { any: ['^(具体数值|DC点数判定|道心值设定)$'] } },
        { bucket: 'lore:炼丹炼器', match: { any: ['^(炼丹体系|炼器体系|器物|丹器体系)$'] } },
        { bucket: 'lore:种族', match: { any: ['^妖族$'] } },
        { bucket: 'lore:秘境', match: { any: ['^(秘境详情|玄天界周期性秘境)'] } },
        { bucket: 'lore:妖族势力', match: { any: ['^妖族势力[:：]|^势力详情[:：](五色孔雀族|柳蛇族)'] } },
        { bucket: 'lore:势力', match: { any: ['^(势力详情|势力详细|详细势力|仙界势力详情)[:：]|^势力详情[:：]?斩仙盟'] } },
        { bucket: 'lore:地点', match: { any: ['^(地点详情|地点|仙界地点详情)[:：]|^(玄天界介绍|仙界介绍|仙界核心区域|仙界特殊区域)$'] } },
        { bucket: 'lore:物品', match: { any: ['^详细物品[:：]'] } },
        { bucket: 'lore:灵宠', match: { any: ['^详细灵宠[:：]'] } },
        { bucket: 'lore:功法神通', match: { any: ['^详细[:：](?!物品|灵宠|势力)|^遁术$'] } },
        { bucket: 'lore:境界体系', match: { any: ['^(境界|炼气期|筑基期|金丹期|元婴期|化神期|炼虚期|合体期|大乘期|渡劫期|真仙境|金仙境|玄仙境|仙帝境|半步超脱|超脱境|灵根|灵压|神识|识海、神魂、精血|心魔劫|雷劫|法则劫|仙界飞升|种族实力对应)$'] } },
        { bucket: 'lore:世界规则', match: { any: ['^(玄天界核心规则|玄天界前期保护机制|仙界天骄大比|礼仪)$'] } },
        { bucket: 'lore:叙事机制', match: { any: ['^(黑暗森林|NPC人物修行|机遇|回忆|恋爱|死亡)$'] } },
        { bucket: 'lore:其它底层机制', match: { any: ['^(NPC人物生成规则|秘境/遗迹生成|玄天界宗门生成|玄天界城市生成|功法生成|战斗|时间|合理性审查|妖兽化形取名|-内容控制开关-玄天界 \\(二选一\\)|困难模式|-内容控制开关-仙界 \\(二选一\\)|防全知|修炼突破判定|仙界宗门生成|玄天界动态人物相遇|仙界动态人物相遇)$'] } },
      ],
      titleDerivation: {
        lore: [
          '^(仙界|玄天界|妖族)?(势力详情|势力详细|详细势力|地点详情|秘境详情|详细物品|详细灵宠|详细|势力|地点)[:：]\\s*',
          '^详细[:：]\\s*',
        ],
      },
      characterExtraction: {},
    },
  } as unknown,
  'v51',
  'test-config',
);

describe('isCharacterEntry', () => {
  it('keeps character entries and excludes non-character lore', () => {
    expect(isCharacterEntry({ comment: '详细人物:林若悠' }, defaultTestConfig)).toBe(true);
    expect(isCharacterEntry({ comment: '妖族人物：敖凌霜' }, defaultTestConfig)).toBe(true);
    expect(isCharacterEntry({ comment: '地点详情：中央神州' }, defaultTestConfig)).toBe(false);
    expect(isCharacterEntry({ comment: '势力详情：广寒宫' }, defaultTestConfig)).toBe(false);
    expect(isCharacterEntry({ comment: '详细物品:小绿瓶' }, defaultTestConfig)).toBe(false);
    expect(isCharacterEntry({ comment: '详细灵宠:啼魂兽' }, defaultTestConfig)).toBe(false);
  });

  it('keeps the current source comments for special character entries', () => {
    expect(isCharacterEntry({ comment: '苏千媚' }, defaultTestConfig)).toBe(true);
    expect(isCharacterEntry({ comment: '长孙镜华' }, defaultTestConfig)).toBe(true);
    expect(isCharacterEntry({ comment: '妖族势力：孔灵月' }, defaultTestConfig)).toBe(true);
  });
});

describe('parseCharacterEntry', () => {
  it('normalizes a named corpse title to its character name', () => {
    expect(parseCharacterEntry({
      id: 1,
      comment: '详细：本命天尸·烬璃',
      keys: ['烬璃', '本命天尸·烬璃'],
      content: '本命天尸·烬璃',
    }, {})).toMatchObject({
      name: '烬璃',
      aliases: ['本命天尸·烬璃'],
    });
  });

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
    );

    expect(character).toMatchObject({
      id: 2,
      name: '林若悠',
      aliases: ['玉灵宫圣女', '空明幻体'],
      affiliation: '玉灵宫',
      gender: '未知',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
    });
    expect(character).not.toHaveProperty('images');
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
    );

    expect(character.name).toBe('乔梦玉');
    expect(character.affiliation).toBe('阵天宗');
    expect(character.gender).toBe('女');
    expect(character.world).toBe('玄天界');
    expect(character.realmTier).toBe('合体期');
    expect(character).not.toHaveProperty('image');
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
    );

    expect(character.name).toBe('宫银叶');
    expect(character).not.toHaveProperty('image');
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
    );

    expect(character.realm).toBe('大乘期');
    expect(character.rawText).toContain('## 角色外观');
  });

  it('reads compound labels without treating a title as a faction', () => {
    const character = parseCharacterEntry(
      {
        id: 314,
        comment: '人物详情：辟易川',
        enabled: true,
        keys: ['辟易川'],
        content: '姓名：辟易川 身份/称号：北境妖王 实力等级：金丹后期',
      },
    );

    expect(character.name).toBe('辟易川');
    expect(character.affiliations).toEqual([]);
    expect(character.realm).toBe('金丹后期');
    expect(character).not.toHaveProperty('image');
  });

  it.each([
    ['化神期大圆满（DC 106）；擅长阵法与傀儡操控。', '化神期大圆满', '化神期'],
    ['金丹初期，长于肉身搏杀、近身爆发与绝境遁逃；短于神识远攻。', '金丹初期', '金丹期'],
    ['金丹初期,长于肉身搏杀。', '金丹初期', '金丹期'],
    ['金丹初期（等同人族金丹初期，DC约30；擅长近战）；长于肉身搏杀。', '金丹初期', '金丹期'],
  ])('extracts only the realm from the combined field %s', (fieldValue, realm, realmTier) => {
    const content = [
      '姓名：凌月',
      `境界/实力：${fieldValue}`,
      '外貌：银发。',
    ].join('\n');
    const character = parseCharacterEntry({
      id: 38,
      comment: '人物详情：凌月',
      content,
    });

    expect(character.realm).toBe(realm);
    expect(character.realmTier).toBe(realmTier);
    expect(character.rawText).toBe(content);
  });

  it('combines raw and mapped affiliations into a stable multi-affiliation list', () => {
    const character = parseCharacterEntry(
      {
        id: 82,
        comment: '人物详细：苏媚',
        enabled: true,
        keys: ['苏媚', '苏贵妃'],
        content: ['## 角色信息', '**名称:** 苏媚 (苏贵妃)', '**职位:** 南梁王贵妃 / 合欢宗暗子', '**境界:** 金丹后期'].join('\n'),
      },
      { 苏媚: ['南梁古国'] },
      ['合欢宗', '南梁古国'],
    );

    expect(character.affiliations).toEqual(['合欢宗', '南梁古国']);
    expect(character.affiliation).toBe('合欢宗、南梁古国');
  });

  it('does not merge low-confidence raw identity fragments when a mapped affiliation exists', () => {
    const character = parseCharacterEntry(
      {
        id: 14,
        comment: '详细人物:凌阮阮',
        enabled: true,
        keys: ['凌阮阮'],
        content: ['**姓名**：凌阮阮', '**身份**：极乐圣女', '**境界**：玄仙后期'].join('\n'),
      },
      { 凌阮阮: ['极乐宗'] },
      ['极乐宗'],
    );

    expect(character.affiliations).toEqual(['极乐宗']);
    expect(character.affiliation).toBe('极乐宗');
  });

  it.each([
    ['蜀山剑门掌门。与大雷音寺共同抵御大周仙朝。', '蜀山剑门'],
    ['昆仑道门掌教；游离于大周仙朝与尸魔宗的争斗之外。', '昆仑道门'],
    ['太阳神宫继承人。被培养为抗衡广寒宫的底牌。', '太阳神宫'],
    ['血神宫宫主，应对太阳神宫、大雷音寺的围剿。', '血神宫'],
    ['昆仑道门长老，与大周仙朝谈判。', '昆仑道门'],
    ['曾为合欢宗弟子，现为散修。', '散修'],
  ])('extracts membership without narrative relations: %s', (identity, expected) => {
    const character = parseCharacterEntry({
      id: 1,
      comment: '人物详情：测试人物',
      content: `姓名：测试人物\n身份：${identity}`,
    }, {}, [
      '蜀山剑门', '大雷音寺', '大周仙朝', '昆仑道门', '尸魔宗',
      '太阳神宫', '广寒宫', '血神宫', '合欢宗', '散修',
    ]);

    expect(character.affiliations).toEqual([expected]);
  });

  it('prefers explicit affiliations over preceding identity prose', () => {
    const character = parseCharacterEntry({
      id: 1,
      comment: '人物详情：测试人物',
      content: '姓名：测试人物\n身份：云游医者\n所属势力：斩仙盟、南梁古国',
    }, {}, ['斩仙盟', '南梁古国']);

    expect(character.affiliations).toEqual(['斩仙盟', '南梁古国']);
  });

  it('does not invent a faction by truncating an unrecognized profession', () => {
    const character = parseCharacterEntry({
      id: 1,
      comment: '人物详情：测试人物',
      content: '姓名：测试人物\n• 职业：伴生混沌法宝器灵\n• 身份：同行者的共生体',
    });

    expect(character.affiliations).toEqual([]);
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
    );

    expect(character.affiliation).toBe('柳蛇族');
    expect(character.realm).toBe('七阶大圆满妖圣');
    expect(character.realmTier).toBe('合体期');
    expect(character.world).toBe('玄天界');
  });

  it('maps demon realm stages to canonical realm tiers', () => {
    const cases = [
      ['四阶初期妖王', '四阶初期妖王', '元婴期'],
      ['六阶后期 妖尊', '六阶后期妖尊', '炼虚期'],
      ['七阶大圆满妖圣', '七阶大圆满妖圣', '合体期'],
      ['八阶初期妖帝', '八阶初期妖帝', '大乘期'],
    ] as const;

    for (const [inputRealm, expectedRealm, realmTier] of cases) {
      const character = parseCharacterEntry(
        {
          id: 320,
          comment: '妖族人物：测试',
          enabled: true,
          keys: ['测试'],
          content: `姓名：测试\n境界：${inputRealm}`,
        },
      );

      expect(character.realm).toBe(expectedRealm);
      expect(character.realmTier).toBe(realmTier);
      expect(character.world).toBe('玄天界');
    }
  });

  it('removes bracket notes and whitespace from realm text', () => {
    const character = parseCharacterEntry(
      {
        id: 321,
        comment: '人物详情：测试',
        enabled: true,
        keys: ['测试'],
        content: '姓名：测试\n境界：大乘 初期（DC:169） [闭关中]【临时】',
      },
    );

    expect(character.realm).toBe('大乘初期');
    expect(character.realmTier).toBe('大乘期');
  });

  it('removes mixed-width bracket notes from realm text', () => {
    const character = parseCharacterEntry(
      {
        id: 322,
        comment: '人物详情：灵玥',
        enabled: true,
        keys: ['灵玥'],
        content: '姓名：灵玥\n境界：炼气 三层（潜力极高)',
      },
    );

    expect(character.realm).toBe('炼气三层');
    expect(character.realmTier).toBe('炼气期');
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
      new Date('2026-06-08T00:00:00.000Z'),
      {},
      'v50',
      {},
      defaultTestConfig,
    );

    expect(result.schemaVersion).toBe(4);
    expect(result.sourceVersion).toBe('v50');
    expect(result.stats.sourceEntries).toBe(2);
    expect(result.stats.characterCount).toBe(1);
    expect(result.stats.excludedEntries).toBe(1);
    expect(result.characters[0]?.name).toBe('林若悠');
  });

  it('keeps extracted character identity and content image-agnostic', () => {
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
          ],
        },
      },
    };

    const result = buildCharacterData(
      source,
      new Date('2026-06-08T00:00:00.000Z'),
      {},
      'v50',
      {},
      defaultTestConfig,
    );

    expect(result.sourceVersion).toBe('v50');
    expect(result.stats).not.toHaveProperty('imageCount');
    expect(result.stats).not.toHaveProperty('femalePortraitVariantCount');
    expect(result.stats).not.toHaveProperty('missingImageCount');
    expect(result.characters[0]).not.toHaveProperty('image');
    expect(result.characters[0]).not.toHaveProperty('images');
    expect(result.characters[0]).not.toHaveProperty('portraitVariants');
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

    const result = buildCharacterData(source, new Date('2026-06-08T00:00:00.000Z'), {
      青衣: {
        gender: '女',
        world: '玄天界',
        realm: '合体期',
      },
    }, 'v50', {}, defaultTestConfig);

    expect(result.stats.missingGenderCount).toBe(0);
    expect(result.stats.missingRealmCount).toBe(0);
    expect(result.characters[0]).toMatchObject({
      name: '青衣',
      affiliation: '柳蛇族',
      gender: '女',
      world: '玄天界',
      realm: '合体期',
      realmTier: '合体期',
    });
  });

  it('applies identity overlays without introducing image state', () => {
    const source = {
      data: {
        character_book: {
          entries: [
            {
              id: 63,
              comment: '详细人物:构军',
              enabled: true,
              keys: ['构军'],
              content: '姓名：构军\n境界：合体初期',
            },
          ],
        },
      },
    };

    const result = buildCharacterData(
      source,
      new Date('2026-06-08T00:00:00.000Z'),
      {
        构军: {
          gender: '男',
        },
      },
      'v52',
      {},
      defaultTestConfig,
    );

    expect(result.characters[0]).toMatchObject({
      name: '构军',
      gender: '男',
    });
    expect(result.characters[0]).not.toHaveProperty('image');
    expect(result.characters[0]).not.toHaveProperty('images');
    expect(result.characters[0]).not.toHaveProperty('portraitVariants');
  });

  it('allows overlays to repair generated display names', () => {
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

    const result = buildCharacterData(source, new Date('2026-06-08T00:00:00.000Z'), {
      候小妹: {
        name: '侯小妹',
        gender: '女',
      },
    }, 'v50', {}, defaultTestConfig);

    expect(result.characters[0]).toMatchObject({
      name: '侯小妹',
      gender: '女',
    });
  });

  it('applies text replacements before identity extraction and across character string fields', () => {
    const source = {
      data: {
        character_book: {
          entries: [
            {
              id: 150,
              comment: '详细人物:白小纯',
              enabled: true,
              keys: ['白小纯'],
              content: '白小纯人物设定:\n- 事迹: 和候小妹一起意外穿越到了玄天界',
            },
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

    const result = buildCharacterData(
      source,
      new Date('2026-06-08T00:00:00.000Z'),
      {
        侯小妹: {
          gender: '女',
        },
      },
      'v49',
      { 候小妹: '侯小妹' },
      defaultTestConfig,
    );

    expect(JSON.stringify(result.characters)).not.toContain('候小妹');
    expect(result.characters.find((character) => character.name === '侯小妹')).toMatchObject({
      sourceComment: '详细人物:侯小妹',
      gender: '女',
    });
    expect(result.characters.find((character) => character.name === '白小纯')?.rawText).toContain('和侯小妹一起');
  });

  it('includes the source-specific special comment characters', () => {
    const source = {
      data: {
        character_book: {
          entries: [
            {
              id: 36,
              comment: '玄天界关键人物',
              content: [
                '# 妖族关键人物',
                '- 孔灵月（女）：五色孔雀族长，八阶初期妖帝',
                '- 苏千媚（女）：九尾天狐族族长，八阶后期妖帝',
                '- 长孙镜华（女）：四阶初期，柳蛇族长老之女',
              ].join('\n'),
            },
            {
              id: 96,
              comment: '妖族势力：孔灵月',
              enabled: true,
              keys: ['孔灵月'],
              content: '**名称:** 孔灵月\n**境界:** 八阶初期妖帝',
            },
            {
              id: 106,
              comment: '苏千媚',
              enabled: true,
              keys: ['苏千媚'],
              content: '**名称:** 苏千媚\n**境界:** 八阶后期妖帝',
            },
            {
              id: 258,
              comment: '长孙镜华',
              enabled: true,
              keys: ['长孙镜华'],
              content: '#人物详情：长孙镜华\n道号：长孙镜华\n境界：四阶初期妖王',
            },
          ],
        },
      },
    };

    const result = buildCharacterData(source, new Date('2026-06-08T00:00:00.000Z'), {}, 'v50', {}, defaultTestConfig);

    expect(result.characters.map((character) => character.name)).toEqual(['孔灵月', '苏千媚', '长孙镜华']);
    expect(result.characters.map((character) => character.realmTier)).toEqual(['大乘期', '大乘期', '元婴期']);
    expect(result.characters.map((character) => character.gender)).toEqual(['女', '女', '女']);
  });
});

describe('parseVersionedCharacterOverlayMap', () => {
  it('parses legacy overrides as all-version overrides', () => {
    const parsed = parseVersionedCharacterOverlayMap(
      {
        苏媚: { affiliations: ['合欢宗', '南梁古国'] },
      },
      'test overrides',
    );

    expect(parsed.all).toEqual({
      苏媚: { affiliations: ['合欢宗', '南梁古国'] },
    });
    expect(parsed.versions).toEqual({});
  });

  it('parses global text replacements separately from character overlays', () => {
    const parsed = parseVersionedCharacterOverlayMap(
      {
        $textReplacements: {
          候小妹: '侯小妹',
        },
        $all: {
          侯小妹: { gender: '女' },
        },
      },
      'test overrides',
    );

    expect(parsed.textReplacements).toEqual({ 候小妹: '侯小妹' });
    expect(parsed.all).toEqual({
      侯小妹: { gender: '女' },
    });
  });

  it('parses description overlay', () => {
    const parsed = parseVersionedCharacterOverlayMap(
      {
        $all: {
          测试角色: { description: '这是一个自定义简介' },
        },
      },
      'test overrides',
    );

    expect(parsed.all).toEqual({
      测试角色: { description: '这是一个自定义简介' },
    });
  });

  it('parses source image overrides separately from character overlays', () => {
    const parsed = parseVersionedCharacterOverlayMap(
      {
        $all: {
          广慧: { gender: '男' },
        },
        $sourceImages: {
          v52: {
            default: {
              广慧: ['https://example.com/male-source.png'],
              错误名: null,
            },
            female: {
              广慧: ['https://example.com/female-source.png'],
              错误名: null,
            },
          },
        },
      },
      'test overrides',
    );

    expect(resolveCharacterOverlaysForVersion(mergeCharacterOverlayMaps(), parsed, 'v52')).toEqual({
      广慧: { gender: '男' },
    });
    expect(parsed.sourceImages).toEqual({
      v52: {
        default: {
          广慧: ['https://example.com/male-source.png'],
          错误名: null,
        },
        female: {
          广慧: ['https://example.com/female-source.png'],
          错误名: null,
        },
      },
    });
  });

  it('parses history images as append-only image lists', () => {
    const parsed = parseVersionedCharacterOverlayMap(
      {
        $historyImages: {
          v53: {
            default: {
              林若悠: ['https://example.com/history.png'],
            },
          },
        },
      },
      'test overrides',
    );

    expect(parsed.historyImages).toEqual({
      v53: {
        default: {
          林若悠: ['https://example.com/history.png'],
        },
      },
    });
  });

  it('preserves special own-property names through manual image configuration', () => {
    const input = JSON.parse(JSON.stringify({
      $sourceImages: {
        v53: {
          default: Object.fromEntries([
            ['__proto__', ['https://example.com/proto.png']],
          ]),
        },
      },
      $historyImages: {
        v53: {
          special: Object.fromEntries([
            ['constructor', ['https://example.com/constructor.png']],
            ['toString', ['https://example.com/to-string.png']],
          ]),
        },
      },
    })) as unknown;
    const parsed = parseVersionedCharacterOverlayMap(input, 'test overrides');
    const images = appendSourceImageHistory(
      applySourceImageOverrides({}, parsed.sourceImages.v53),
      parsed.historyImages.v53,
    );

    expect(Object.keys(images)).toEqual(['__proto__', 'constructor', 'toString']);
    expect(Object.hasOwn(images, '__proto__')).toBe(true);
    expect(flattenSourceImages('v53', images).map(({ name, theme }) => [name, theme]))
      .toEqual([
        ['__proto__', 'default'],
        ['constructor', 'special'],
        ['toString', 'special'],
      ]);
  });

  it('rejects null history images', () => {
    expect(() => parseVersionedCharacterOverlayMap(
      {
        $historyImages: {
          v53: {
            special: { 林若悠: null },
          },
        },
      },
      'test overrides',
    )).toThrow('history images cannot be null');
  });

  it('merges all-version and concrete-version overrides with concrete taking priority', () => {
    const parsed = parseVersionedCharacterOverlayMap(
      {
        $all: {
          林若悠: { gender: '女', realm: '玄仙初期' },
        },
        v49: {
          林若悠: { realm: '金仙初期' },
        },
      },
      'test overrides',
    );

    expect(resolveCharacterOverlaysForVersion(mergeCharacterOverlayMaps(), parsed, 'v49')).toEqual({
      林若悠: { gender: '女', realm: '金仙初期' },
    });
  });

  it('rejects latest as an override bucket', () => {
    expect(() =>
      parseVersionedCharacterOverlayMap(
        {
          latest: {
            林若悠: { realm: '玄仙初期' },
          },
        },
        'test overrides',
      ),
    ).toThrow('test overrides.latest is not supported');
  });
});

describe('extractAffiliationMap', () => {
  it('extracts character-to-faction mapping from key-person entries', () => {
    const entries = [
      {
        id: 5,
        comment: '仙界关键人物',
        content: [
          '## 云上瑶池',
          '- 瑶池之主\u00b7玖柒（女）:超脱境',
          '- 瑶池理事\u00b7南可熙（女）:半步超脱',
          '## 天庭',
          '- 大帝\u00b7慕欣心（女）：仙帝大圆满',
          '- 公主\u00b7楚星绾（女）：玄仙大圆满',
        ].join('\n'),
      },
      {
        id: 36,
        comment: '玄天界关键人物',
        content: [
          '# 正道顶尖四大宗门关键人物',
          '## 广寒宫（女修圣地）',
          '- 宫主\u00b7瑶汐：大乘后期',
          '- 圣女\u00b7林雪：化神后期',
          '# 散修天骄关键人物',
          '## 高阶散修（炼虚及以上）',
          '- 叶清（女）：炼虚中期',
        ].join('\n'),
      },
    ];

    const map = extractAffiliationMap(entries);
    expect(map).toMatchObject({
      玖柒: ['云上瑶池'],
      南可熙: ['云上瑶池'],
      慕欣心: ['天庭'],
      楚星绾: ['天庭'],
      瑶汐: ['广寒宫'],
      林雪: ['广寒宫'],
      叶清: ['散修'],
    });
  });

  it('normalizes category headers that contain concrete faction names', () => {
    const entries = [
      {
        id: 36,
        comment: '玄天界关键人物',
        content: [
          '# 散修天骄关键人物',
          '## 中低阶散修（金丹）',
          '- 龙傲飞（男）：金丹初期',
          '# 顶尖势力大周仙朝关键人物',
          '- 铁血侯·李牧：合体后期',
          '# 凡人国度-南梁古国关键人物',
          '- 长乐公主·萧婉儿：凡人',
          '- 苏贵妃·苏媚：金丹初期，合欢宗暗子',
        ].join('\n'),
      },
    ];

    const map = extractAffiliationMap(entries);
    expect(map).toMatchObject({
      龙傲飞: ['散修'],
      李牧: ['大周仙朝'],
      萧婉儿: ['南梁古国'],
      苏媚: ['南梁古国'],
    });
  });

  it('does not use generic category headers as affiliations', () => {
    const entries = [
      {
        id: 36,
        comment: '玄天界关键人物',
        content: [
          '# 妖族关键人物',
          '- 孔灵月（女）：五色孔雀族长，八阶初期妖帝',
          '- 长孙镜华：四阶初期，柳蛇族长老之女',
        ].join('\n'),
      },
      {
        id: 37,
        comment: '玄天界主要势力与组织',
        content: ['- [五色孔雀族: 东极青木域妖族]', '- [柳蛇族: 青木域大型妖族]'].join('\n'),
      },
    ];

    const map = extractAffiliationMap(entries);
    expect(map).toMatchObject({
      孔灵月: ['五色孔雀族'],
      长孙镜华: ['柳蛇族'],
    });
    expect(Object.values(map).flat()).not.toContain('妖族');
  });
});

describe('extractKnownFactions', () => {
  it('extracts faction names from bracket-colon format', () => {
    const entries = [
      {
        id: 37,
        comment: '玄天界主要势力与组织',
        content: [
          '# 玄天界主要顶尖势力与组织',
          '- [广寒宫: 北冥雪原宗门]',
          '- [蜀山剑门: 中州顶尖剑修宗门]',
          '- [柳蛇族: 青木域大型妖族]',
        ].join('\n'),
      },
    ];

    const factions = extractKnownFactions(entries);
    expect(factions).toContain('广寒宫');
    expect(factions).toContain('蜀山剑门');
    expect(factions).toContain('柳蛇族');
    // Also includes static factions
    expect(factions).toContain('云上瑶池');
    expect(factions).toContain('天庭');
  });
});

describe('cleanupAffiliation', () => {
  const factions = [
    '上古妖族圣地', '云上瑶池', '大周仙朝', '九尾天狐族', '柳蛇族',
    '广寒宫', '蜀山剑门', '万法宗', '合欢宗', '大雷音寺', '万宝楼',
    '散修',
  ];

  it('extracts faction from position suffix', () => {
    expect(cleanupAffiliation('广寒宫圣女', factions)).toBe('广寒宫');
    expect(cleanupAffiliation('蜀山剑门掌门', factions)).toBe('蜀山剑门');
    expect(cleanupAffiliation('万法宗宗主', factions)).toBe('万法宗');
    expect(cleanupAffiliation('合欢宗长老', factions)).toBe('合欢宗');
  });

  it('matches known faction in long text', () => {
    expect(cleanupAffiliation('万法宗圣女，名义上为\u201c唐弎\u201d守节的贞妻', factions)).toBe('万法宗');
    expect(cleanupAffiliation('万宝楼万璇玑贴身侍女，万宝楼收养孤儿', factions)).toBe('万宝楼');
  });

  it('extracts 散修 from mixed descriptions', () => {
    expect(cleanupAffiliation('现代穿越者、散修、神级选择系统宿主', factions)).toBe('散修');
    expect(cleanupAffiliation('散修（苏灿灿的母亲，苏辰的道侣）', factions)).toBe('散修');
  });

  it('keeps short affiliations as-is', () => {
    expect(cleanupAffiliation('散修', factions)).toBe('散修');
    expect(cleanupAffiliation('散修 / 魔女', factions)).toBe('散修');
    expect(cleanupAffiliation('天庭公主', factions)).toBe('天庭');
  });

  it('strips faction from 柳蛇族最高领袖', () => {
    expect(cleanupAffiliation('柳蛇族最高领袖', factions)).toBe('柳蛇族');
  });

  it('returns empty for empty input', () => {
    expect(cleanupAffiliation('', factions)).toBe('');
  });
});

describe('classifyLoreEntry', () => {
  it('classifies mechanics/system entries', () => {
    expect(classifyLoreEntry({ comment: '境界' }, defaultTestConfig)).toBe('境界体系');
    expect(classifyLoreEntry({ comment: '玄天界灵石体系' }, defaultTestConfig)).toBe('经济体系');
    expect(classifyLoreEntry({ comment: '炼丹体系' }, defaultTestConfig)).toBe('炼丹炼器');
    expect(classifyLoreEntry({ comment: '丹器体系' }, defaultTestConfig)).toBe('炼丹炼器');
    expect(classifyLoreEntry({ comment: '玄天界宗门体系' }, defaultTestConfig)).toBe('宗门体系');
    expect(classifyLoreEntry({ comment: '灵根' }, defaultTestConfig)).toBe('境界体系');
    expect(classifyLoreEntry({ comment: '道心值设定' }, defaultTestConfig)).toBe('数值体系');
    expect(classifyLoreEntry({ comment: '具体数值' }, defaultTestConfig)).toBe('数值体系');
    expect(classifyLoreEntry({ comment: 'DC点数判定' }, defaultTestConfig)).toBe('数值体系');
    expect(classifyLoreEntry({ comment: 'NPC人物修行' }, defaultTestConfig)).toBe('叙事机制');
    expect(classifyLoreEntry({ comment: '黑暗森林' }, defaultTestConfig)).toBe('叙事机制');
    expect(classifyLoreEntry({ comment: '机遇' }, defaultTestConfig)).toBe('叙事机制');
    expect(classifyLoreEntry({ comment: '回忆' }, defaultTestConfig)).toBe('叙事机制');
    expect(classifyLoreEntry({ comment: '恋爱' }, defaultTestConfig)).toBe('叙事机制');
    expect(classifyLoreEntry({ comment: '死亡' }, defaultTestConfig)).toBe('叙事机制');
  });

  it('classifies bottom mechanics entries that are safe to expose', () => {
    expect(classifyLoreEntry({ comment: 'NPC人物生成规则' }, defaultTestConfig)).toBe('其它底层机制');
    expect(classifyLoreEntry({ comment: '合理性审查' }, defaultTestConfig)).toBe('其它底层机制');
    expect(classifyLoreEntry({ comment: '困难模式' }, defaultTestConfig)).toBe('其它底层机制');
    expect(classifyLoreEntry({ comment: '修炼突破判定' }, defaultTestConfig)).toBe('其它底层机制');
    expect(classifyLoreEntry({ comment: '玄天界动态人物相遇' }, defaultTestConfig)).toBe('其它底层机制');
  });

  it('classifies world-entity (lore) entries', () => {
    expect(classifyLoreEntry({ comment: '势力详情：广寒宫' }, defaultTestConfig)).toBe('势力');
    expect(classifyLoreEntry({ comment: '地点详情：中央神州' }, defaultTestConfig)).toBe('地点');
    expect(classifyLoreEntry({ comment: '妖族势力：九尾天狐族' }, defaultTestConfig)).toBe('妖族势力');
    expect(classifyLoreEntry({ comment: '详细物品:青竹蜂云剑' }, defaultTestConfig)).toBe('物品');
    expect(classifyLoreEntry({ comment: '详细灵宠:啼魂兽' }, defaultTestConfig)).toBe('灵宠');
    expect(classifyLoreEntry({ comment: '详细:血遁术' }, defaultTestConfig)).toBe('功法神通');
    expect(classifyLoreEntry({ comment: '秘境详情：蓬莱仙岛' }, defaultTestConfig)).toBe('秘境');
    expect(classifyLoreEntry({ comment: '妖族' }, defaultTestConfig)).toBe('种族');
  });

  it('routes 妖族 sects filed under 势力详情 to 妖族势力', () => {
    expect(classifyLoreEntry({ comment: '势力详情:五色孔雀族' }, defaultTestConfig)).toBe('妖族势力');
    expect(classifyLoreEntry({ comment: '势力详情:柳蛇族' }, defaultTestConfig)).toBe('妖族势力');
  });

  it('excludes character entries', () => {
    expect(classifyLoreEntry({ comment: '人物详情：某某' }, defaultTestConfig)).toBeNull();
    expect(classifyLoreEntry({ comment: '苏千媚' }, defaultTestConfig)).toBeNull();
  });

  it('excludes MVU and status implementation directives', () => {
    expect(classifyLoreEntry({ comment: '状态栏' }, defaultTestConfig)).toBeNull();
    expect(classifyLoreEntry({ comment: '变量列表' }, defaultTestConfig)).toBeNull();
    expect(classifyLoreEntry({ comment: '[mvu_update]' }, defaultTestConfig)).toBeNull();
    expect(classifyLoreEntry({ comment: '[mvu_update]变量输出格式' }, defaultTestConfig)).toBeNull();
    expect(classifyLoreEntry({ comment: '[initvar] 初始' }, defaultTestConfig)).toBeNull();
    expect(classifyLoreEntry({ comment: '' }, defaultTestConfig)).toBeNull();
  });
});

describe('deriveLoreTitle', () => {
  it('strips detail prefixes', () => {
    expect(deriveLoreTitle('势力详情：广寒宫', defaultTestConfig)).toBe('广寒宫');
    expect(deriveLoreTitle('地点详情：中央神州', defaultTestConfig)).toBe('中央神州');
    expect(deriveLoreTitle('详细物品:青竹蜂云剑', defaultTestConfig)).toBe('青竹蜂云剑');
    expect(deriveLoreTitle('详细:血遁术', defaultTestConfig)).toBe('血遁术');
    expect(deriveLoreTitle('妖族势力：九尾天狐族', defaultTestConfig)).toBe('九尾天狐族');
  });

  it('keeps plain titles unchanged', () => {
    expect(deriveLoreTitle('境界', defaultTestConfig)).toBe('境界');
    expect(deriveLoreTitle('玄天界宗门体系', defaultTestConfig)).toBe('玄天界宗门体系');
  });
});

describe('buildLoreData', () => {
  const source = {
    data: {
      character_book: {
        entries: [
          { id: 3, comment: '境界', content: '# 境界序列\n炼气期...' },
          { id: 1, comment: '势力详情：广寒宫', keys: ['广寒宫'], content: '广寒宫简介...' },
          { id: 2, comment: '状态栏', content: 'engine directive' },
          { id: 4, comment: '人物详情：张三', content: '姓名：张三' },
          { id: 5, comment: 'DC点数判定', content: '境界鸿沟...' },
          { id: 6, comment: '妖族', content: '种族详情：妖族...' },
          { id: 7, comment: '死亡', content: '无豁免死亡机制...' },
          { id: 8, comment: '修炼突破判定', content: '突破判定...' },
          { id: 9, comment: '[mvu_update]', content: 'variable update rules...' },
        ],
      },
    },
  };

  it('extracts only lore entries sorted by id with stats', () => {
    const data = buildLoreData(source, new Date('2024-01-01T00:00:00Z'), 'v51', defaultTestConfig);
    expect(data.schemaVersion).toBe(2);
    expect(data.sourceVersion).toBe('v51');
    expect(data.stats.sourceEntries).toBe(9);
    expect(data.stats.loreCount).toBe(6);
    expect(data.entries.map((entry) => entry.id)).toEqual([1, 3, 5, 6, 7, 8]);
    expect(data.entries.map((entry) => entry.category)).toEqual(['势力', '境界体系', '数值体系', '种族', '叙事机制', '其它底层机制']);
    expect(data.entries[0].title).toBe('广寒宫');
    expect(data.entries[0].keys).toEqual(['广寒宫']);
    expect(data.stats.byCategory['势力']).toBe(1);
    expect(data.stats.byCategory['境界体系']).toBe(1);
    expect(data.stats.byCategory['数值体系']).toBe(1);
    expect(data.stats.byCategory['种族']).toBe(1);
    expect(data.stats.byCategory['叙事机制']).toBe(1);
    expect(data.stats.byCategory['其它底层机制']).toBe(1);
  });
});
