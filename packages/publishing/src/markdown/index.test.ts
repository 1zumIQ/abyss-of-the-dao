import { describe, expect, it } from 'vitest';
import type { CharacterRecord } from '@daoyuan/content/character/domain';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import {
  renderCharacterMarkdown,
  renderLoreMarkdown,
} from './index';

const SITE_URL = new URL('https://dao.example.com');

function image(url: string, theme = 'default') {
  return {
    url,
    theme,
    tags: [],
    width: 900,
    height: 1200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: `${url}.jpg`,
      width: 450,
      height: 600,
    },
  };
}

const baseCharacter: CharacterRecord = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: 'source',
  description: 'hidden description',
  identity: '玉灵宫圣女',
  position: '圣女',
  affiliation: '玉灵宫',
  affiliations: ['玉灵宫'],
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  rawText: '顾长枫提到境界，已有 [顾长枫](https://author.example/link) 和 `境界`。',
  images: [image('https://img.example.com/lin.webp')],
};

const maleCharacterWithFemalePortrait: CharacterRecord = {
  ...baseCharacter,
  id: 2,
  name: '苏辰',
  aliases: ['万法圣子'],
  gender: '男',
  images: [
    image('https://img.example.com/su-main.webp'),
    image('https://img.example.com/su-female.webp', 'female'),
  ],
};

const targetCharacter = {
  id: 3,
  name: '顾长枫',
  aliases: ['长枫'],
};

const realmLore = {
  id: 10,
  category: '境界体系' as const,
  title: '境界',
  keys: [],
};

const spiritLore = {
  id: 14,
  category: '境界体系' as const,
  title: '神识',
  keys: ['神识'],
};

describe('agent Markdown rendering', () => {
  it('renders character frontmatter with concise YAML and portrait fields', async () => {
    const markdown = await renderCharacterMarkdown({
      siteUrl: SITE_URL,
      version: 'v52',
      character: maleCharacterWithFemalePortrait,
      canonicalName: '苏辰',
      charactersForNavigation: [maleCharacterWithFemalePortrait, targetCharacter],
      loreEntriesForLinks: [realmLore],
    });

    expect(markdown).toContain('type: "character"');
    expect(markdown).toContain('language: "zh-CN"');
    expect(markdown).toContain('canonical: "https://dao.example.com/v52/characters/%E8%8B%8F%E8%BE%B0"');
    expect(markdown).toContain('aliases:\n  - "万法圣子"');
    expect(markdown).toContain('affiliations:\n  - "玉灵宫"');
    expect(markdown).toContain('portrait: "https://img.example.com/su-main.webp"');
    expect(markdown).toContain('femalePortrait: "https://img.example.com/su-female.webp"');
    expect(markdown).not.toContain('id:');
    expect(markdown).not.toContain('description:');
  });

  it('links character and lore terms with absolute URLs while preserving links and code', async () => {
    const markdown = await renderCharacterMarkdown({
      siteUrl: SITE_URL,
      version: 'v52',
      character: baseCharacter,
      canonicalName: '林若悠',
      charactersForNavigation: [baseCharacter, targetCharacter],
      loreEntriesForLinks: [realmLore],
    });

    expect(markdown).toContain('[顾长枫](https://dao.example.com/v52/characters/%E9%A1%BE%E9%95%BF%E6%9E%AB)');
    expect(markdown).toContain('[境界](https://dao.example.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C)');
    expect(markdown).toContain('[顾长枫](https://author.example/link)');
    expect(markdown).toContain('`境界`');
  });

  it('links duplicate terms to exact lore titles before character aliases', async () => {
    const markdown = await renderCharacterMarkdown({
      siteUrl: SITE_URL,
      version: 'v52',
      character: {
        ...baseCharacter,
        name: '旁白',
        aliases: [],
        rawText: '东极青木域是重要地点。',
      },
      canonicalName: '旁白',
      charactersForNavigation: [
        { id: 1, name: '旁白', aliases: [] },
        { id: 4, name: '苏琉璃', aliases: ['东极青木域'] },
      ],
      loreEntriesForLinks: [
        { id: 89, category: '地点', title: '东极青木域', keys: [] },
      ],
    });

    expect(markdown).toContain('[东极青木域](https://dao.example.com/v52/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F)');
    expect(markdown).not.toContain('[东极青木域](https://dao.example.com/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83)');
  });

  it('omits empty fields but preserves explicit unknown values', async () => {
    const unknownCharacter: CharacterRecord = {
      ...baseCharacter,
      aliases: [],
      identity: ' ',
      position: '',
      affiliation: '',
      affiliations: [],
      gender: '未知',
      world: '未知',
      realm: '未知',
      realmTier: '未知',
      rawText: '未知。',
    };
    const markdown = await renderCharacterMarkdown({
      siteUrl: SITE_URL,
      version: 'v52',
      character: unknownCharacter,
      canonicalName: '林若悠',
      charactersForNavigation: [unknownCharacter],
      loreEntriesForLinks: [],
    });

    expect(markdown).toContain('gender: "未知"');
    expect(markdown).toContain('- Gender: 未知');
    expect(markdown).not.toContain('aliases:');
    expect(markdown).not.toContain('affiliations:');
    expect(markdown).not.toContain('identity:');
    expect(markdown).not.toContain('- Identity:');
  });

  it('renders lore frontmatter without entryId and links only non-self terms', async () => {
    const entry: LoreRecord = {
      id: 10,
      category: '境界体系',
      title: '境界',
      keys: ['修炼序列'],
      enabled: true,
      sourceComment: 'source',
      rawText: '林若悠研究神识，也研究境界。',
      images: [],
    };
    const markdown = await renderLoreMarkdown({
      siteUrl: SITE_URL,
      version: 'v52',
      entry,
      characterLinks: [{ name: '林若悠', aliases: ['玉灵宫圣女'] }],
      loreEntriesForLinks: [
        { id: 10, category: '境界体系', title: '境界', keys: ['修炼序列'] },
        spiritLore,
      ],
    });

    expect(markdown).toContain('type: "lore"');
    expect(markdown).toContain('canonical: "https://dao.example.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C"');
    expect(markdown).toContain('keys:\n  - "修炼序列"');
    expect(markdown).not.toContain('entryId');
    expect(markdown).not.toContain('previous');
    expect(markdown).not.toContain('next');
    expect(markdown).toContain('[林若悠](https://dao.example.com/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0)');
    expect(markdown).toContain('[神识](https://dao.example.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/14-%E7%A5%9E%E8%AF%86)');
    expect(markdown).not.toContain('[境界](https://dao.example.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C)');
  });

  it('renders slash-containing lore canonicals with stable route encoding', async () => {
    const entry: LoreRecord = {
      id: 1,
      category: '其它底层机制',
      title: '秘境/遗迹生成',
      keys: [],
      enabled: true,
      sourceComment: 'source',
      rawText: '秘境/遗迹生成规则。',
      images: [],
    };
    const markdown = await renderLoreMarkdown({
      siteUrl: SITE_URL,
      version: 'v52',
      entry,
      characterLinks: [],
      loreEntriesForLinks: [],
    });

    expect(markdown).toContain('canonical: "https://dao.example.com/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90"');
  });
});
