import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgentSdkPublishDependencies } from '@daoyuan/agent-runtime/sdk-publication';
import { wikiEntryDocumentCodec, type WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import type { ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';
import { parseWikiReferenceIndex } from '@daoyuan/wiki-authoring/agent/references';

import { exportWikiBuiltinReferences } from './export-references';
import { publishAgentSdkCommit } from '../agent-sdk/wrangler-publication';
import { wikiSdkSource } from './publish-wiki-sdk';

const revision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const prefix = `wiki/sdk/${revision}/`;
const descriptor = { contract: 3, network: { allow: [] } };
const trusted = ['guides/writing.md', 'references/builtin/index.json', 'AGENTS.md', 'references/builtin/INDEX.md'];

function dependencies(listed: readonly string[] = trusted) {
  return {
    resolveCommit: vi.fn(async () => revision),
    readFileAtCommit: vi.fn(async (_commit: string, path: string) => (
      path === 'sdk.json' ? JSON.stringify(descriptor) : '# Writing rules'
    )),
    listTrusted: vi.fn(async () => listed),
    exportCommit: vi.fn(async (_commit: string, paths: readonly string[]) => ({
      archive: '/tmp/sdk.tar.gz',
      trusted: paths.map((path) => ({ path, file: `/tmp/trusted/${path}` })),
    })),
    upload: vi.fn<AgentSdkPublishDependencies['upload']>(async () => undefined),
    writeTemporary: vi.fn(async (name: string) => `/tmp/${name}`),
    log: vi.fn(),
  } satisfies AgentSdkPublishDependencies;
}

describe('Wiki SDK publication', () => {
  it.each([
    ['preview', 'daoyuan-workshop-preview-private'],
    ['production', 'daoyuan-workshop-private'],
  ] as const)('plans the Wiki SDK publication in the %s bucket', async (target, bucket) => {
    await expect(publishAgentSdkCommit(wikiSdkSource, { target, commit: 'main', apply: false }, dependencies())).resolves.toMatchObject({
      revision, bucket, prefix,
    });
  });

  it('refuses to publish a Wiki SDK without the reference index', async () => {
    const deps = dependencies(['AGENTS.md', 'guides/writing.md']);
    await expect(publishAgentSdkCommit(wikiSdkSource, { target: 'preview', commit: 'main', apply: true }, deps)).rejects.toMatchObject({
      name: 'ZodError', issues: [expect.objectContaining({ path: ['data', 'trusted'] })],
    });
    expect(deps.upload).not.toHaveBeenCalled();
  });
});

describe('exportWikiBuiltinReferences', () => {
  let directory: string | undefined;

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true });
    directory = undefined;
  });

  function dataset(version: string, documents: readonly WikiEntryDocument[]): ProducedBuiltinWikiDataset {
    return {
      datasetId: `builtin:${version}`,
      version: version as ProducedBuiltinWikiDataset['version'],
      manifestRevision: 'a'.repeat(64),
      entryCount: documents.length,
      resources: [
        { key: `wiki:dataset:${'a'.repeat(64)}`, value: '{}' },
        ...documents.map((document, index) => ({
          key: `wiki:entry:${index.toString(16).padStart(64, '0')}`,
          value: JSON.stringify(wikiEntryDocumentCodec.encode(document)),
        })),
      ],
    };
  }

  const source = { kind: 'builtin', version: 'v55', gitRevision: 'b'.repeat(40) } as const;
  const character: WikiEntryDocument = {
    id: 'wiki:42', kind: 'character', title: '李青', aliases: [], keywords: [], summary: '剑修。', body: '原文',
    images: [], sources: [source], facets: { world: '东洲' },
  };
  const lore: WikiEntryDocument = {
    id: 'wiki:0', kind: 'lore', title: '灵石', aliases: [], keywords: [], summary: '', body: '设定', images: [],
    sources: [source], category: '物品',
  };

  it('replaces the reference tree of an SDK checkout with the produced Datasets', async () => {
    directory = await mkdtemp(join(tmpdir(), 'wiki-sdk-'));
    await writeFile(join(directory, 'sdk.json'), JSON.stringify(descriptor));
    await mkdir(join(directory, 'references/builtin/v40/characters'), { recursive: true });
    await writeFile(join(directory, 'references/builtin/v40/characters/1.md'), 'stale');

    const exported = await exportWikiBuiltinReferences(directory, [dataset('v55', [character, lore])]);
    expect(exported).toEqual({
      directory: join(directory, 'references/builtin'),
      files: 5,
      versions: [{ version: 'v55', characters: 1, lore: 1 }],
    });
    expect((await readdir(join(directory, 'references/builtin'))).sort()).toEqual(['INDEX.md', 'index.json', 'v55']);
    expect(await readFile(join(directory, 'references/builtin/v55/characters/42.md'), 'utf8')).toContain('# 李青');
    const index = parseWikiReferenceIndex(await readFile(join(directory, 'references/builtin/index.json'), 'utf8'));
    // v55 is the catalog version of the game cards from 5.5.0 on.
    expect(index?.versions).toEqual([
      { version: 'v55', coreVersions: expect.arrayContaining(['5.5.0']), characters: [42], lore: [0] },
    ]);
  });

  it('writes nothing into a directory that is not a Wiki SDK checkout of this contract', async () => {
    directory = await mkdtemp(join(tmpdir(), 'wiki-sdk-'));
    await expect(exportWikiBuiltinReferences(directory, [dataset('v55', [character])]))
      .rejects.toMatchObject({ cause: { code: 'ENOENT' } });
    await writeFile(join(directory, 'sdk.json'), JSON.stringify({ ...descriptor, contract: 9 }));
    // Operator-facing refusal with no code; it names the contract the checkout must have.
    await expect(exportWikiBuiltinReferences(directory, [dataset('v55', [character])])).rejects.toThrow('contract 3');
    expect(await readdir(directory)).toEqual(['sdk.json']);
  });
});
