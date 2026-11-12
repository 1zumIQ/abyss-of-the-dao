import { describe, expect, it } from 'vitest';

import { WIKI_ENTRY_TEXT_LIMITS } from '@daoyuan/content/wiki-dataset/entry-content';
import type { WikiReferenceIndex } from '@daoyuan/wiki-authoring/agent/references';
import {
  readWikiSourceEntry,
  searchWikiSourceEntries,
  wikiSourceMaterials,
  type WikiGenerationSource,
} from '@daoyuan/wiki-authoring/agent/source';
import {
  checkWikiGroupAnswer,
  wikiGroupProblemLines,
  wikiGroupPrompt,
  wikiSummaryAgentToolOffered,
  type WikiGroupAnswer,
  type WikiSummaryContext,
} from '@daoyuan/wiki-authoring/agent/summary';

const CHARACTER = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const LORE = '019b1022-8a8e-7a86-96e8-3d458ac37f02';
const OTHER = '019b1022-8a8e-7a86-96e8-3d458ac37f03';

const context: WikiSummaryContext = {
  packageId: 'mod:author.pack',
  releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37f0a',
  version: '1.2.0',
  referenceVersion: 'v54',
  entries: [
    { entryId: CHARACTER, kind: 'character', name: '李青' },
    { entryId: LORE, kind: 'lore', name: '青云宗' },
    { entryId: OTHER, kind: 'lore', name: '灵石' },
  ],
};

const index: WikiReferenceIndex = {
  versions: [
    { version: 'v54', coreVersions: ['5.4.0'], characters: [42], lore: [0] },
    { version: 'v55', coreVersions: ['5.5.0'], characters: [42], lore: [0] },
  ],
};

type Answer = WikiGroupAnswer['entries'][number];

function character(overrides: Partial<Answer> = {}): Answer {
  return {
    entryId: CHARACTER,
    kind: 'character',
    title: '李青',
    aliases: ['剑仙'],
    keywords: ['青云宗'],
    summary: '青云宗的剑修。',
    body: '## 背景\n\n李青出身青云宗。',
    facets: { world: '东洲', realm: '' },
    extras: { 剑意: '三重' },
    citations: [{ kind: 'builtin', ref: 'v54/characters/42.md' }, { kind: 'workshop', ref: LORE }],
    ...overrides,
  };
}

function lore(overrides: Partial<Answer> = {}): Answer {
  return {
    entryId: LORE,
    kind: 'lore',
    title: '青云宗',
    aliases: [],
    keywords: [],
    summary: '东洲的宗门。',
    body: '青云宗位于东洲。',
    category: '势力',
    citations: [],
    ...overrides,
  };
}

function check(entries: Answer[], group = [CHARACTER, LORE]) {
  return checkWikiGroupAnswer({ entries }, group, context, index);
}

describe('checkWikiGroupAnswer', () => {
  it('accepts each document of the group and resolves what it cites', () => {
    const { accepted, refused } = check([lore(), character()]);
    expect(refused.size).toBe(0);
    expect(accepted.get(CHARACTER)).toEqual({
      content: {
        kind: 'character',
        title: '李青',
        aliases: ['剑仙'],
        keywords: ['青云宗'],
        summary: '青云宗的剑修。',
        body: '## 背景\n\n李青出身青云宗。',
        // A facet left empty is one left out.
        facets: { world: '东洲' },
        extras: { 剑意: '三重' },
      },
      related: [
        { kind: 'entry', datasetId: 'builtin:v54', id: 'wiki:42', entryKind: 'character' },
        { kind: 'entry', datasetId: 'workshop:mod:author.pack', id: `workshop:${LORE}`, entryKind: 'lore' },
      ],
    });
    expect(accepted.get(LORE)?.content).toMatchObject({ kind: 'lore', category: '势力' });
  });

  it('accepts and refuses entry by entry', () => {
    const { accepted, refused } = check([character(), lore({ category: undefined })]);
    expect([...accepted.keys()]).toEqual([CHARACTER]);
    expect(refused.get(LORE)).toEqual([expect.stringContaining('category')]);
  });

  it('refuses a missing or repeated entry and ignores one outside the group', () => {
    const { accepted, refused } = check([character(), character(), lore({ entryId: OTHER })]);
    expect(accepted.size).toBe(0);
    expect(refused.get(CHARACTER)).toEqual(['more than one document was given for this entry']);
    expect(refused.get(LORE)).toEqual(['no document was given for this entry']);
    expect(refused.has(OTHER)).toBe(false);
  });

  it.each<[string, Partial<Answer>, string]>([
    ['another kind', { kind: 'lore' }, 'kind: this entry is a character entry'],
    ['a Lore field on a character', { category: '人物' }, 'category: only a Lore document has one'],
    ['an empty summary', { summary: '  ' }, 'summary: a document has a summary'],
    ['an empty body', { body: '' }, 'body: a document has a body'],
    ['a body over the limit', { body: 'x'.repeat(WIKI_ENTRY_TEXT_LIMITS.body + 1) }, 'body:'],
    ['an untrimmed title', { title: ' 李青' }, 'title: Expected one trimmed line'],
    ['a repeated alias', { aliases: ['剑仙', '剑仙'] }, 'aliases: Expected unique values'],
    ['a facet among the extras', { extras: { world: '东洲' } }, 'extras.world: this is a facet; give it in facets'],
    ['Markdown image markup', { body: '![立绘](https://example.com/a.png)' }, 'remove image markup'],
    ['an HTML image', { body: '<img src="https://example.com/a.png">' }, 'remove image markup'],
    ['a reference file that does not exist', { citations: [{ kind: 'builtin', ref: 'v54/characters/8.md' }] }, 'is not a file of references/builtin'],
    ['another game version\'s reference', { citations: [{ kind: 'builtin', ref: 'v55/characters/42.md' }] }, 'written against v54'],
    ['an entry outside the release', { citations: [{ kind: 'workshop', ref: '019b1022-8a8e-7a86-96e8-3d458ac37fff' }] }, 'is not a character or Worldbook entry of this release'],
    ['itself', { citations: [{ kind: 'workshop', ref: CHARACTER }] }, 'an entry does not cite itself'],
    ['too many entries', { citations: Array.from({ length: 17 }, () => ({ kind: 'workshop' as const, ref: LORE })) }, 'citations: at most 16 entries'],
  ])('refuses a character document with %s', (_case, overrides, problem) => {
    const { accepted, refused } = check([character(overrides)], [CHARACTER]);
    expect(accepted.size).toBe(0);
    expect(refused.get(CHARACTER)?.join('\n')).toContain(problem);
  });

  it('takes the release\'s own spelling of an entry ID and cites an entry once', () => {
    const { accepted } = check([character({
      citations: [{ kind: 'workshop', ref: `entry_${LORE}` }, { kind: 'workshop', ref: LORE }],
    })], [CHARACTER]);
    expect(accepted.get(CHARACTER)?.related).toHaveLength(1);
  });

  it('refuses facets on a Lore document', () => {
    expect(check([lore({ facets: { world: '东洲' } })], [LORE]).refused.get(LORE))
      .toEqual(['facets, extras: only a character has them']);
  });
});

describe('the Agent\'s turn', () => {
  it('names each problem by its entry', () => {
    expect(wikiGroupProblemLines(new Map([[LORE, ['category: Required', 'body: a document has a body']]]), context)).toEqual([
      `${LORE} (青云宗): category: Required`,
      `${LORE} (青云宗): body: a document has a body`,
    ]);
  });

  it('starts a group with its entries and where to read', () => {
    const prompt = wikiGroupPrompt([CHARACTER, LORE], context);
    expect(prompt).toContain(`${CHARACTER} | character | 李青`);
    expect(prompt).toContain(`${LORE} | lore | 青云宗`);
    expect(prompt).toContain('/workspace/sdk/references/builtin/v54');
    expect(prompt).toContain('/workspace/trusted/references/builtin/INDEX.md');
  });

  it('offers reading, the sandbox, the source tools and the check, and nothing that writes', () => {
    for (const name of ['read', 'ls', 'find', 'grep', 'run_command', 'read_source_entry', 'search_source_entries', 'check_summary']) {
      expect(wikiSummaryAgentToolOffered(name)).toBe(true);
    }
    for (const name of ['write', 'edit', 'delete', 'bash', 'fetch']) expect(wikiSummaryAgentToolOffered(name)).toBe(false);
  });
});

describe('the source tools', () => {
  const source: WikiGenerationSource = {
    package: { id: 'mod:author.pack', displayName: '青云录', summary: '东洲故事', tags: ['剧情'], readme: null },
    version: '1.2.0',
    coreRange: '^5.4.0',
    entries: [
      { entryId: CHARACTER, kind: 'character', name: '李青', keys: ['李青', '剑仙'], text: '李青是青云宗弟子。\n他持有灵石。\n第三行' },
      { entryId: LORE, kind: 'lore', name: '青云宗', keys: ['青云宗'], text: '东洲第一宗门。' },
      { entryId: OTHER, kind: 'lore', name: '灵石', keys: [], text: '修炼所用。\n青云宗盛产灵石。' },
    ],
  };
  const files = new Map(wikiSourceMaterials(source).map(({ path, content }) => [path, content]));
  const read = async (path: string) => files.get(path) ?? null;

  it('writes the package facts, an index and one file per entry', () => {
    expect([...files.keys()]).toEqual([
      'PACKAGE.md', 'entries.json', `entries/${CHARACTER}.md`, `entries/${LORE}.md`, `entries/${OTHER}.md`,
    ]);
    expect(files.get('PACKAGE.md')).toContain('- Game core: ^5.4.0');
    expect(JSON.parse(files.get('entries.json')!)[0]).toEqual({
      entryId: CHARACTER, kind: 'character', name: '李青', keys: ['李青', '剑仙'], lines: 3,
    });
  });

  it('reads an entry whole or by lines', async () => {
    expect(await readWikiSourceEntry({ entryId: CHARACTER }, read)).toEqual({
      found: true, entryId: CHARACTER, kind: 'character', name: '李青', keys: ['李青', '剑仙'],
      totalLines: 3, startLine: 1, endLine: 3, text: '李青是青云宗弟子。\n他持有灵石。\n第三行',
    });
    expect(await readWikiSourceEntry({ entryId: CHARACTER, startLine: 2, endLine: 2 }, read))
      .toMatchObject({ startLine: 2, endLine: 2, text: '他持有灵石。' });
    expect(await readWikiSourceEntry({ entryId: 'entries/../PACKAGE' }, read)).toMatchObject({ found: false });
  });

  it('cuts a long read at a line and says where it stopped', async () => {
    const long = new Map(files).set(`entries/${LORE}.md`, Array.from({ length: 900 }, (_, line) => `行${line + 1}`).join('\n'));
    long.set('entries.json', JSON.stringify([{ entryId: LORE, kind: 'lore', name: '青云宗', keys: [], lines: 900 }]));
    const first = await readWikiSourceEntry({ entryId: LORE }, async (path) => long.get(path) ?? null);
    expect(first).toMatchObject({ totalLines: 900, startLine: 1, endLine: 400 });
    expect(await readWikiSourceEntry({ entryId: LORE, startLine: 401 }, async (path) => long.get(path) ?? null))
      .toMatchObject({ startLine: 401, endLine: 800 });
  });

  it('finds entries by name, keys and text, the identifying matches first', async () => {
    const found = await searchWikiSourceEntries({ query: '青云宗' }, read);
    expect(found.results.map(({ entryId, matched }) => [entryId, matched])).toEqual([
      [LORE, ['name', 'keys']],
      [CHARACTER, ['text']],
      [OTHER, ['text']],
    ]);
    expect(found.results[2]?.excerpts).toEqual([{ line: 2, text: '青云宗盛产灵石。' }]);
    expect(await searchWikiSourceEntries({ query: '灵石 李青' }, read)).toMatchObject({
      results: [{ entryId: CHARACTER }],
      more: 0,
    });
    expect(await searchWikiSourceEntries({ query: '青云宗', limit: 1 }, read)).toMatchObject({ more: 2 });
    expect(await searchWikiSourceEntries({ query: '不存在' }, read)).toEqual({ results: [], more: 0 });
  });
});
