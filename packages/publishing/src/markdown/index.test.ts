import { describe, expect, it, vi } from 'vitest';
import type { CharacterLinkEntry } from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { LoreIndexEntry, LoreRecord } from '@daoyuan/content/lore/domain';
import type { DatasetIndex, DatasetLoreIndex } from '@daoyuan/data/artifacts';
import {
  prepareMarkdownEdition,
  renderAgentMarkdownSitemap,
  renderCharacterMarkdown,
  renderLoreMarkdown,
  renderWorkshopEntryMarkdown,
} from './index';

const SITE_URL = new URL('https://dao.example.com');

let revision = 0;
function source(characters: CharacterLinkEntry[], entries: LoreIndexEntry[]) {
  return {
    siteUrl: SITE_URL,
    version: 'v52' as const,
    manifestRevision: (++revision).toString(16).padStart(64, '0'),
    catalog: {
      loadDatasetIndex: vi.fn(async () => ({ characters }) as DatasetIndex),
      loadLoreIndex: vi.fn(async () => ({ entries }) as DatasetLoreIndex),
    },
  };
}

function edition(characters: CharacterLinkEntry[], entries: LoreIndexEntry[]) {
  return prepareMarkdownEdition(source(characters, entries));
}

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
    const { markdown } = await renderCharacterMarkdown({
      character: maleCharacterWithFemalePortrait,
      canonicalName: '苏辰',
      ...await edition([maleCharacterWithFemalePortrait, targetCharacter], [realmLore]),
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

  it('links character and lore terms to their Markdown while preserving links and code', async () => {
    const { markdown } = await renderCharacterMarkdown({
      character: baseCharacter,
      canonicalName: '林若悠',
      ...await edition([baseCharacter, targetCharacter], [realmLore]),
    });

    expect(markdown).toContain('[顾长枫](https://dao.example.com/md/v52/characters/%E9%A1%BE%E9%95%BF%E6%9E%AB)');
    expect(markdown).toContain('[境界](https://dao.example.com/md/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C)');
    expect(markdown).toContain('[顾长枫](https://author.example/link)');
    expect(markdown).toContain('`境界`');
  });

  it('shares term indexes across Markdown pages until the pinned edition changes', async () => {
    const first = source([targetCharacter], [realmLore]);
    await renderCharacterMarkdown({ ...await prepareMarkdownEdition(first), character: baseCharacter, canonicalName: baseCharacter.name });
    const entry = { ...realmLore, enabled: true, sourceComment: 'source', images: [], rawText: targetCharacter.name };
    const same = await renderLoreMarkdown({ ...await prepareMarkdownEdition(first), entry });
    expect(first.catalog.loadDatasetIndex).toHaveBeenCalledTimes(1);
    expect(first.catalog.loadLoreIndex).toHaveBeenCalledTimes(1);
    expect(same.markdown).toContain('[顾长枫](');

    const next = await renderLoreMarkdown({ ...await edition([], [realmLore]), entry });
    expect(next.markdown).not.toContain('[顾长枫](');
  });

  it('normalizes catalog prose and leaves code and list spacing to the author', async () => {
    const pinned = await edition([], []);
    const render = async (rawText: string) => (await renderLoreMarkdown({
      entry: { ...realmLore, enabled: true, sourceComment: 'source', images: [], rawText },
      ...pinned,
    })).markdown;

    expect(await render('  **功法**名称\u3000原文\n\n  `**甲**乙\u3000丙`\n\n  ```text\n  **丁**戊\u3000己\n  ```')).toContain(
      '## Entry\n\n**功法** 名称 原文\n\n`**甲**乙\u3000丙`\n\n```text\n**丁**戊\u3000己\n```',
    );
    expect(await render('1. 灵\u200b根\n\u200b\n2. 突破')).toContain('1. 灵\u200b根\n\n2. 突破');
  });

  it('links duplicate terms to exact lore titles before character aliases', async () => {
    const { markdown } = await renderCharacterMarkdown({
      character: {
        ...baseCharacter,
        name: '旁白',
        aliases: [],
        rawText: '东极青木域是重要地点。',
      },
      canonicalName: '旁白',
      ...await edition([
        { name: '旁白', aliases: [] },
        { name: '苏琉璃', aliases: ['东极青木域'] },
      ], [
        { id: 89, category: '地点', title: '东极青木域', keys: [] },
      ]),
    });

    expect(markdown).toContain('[东极青木域](https://dao.example.com/md/v52/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F)');
    expect(markdown).not.toContain('[东极青木域](https://dao.example.com/md/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83)');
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
    const { markdown } = await renderCharacterMarkdown({
      character: unknownCharacter,
      canonicalName: '林若悠',
      ...await edition([unknownCharacter], []),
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
    const { markdown } = await renderLoreMarkdown({
      entry,
      ...await edition([{ name: '林若悠', aliases: ['玉灵宫圣女'] }], [
        { id: 10, category: '境界体系', title: '境界', keys: ['修炼序列'] },
        spiritLore,
      ]),
    });

    expect(markdown).toContain('type: "lore"');
    expect(markdown).toContain('canonical: "https://dao.example.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C"');
    expect(markdown).toContain('keys:\n  - "修炼序列"');
    expect(markdown).not.toContain('entryId');
    expect(markdown).not.toContain('previous');
    expect(markdown).not.toContain('next');
    expect(markdown).toContain('[林若悠](https://dao.example.com/md/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0)');
    expect(markdown).toContain('[神识](https://dao.example.com/md/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/14-%E7%A5%9E%E8%AF%86)');
    expect(markdown).not.toContain('[境界](https://dao.example.com/md/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C)');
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
    const { markdown } = await renderLoreMarkdown({
      entry,
      ...await edition([], []),
    });

    expect(markdown).toContain('canonical: "https://dao.example.com/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90"');
  });
});

describe('Workshop entry Markdown', () => {
  const uuid = '0198c0de-0000-7000-8000-000000000001';
  const source = {
    kind: 'workshop',
    releaseId: '0198c0de-0000-7000-8000-0000000000aa',
    entryId: uuid,
    version: '1.2.0',
  } as const;
  const common = {
    id: `workshop:${uuid}`,
    title: 'Sky Sect',
    aliases: ['The Sect'],
    keywords: ['sect', 'sky'],
    summary: 'A sect above the clouds.',
    body: '  The **sect** keeps [its own link](https://author.example/sect).\n\n  林若悠 is not linked here.',
    images: [image('https://blob.example/packages/p/releases/1.2.0/assets/a.webp', 'banner')],
    sources: [source],
  };

  it('renders provenance, summary and the authored body without builtin term links', () => {
    const { markdown } = renderWorkshopEntryMarkdown({
      siteUrl: SITE_URL,
      packageId: 'dlc:daoyuan.template_character',
      packageTitle: 'Template Characters',
      document: { ...common, kind: 'lore', category: 'Factions' },
    });

    expect(markdown).toContain('type: "lore"');
    expect(markdown).toContain('source: "workshop"');
    expect(markdown).toContain(`canonical: "https://dao.example.com/vws/lore/${uuid}"`);
    expect(markdown).toContain('packageUrl: "https://dao.example.com/vws/lore?package=dlc%3Adaoyuan.template_character"');
    expect(markdown).toContain('workshopUrl: "https://dao.example.com/workshop/packages/dlc%3Adaoyuan.template_character"');
    expect(markdown).toContain('sourceVersion: "1.2.0"');
    expect(markdown).toContain('category: "Factions"');
    expect(markdown).toContain('# Sky Sect');
    expect(markdown).toContain('- Source: Workshop package Template Characters (`dlc:daoyuan.template_character`), release 1.2.0');
    expect(markdown).toContain('## Summary\n\nA sect above the clouds.');
    expect(markdown).toContain('## Entry\n\nThe **sect** keeps [its own link](https://author.example/sect).');
    expect(markdown).toContain('林若悠 is not linked here.');
    expect(markdown).not.toContain('/characters/%E6%9E%97');
  });

  it('links the entries it cites and the groups it belongs to as Markdown', () => {
    const { markdown } = renderWorkshopEntryMarkdown({
      siteUrl: SITE_URL,
      packageId: 'dlc:daoyuan.template_character',
      packageTitle: 'Template Characters',
      document: { ...common, kind: 'lore', category: 'Factions' },
      citations: [{ title: '林若悠', path: '/v52/characters/lin', version: 'v52' }],
    });

    expect(markdown).toContain('- [林若悠](https://dao.example.com/md/v52/characters/lin): edition ');
    expect(markdown).toContain('(https://dao.example.com/md/vws#dlc%3Adaoyuan.template_character)');
    expect(markdown).toContain('(https://dao.example.com/md/vws/lore)');
  });

  it('keeps the code samples of a Workshop body as written', () => {
    const { markdown } = renderWorkshopEntryMarkdown({
      siteUrl: SITE_URL,
      packageId: 'dlc:daoyuan.template_character',
      packageTitle: 'Template Characters',
      document: { ...common, kind: 'lore', category: 'Factions', body: '```text\n**a**b\u3000c\n```' },
    });

    expect(markdown).toContain('```text\n**a**b\u3000c\n```');
  });

  it('lists character facets and extras and omits an empty summary', () => {
    const { markdown } = renderWorkshopEntryMarkdown({
      siteUrl: SITE_URL,
      packageId: 'dlc:daoyuan.template_character',
      packageTitle: 'Template Characters',
      document: {
        ...common,
        title: 'Lin',
        summary: '',
        kind: 'character',
        facets: { realm: 'Golden Core' },
        extras: { 'Spirit root': 'Wood' },
      },
    });

    expect(markdown).toContain('type: "character"');
    expect(markdown).toContain('- realm: Golden Core');
    expect(markdown).toContain('- Spirit root: Wood');
    expect(markdown).toContain('## Profile');
    expect(markdown).not.toContain('## Summary');
  });

  it('heads the document with its title once and lists only keywords that add a name', () => {
    const { markdown } = renderWorkshopEntryMarkdown({
      siteUrl: SITE_URL,
      packageId: 'dlc:daoyuan.template_character',
      packageTitle: 'Template Characters',
      document: {
        ...common,
        title: 'Lin',
        aliases: ['Little Lin'],
        keywords: ['Lin', 'guard'],
        kind: 'character',
        facets: {},
        body: '# Lin\n\nA guard.\n\n## Lin\n\n### Basics\n\nShe guards.',
      },
    });

    expect(markdown.match(/^#+ Lin$/gmu)).toEqual(['# Lin']);
    expect(markdown).toContain('### Basics');
    expect(markdown).toContain('- Keywords: guard');
    expect(markdown).not.toContain('- "Lin"');
  });

  it('lists the Workshop lists after the builtin versions in the Markdown sitemap', async () => {
    const packages = [{ packageId: 'dlc:daoyuan.template_character', title: 'Template Characters' }];
    const markdown = await renderAgentMarkdownSitemap(SITE_URL, {
      loadDatasetIndex: async () => { throw new Error('no builtin version is listed'); },
      loadLoreIndex: async () => { throw new Error('no builtin version is listed'); },
      loadFortuneIndex: async () => { throw new Error('no builtin version is listed'); },
    }, [], {
      characters: {
        packages,
        characters: [{ id: `workshop:${uuid}`, packageId: 'dlc:daoyuan.template_character', title: 'Lin', summary: '' }],
      },
      lore: {
        packages,
        lore: [{
          id: 'workshop:0198c0de-0000-7000-8000-000000000002',
          packageId: 'dlc:daoyuan.template_character',
          title: 'Sky Sect',
          aliases: [],
          category: 'Factions',
        }],
      },
    });

    expect(markdown).toContain('## Workshop characters\n\n- [Workshop characters](https://dao.example.com/vws/characters)');
    expect(markdown).toContain([
      '### Template Characters',
      '',
      '- [Package characters](https://dao.example.com/vws/characters?package=dlc%3Adaoyuan.template_character): dlc:daoyuan.template_character',
      '',
      `- [Lin](https://dao.example.com/vws/characters/${uuid}): [Markdown](https://dao.example.com/md/vws/characters/${uuid})`,
    ].join('\n'));
    expect(markdown).toContain('## Workshop lore\n\n- [Workshop lore](https://dao.example.com/vws/lore)');
    expect(markdown).toContain('- [Package Lore](https://dao.example.com/vws/lore?package=dlc%3Adaoyuan.template_character)');
    expect(markdown).toContain('#### Factions\n\n- [Sky Sect](https://dao.example.com/vws/lore/0198c0de-0000-7000-8000-000000000002)');
    expect(markdown).not.toContain('/packages/');
  });

  it('lists no Workshop section for a catalog without Workshop entries', async () => {
    const markdown = await renderAgentMarkdownSitemap(SITE_URL, {
      loadDatasetIndex: async () => { throw new Error('no builtin version is listed'); },
      loadLoreIndex: async () => { throw new Error('no builtin version is listed'); },
      loadFortuneIndex: async () => { throw new Error('no builtin version is listed'); },
    }, [], { characters: null, lore: null });

    expect(markdown).not.toContain('Workshop');
  });
});
