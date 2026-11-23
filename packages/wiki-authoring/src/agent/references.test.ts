import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { describe, expect, it } from 'vitest';

import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import {
  parseWikiReferenceIndex,
  resolveWikiBuiltinCitation,
  wikiBuiltinReferenceTree,
  wikiReferenceVersionFor,
} from '@daoyuan/wiki-authoring/agent/references';
import { WIKI_SDK_REFERENCE_INDEX, WIKI_SDK_TRUSTED_PATHS, wikiSdk, wikiSdkManifestCodec } from '@daoyuan/wiki-authoring/agent/sdk';

const source = { kind: 'builtin', version: 'v54', gitRevision: 'a'.repeat(40) } as const;

function character(id: number, title: string, overrides: Partial<WikiEntryDocument> = {}): WikiEntryDocument {
  return {
    id: `wiki:${id}`,
    kind: 'character',
    title,
    aliases: ['剑仙'],
    keywords: [],
    summary: '一位剑修。',
    body: '原文\n第二行',
    images: [],
    sources: [source],
    facets: { world: '东洲', affiliation: '青云宗' },
    ...overrides,
  } as WikiEntryDocument;
}

function lore(id: number, title: string, category: string): WikiEntryDocument {
  return {
    id: `wiki:${id}`, kind: 'lore', title, aliases: [], keywords: ['灵石'], summary: '', body: '设定原文', images: [],
    sources: [source], category,
  };
}

const tree = wikiBuiltinReferenceTree([
  { version: 'v54', coreVersions: ['5.4.0', '5.4.2'], documents: [lore(0, '灵石', '物品'), character(42, '李青'), character(7, '周衍')] },
  { version: 'v55', coreVersions: ['5.5.0'], documents: [character(42, '李青')] },
]);
const file = (path: string) => tree.find((candidate) => candidate.path === path)?.content;
const index = parseWikiReferenceIndex(file('index.json')!)!;

describe('wikiBuiltinReferenceTree', () => {
  it('writes one file per entry by version and kind, with both indexes', () => {
    expect(tree.map(({ path }) => path)).toEqual([
      'INDEX.md',
      'index.json',
      'v54/INDEX.md',
      'v54/characters/7.md',
      'v54/characters/42.md',
      'v54/lore/0.md',
      'v55/INDEX.md',
      'v55/characters/42.md',
    ]);
    expect(index).toEqual({
      versions: [
        { version: 'v54', coreVersions: ['5.4.0', '5.4.2'], characters: [7, 42], lore: [0] },
        { version: 'v55', coreVersions: ['5.5.0'], characters: [42], lore: [] },
      ],
    });
  });

  it('gives an entry its identity, classification, summary and full text', () => {
    expect(file('v54/characters/42.md')).toBe([
      '---',
      'dataset: "builtin:v54"',
      'id: "wiki:42"',
      'kind: "character"',
      'title: "李青"',
      'aliases: ["剑仙"]',
      'world: "东洲"',
      'affiliation: "青云宗"',
      '---',
      '',
      '# 李青',
      '',
      '## Summary',
      '',
      '一位剑修。',
      '',
      '## Text',
      '',
      '原文\n第二行',
      '',
    ].join('\n'));
    expect(file('v54/lore/0.md')).toContain('category: "物品"');
    expect(file('v54/lore/0.md')).toContain('## Summary\n\n(none)');
    expect(file('v54/INDEX.md')).toContain('- /workspace/sdk/references/builtin/v54/characters/42.md | 李青 | 剑仙, 东洲, 青云宗');
    expect(file('v54/INDEX.md')).toContain('## Lore: 物品 (1)\n\n- /workspace/sdk/references/builtin/v54/lore/0.md | 灵石 | 灵石');
    expect(file('INDEX.md')).toContain('- v54: game core 5.4.0, 5.4.2; 2 characters, 1 Lore entries');
  });

  it('gives the same bytes for the same documents', () => {
    expect(wikiBuiltinReferenceTree([
      { version: 'v54', coreVersions: ['5.4.0', '5.4.2'], documents: [character(7, '周衍'), character(42, '李青'), lore(0, '灵石', '物品')] },
      { version: 'v55', coreVersions: ['5.5.0'], documents: [character(42, '李青')] },
    ])).toEqual(tree);
  });
});

describe('resolveWikiBuiltinCitation', () => {
  it('resolves a reference file to the entry it stands for, by any spelling of its path', () => {
    const cited = { kind: 'entry', datasetId: 'builtin:v54', id: 'wiki:42', entryKind: 'character' };
    expect(resolveWikiBuiltinCitation(index, 'v54/characters/42.md')).toEqual(cited);
    expect(resolveWikiBuiltinCitation(index, 'references/builtin/v54/characters/42.md')).toEqual(cited);
    expect(resolveWikiBuiltinCitation(index, '/workspace/sdk/references/builtin/v54/characters/42.md')).toEqual(cited);
    // Lore and character numbers are separate.
    expect(resolveWikiBuiltinCitation(index, 'v54/lore/0.md')).toMatchObject({ id: 'wiki:0', entryKind: 'lore' });
  });

  it.each([
    'v54/lore/42.md',
    'v54/characters/8.md',
    'v56/characters/42.md',
    'v54/characters/42',
    'v54/INDEX.md',
    '../v54/characters/42.md',
    'v54/characters/042.md',
  ])('knows no entry for %s', (reference) => {
    expect(resolveWikiBuiltinCitation(index, reference)).toBeNull();
  });
});

describe('wikiReferenceVersionFor', () => {
  it('takes the newest bundled version whose game card the release runs with', () => {
    expect(wikiReferenceVersionFor(index, '^5.4.0')).toBe('v55');
    expect(wikiReferenceVersionFor(index, '~5.4.0')).toBe('v54');
    expect(wikiReferenceVersionFor(index, '5.4.2')).toBe('v54');
  });

  it('falls back to the newest bundled version', () => {
    expect(wikiReferenceVersionFor(index, null)).toBe('v55');
    expect(wikiReferenceVersionFor(index, '^4.0.0')).toBe('v55');
    expect(wikiReferenceVersionFor(index, 'not a range')).toBe('v55');
  });
});

describe('parseWikiReferenceIndex', () => {
  it('reads only an index', () => {
    expect(parseWikiReferenceIndex('{')).toBeNull();
    expect(parseWikiReferenceIndex('{"versions":[]}')).toBeNull();
    expect(parseWikiReferenceIndex('{"versions":[{"version":"../v54","coreVersions":[],"characters":[],"lore":[]}]}')).toBeNull();
  });
});

describe('Wiki SDK manifest', () => {
  const revision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
  // Literal v1 bytes: decoding them proves published commits stay readable.
  const frozenManifestV1 = `{"schemaVersion":1,"data":{"contract":1,"network":{"allow":[]},"revision":"${revision}","trusted":["AGENTS.md","guides/writing.md","references/builtin/INDEX.md","references/builtin/index.json","templates/character.md"]}}`;

  it('decodes frozen v1 manifest bytes', () => {
    expect(decodeFrozenBytes(wikiSdkManifestCodec, frozenManifestV1).data).toEqual({
      contract: 1,
      network: { allow: [] },
      revision,
      trusted: ['AGENTS.md', 'guides/writing.md', 'references/builtin/INDEX.md', 'references/builtin/index.json', 'templates/character.md'],
    });
  });

  it('needs the instructions and the reference index among the trusted files', () => {
    const { data } = decodeFrozenBytes(wikiSdkManifestCodec, frozenManifestV1);
    expect(WIKI_SDK_TRUSTED_PATHS).toContain(WIKI_SDK_REFERENCE_INDEX);
    for (const missing of ['AGENTS.md', WIKI_SDK_REFERENCE_INDEX]) {
      expect(wikiSdkManifestCodec.safeDecode({
        schemaVersion: 1,
        data: { ...data, trusted: data.trusted.filter((path) => path !== missing) },
      }).success).toBe(false);
    }
    expect(wikiSdkManifestCodec.safeDecode({ schemaVersion: 2, data }).success).toBe(false);
    expect(wikiSdk.descriptorSchema.safeParse({ contract: 1, network: { allow: ['*'] } }).success).toBe(false);
  });
});
