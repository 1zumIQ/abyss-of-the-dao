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
    await expect(readWikiPublicationDestination(workshopRoot, 'production')).rejects.toMatchObject({
      status: 'blocked',
      message: expect.stringContaining('not configured for production'),
    });
  });

  it('fails on an unparsable configuration', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wiki-destination-'));
    await writeFile(join(root, 'wrangler.jsonc'), '{ "env": ');
    await expect(readWikiPublicationDestination(root, 'preview')).rejects.toMatchObject({ status: 'failed' });
  });
});

it('starts publish runs with the persisted Workflow input', () => {
  expect(wikiPublicationWorkflowInputCodec.safeDecode(workshopWikiPublication.publishParams()))
    .toMatchObject({ success: true, data: { data: { task: 'publish' } } });
});
