import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { wikiPublicationWorkflowInputCodec } from '@daoyuan/wiki-authoring/publication';

import { readWikiPublicationDestination, workshopWikiPublication } from './provision';

const workshopRoot = fileURLToPath(new URL('../..', import.meta.url));

describe('Wiki publication destination', () => {
  it('reads the Preview namespace and Workflow from the checked-in Wrangler configuration', async () => {
    expect(await readWikiPublicationDestination(workshopRoot, 'preview')).toEqual({
      namespaceId: '1f5dcd03a3304b768c5f38e451d0297b',
      workflowName: 'daoyuan-workshop-preview-wiki-publication',
    });
  });

  it('blocks Production until it binds a namespace', async () => {
    await expect(readWikiPublicationDestination(workshopRoot, 'production')).rejects.toMatchObject({ status: 'blocked' });
  });

  it('fails on an unparsable configuration', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wiki-destination-'));
    await writeFile(join(root, 'wrangler.jsonc'), '{ "env": ');
    await expect(readWikiPublicationDestination(root, 'preview')).rejects.toMatchObject({ status: 'failed' });
  });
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
