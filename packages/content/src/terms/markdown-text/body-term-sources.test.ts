import { describe, expect, it } from 'vitest';

import { versionTermLinkSourcesInBody } from './index';

const characters = [
  { name: '林若悠', aliases: ['玉灵宫圣女'] },
  { name: '苏琉璃', aliases: ['东极青木域'] },
  { name: '韩立', aliases: ['A&B'] },
  { name: '宫银叶', aliases: ['青云步'] },
  { name: '墨大夫', aliases: [] },
];
const lore = [
  { id: 1, category: '地点' as const, title: '东极青木域', keys: ['青木域'] },
  { id: 2, category: '境界体系' as const, title: '炼气期', keys: ['炼气'] },
  { id: 3, category: '势力' as const, title: '玉灵宫', keys: [] },
  { id: 4, category: '物品' as const, title: '小混沌手镯', keys: ['手镯'] },
];
const sources = { characters, lore };

const body = [
  '玉灵宫圣女在**东极青木域**修行，已入炼气期。',
  '',
  '[墨大夫](https://example.com) 与 *宫银叶*',
  '',
  '| 名称 | 关系 |',
  '| --- | --- |',
  '| A&amp;B | 道友 |',
].join('\n');

describe('version term link sources in a body', () => {
  it('keeps only the entries a body can link', () => {
    expect(versionTermLinkSourcesInBody('v52', body, sources)).toEqual({
      characters: [
        { name: '林若悠', aliases: ['玉灵宫圣女'] },
        { name: '苏琉璃', aliases: ['东极青木域'] },
        { name: '韩立', aliases: ['A&B'] },
        { name: '宫银叶', aliases: ['青云步'] },
      ],
      lore: [
        { id: 1, category: '地点', title: '东极青木域', keys: ['青木域'] },
        { id: 2, category: '境界体系', title: '炼气期', keys: ['炼气'] },
        { id: 3, category: '势力', title: '玉灵宫', keys: [] },
      ],
    });
  });

  it('reads edited aliases and page groups from a reused catalog', () => {
    const entries = [{ name: '甲', aliases: ['旧称'] }, { name: '乙', aliases: [] as string[] }];
    const catalog = { characters: entries, lore: [] };
    expect(versionTermLinkSourcesInBody('v52', '旧称', catalog).characters).toEqual([entries[0]]);
    entries[0]!.aliases[0] = '新称';
    entries[1]!.name = '甲';
    expect(versionTermLinkSourcesInBody('v52', '旧称', catalog).characters).toEqual([]);
    expect(versionTermLinkSourcesInBody('v52', '新称', catalog).characters).toEqual(entries);
  });

  it('keeps nothing for a body without terms', () => {
    expect(versionTermLinkSourcesInBody('v52', '无关的正文', sources)).toEqual({ characters: [], lore: [] });
  });
});
