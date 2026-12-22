import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { wikiPublicationWorkflowInputCodec } from '@daoyuan/wiki-authoring/publication';

import { readWikiPublicationDestination, workshopWikiPublication } from './provision';

const workshopRoot = fileURLToPath(new URL('../..', import.meta.url));

describe('Wiki publication destination', () => {
  it.each([
    ['preview', '1f5dcd03a3304b768c5f38e451d0297b', 'daoyuan-workshop-preview-wiki-publication'],
    ['production', 'efed92786d104ea5baa0d51f0b55c09f', 'daoyuan-workshop-wiki-publication'],
  ] as const)('reads the %s publication destination from Wrangler', async (target, namespaceId, workflowName) => {
    expect(await readWikiPublicationDestination(workshopRoot, target)).toEqual({ namespaceId, workflowName });
  });

  const bound = {
    kv_namespaces: [{ binding: 'WIKI_DATASETS', id: 'production-namespace' }],
    workflows: [{ binding: 'WIKI_PUBLICATION_WORKFLOW', name: 'production-publication' }],
  };
  it.each([
    ['its own namespace binding', { name: 'production-worker', workflows: bound.workflows }],
    ['its own Workflow binding', { kv_namespaces: bound.kv_namespaces }],
  ])('blocks a target without %s', async (_missing, production) => {
    const root = await mkdtemp(join(tmpdir(), 'wiki-destination-'));
    await writeFile(join(root, 'wrangler.jsonc'), JSON.stringify({
      env: { preview: { name: 'preview-worker', ...bound }, production },
    }));
    await expect(readWikiPublicationDestination(root, 'production')).rejects.toMatchObject({ status: 'blocked' });
  });

  it('fails on an unparsable configuration', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wiki-destination-'));
    await writeFile(join(root, 'wrangler.jsonc'), '{ "env": ');
    await expect(readWikiPublicationDestination(root, 'preview')).rejects.toMatchObject({ status: 'failed' });
  });
});

it('blocks a Wiki SDK publication without Cloudflare credentials', async () => {
  await expect(workshopWikiPublication.publishSdk({ target: 'preview', commit: 'main', apply: false }, {
    workspaceRoot: '/nonexistent', repositoryRoot: '/nonexistent', environment: {}, log: () => undefined, signal: new AbortController().signal,
  })).rejects.toMatchObject({ status: 'blocked', missing: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'] });
});

it('starts operator runs with the persisted Workflow input', () => {
  const entry = { packageId: 'dlc:daoyuan.pack', entryId: '0198c0de-0000-7000-8000-000000000001' };
  expect(wikiPublicationWorkflowInputCodec.safeDecode(workshopWikiPublication.workflowParams({ task: 'publish' })))
    .toMatchObject({ success: true, data: { data: { task: 'publish', origin: 'operator' } } });
  expect(wikiPublicationWorkflowInputCodec.safeDecode(workshopWikiPublication.workflowParams({ task: 'takedown', entry })))
    .toMatchObject({ success: true, data: { data: { task: 'takedown', entry } } });
  // The Workflow would refuse the run; the command fails before it starts one.
  expect(() => workshopWikiPublication.workflowParams({ task: 'takedown', entry: { ...entry, packageId: 'pack' } }))
    .toThrow(expect.objectContaining({
      name: 'ZodError', issues: [expect.objectContaining({ path: ['data', 'entry', 'packageId'] })],
    }));
});
