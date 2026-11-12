import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgentSdkPublishDependencies } from '@daoyuan/agent-runtime/sdk-publication';
import { wikiEntryDocumentCodec, type WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import type { ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';
import { parseWikiReferenceIndex } from '@daoyuan/wiki-authoring/agent/references';

import { exportWikiBuiltinReferences } from './export-references';
import { publishWikiSdk } from './publish-wiki-sdk';

const revision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const prefix = `wiki/sdk/${revision}/`;
const descriptor = { contract: 1, network: { allow: [] } };
const trusted = ['guides/writing.md', 'references/builtin/index.json', 'AGENTS.md', 'references/builtin/INDEX.md'];

function dependencies(files: Readonly<Record<string, string>> = {
  'sdk.json': JSON.stringify(descriptor),
  'AGENTS.md': '# Writing rules',
}, listed: readonly string[] = trusted) {
  const written = new Map<string, string>();
  const deps = {
    resolveCommit: vi.fn(async () => revision),
    readFileAtCommit: vi.fn(async (_commit: string, path: string) => files[path]!),
    listTrusted: vi.fn(async () => listed),
    exportCommit: vi.fn(async (_commit: string, paths: readonly string[]) => ({
      archive: '/tmp/sdk.tar.gz',
      trusted: paths.map((path) => ({ path, file: `/tmp/trusted/${path}` })),
    })),
    upload: vi.fn<AgentSdkPublishDependencies['upload']>(async () => undefined),
    writeTemporary: vi.fn(async (name: string, content: string) => {
      written.set(name, content);
      return `/tmp/${name}`;
    }),
    log: vi.fn(),
  } satisfies AgentSdkPublishDependencies;
  return { deps, written };
}

describe('Wiki SDK publication', () => {
  it('only reports the plan without --apply', async () => {
    const { deps } = dependencies();
    await expect(publishWikiSdk('preview', 'main', false, deps)).resolves.toMatchObject({
      revision, bucket: 'daoyuan-workshop-preview-private', prefix, trustedFiles: 4, applied: false,
    });
    expect(deps.upload).not.toHaveBeenCalled();
  });

  it('uploads the archive and trusted files under the Wiki prefix, then the manifest', async () => {
    const { deps, written } = dependencies();
    await publishWikiSdk('production', 'main', true, deps);
    const [objects, manifest] = deps.upload.mock.calls[0]!;
    expect(objects.map(({ key }) => key)).toEqual([
      `${prefix}sdk.tar.gz`,
      `${prefix}AGENTS.md`,
      `${prefix}guides/writing.md`,
      `${prefix}references/builtin/INDEX.md`,
      `${prefix}references/builtin/index.json`,
    ]);
    expect(manifest.key).toBe(`${prefix}MANIFEST.json`);
    expect(JSON.parse(written.get('MANIFEST.json')!)).toEqual({
      schemaVersion: 1,
      data: { ...descriptor, revision, trusted: [...trusted].sort() },
    });
  });

  it.each([
    ['another contract', { 'sdk.json': JSON.stringify({ ...descriptor, contract: 2 }), 'AGENTS.md': '#' }, trusted, 'contract 2'],
    ['no reference index', { 'sdk.json': JSON.stringify(descriptor), 'AGENTS.md': '#' }, ['AGENTS.md', 'guides/writing.md'], 'builtin reference index'],
  ])('refuses a commit with %s', async (_case, files, listed, message) => {
    const { deps } = dependencies(files, listed);
    await expect(publishWikiSdk('preview', 'main', true, deps)).rejects.toThrow(message);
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
    await expect(exportWikiBuiltinReferences(directory, [dataset('v55', [character])])).rejects.toThrow('no readable sdk.json');
    await writeFile(join(directory, 'sdk.json'), JSON.stringify({ ...descriptor, contract: 9 }));
    await expect(exportWikiBuiltinReferences(directory, [dataset('v55', [character])])).rejects.toThrow('contract 1');
    expect(await readdir(directory)).toEqual(['sdk.json']);
  });
});
