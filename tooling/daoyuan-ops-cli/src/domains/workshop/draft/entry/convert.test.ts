import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { afterEach, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringProvision } from '@daoyuan/app-manifest/provisions';
import { createTestCapabilityContext } from '../../../../kernel/testing/capability-context';
import convert from './convert';
import { runPromise } from '@daoyuan/effect-kit/run';

const draftId = '01890d57-02d8-7cc1-98a1-000000000001';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-000000000002';
const worldbookContent = {
  displayName: '扩展人物详情_迷今', images: [],
  worldbook: { ...createDymodTestWorldbook(), keys: ['雪', '雪'], content: 'Keep authored text exactly.\n' },
};
const characterContent = {
  ...worldbookContent, worldbook: { ...worldbookContent.worldbook, keys: ['雪', worldbookContent.displayName] },
};
const input = convert.input.parse({ target: 'preview', draft: draftId, entryId, expectedRevision: '5', targetType: 'worldbook' });
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };
const provision: WorkshopAuthoringProvision = {
  prepareUpdate: () => ({}), prepareImport: () => { throw new Error('Unexpected import'); },
  prepareConversion: (_entry, targetType) => ({ type: targetType, content: characterContent }),
};

function server(targetType: 'worldbook' | 'character' = 'worldbook') {
  const state = { revision: 5, converted: false, corruptReadback: false };
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    const path = new URL(raw).pathname;
    const answer = (data: unknown, schemaVersion = 1) => Response.json({ schemaVersion, data });
    if (path.endsWith('/editor')) return answer({
      package: { packageRecordId: draftId, packageId: 'mod:test.mijin', slug: 'mijin' },
      draft: { draftId, revision: state.revision, frozen: false }, stage: 'draft', permissions: { canEdit: true },
      validation: null, publication: null, submission: null,
    });
    const type = state.converted ? targetType : targetType === 'worldbook' ? 'character' : 'worldbook';
    const content = state.converted || targetType === 'worldbook' ? characterContent : worldbookContent;
    if (path.endsWith(`/entries/${entryId}`)) return answer({ draftId, entryId, revision: state.revision, contentVersion: 3,
      entry: { type, content: state.converted && state.corruptReadback
        ? { ...content, worldbook: { ...content.worldbook, enabled: false } } : content },
    }, 3);
    if (path.endsWith('/entries')) return answer({ draftId, revision: state.revision, entries: [
      { entryId, type, label: content.displayName, localId: content.worldbook.id, order: 0 },
    ] }, 2);
    if (path.endsWith('/conversion')) {
      writes.push({ method: init?.method, path, body: JSON.parse(String(init?.body)) });
      state.converted = true;
      state.revision += 1;
      return answer({ revision: state.revision, changed: true });
    }
    throw new Error(`Unexpected request: ${path}`);
  }));
  return { state, writes };
}

afterEach(() => vi.unstubAllGlobals());

it.each(['worldbook', 'character'] as const)('plans without writing and converts to %s using the Editor preview', async (targetType) => {
  const remote = server(targetType);
  const { context } = await createTestCapabilityContext({ provision }, { environment });
  const plan = await runPromise(convert.run({ ...input, targetType }, context));
  expect(remote.writes).toEqual([]);
  expect(plan.data).toMatchObject({ applied: false, label: worldbookContent.displayName, targetType });
  const result = await runPromise(convert.run({ ...input, targetType, apply: true }, context));
  expect(remote.writes).toEqual([{ method: 'POST', path: `/workshop/api/drafts/${draftId}/entries/${entryId}/conversion`,
    body: { schemaVersion: 1, data: { expectedRevision: 5, targetType } },
  }]);
  expect(result.data).toMatchObject({ applied: true, revision: 6, contentPreserved: targetType === 'worldbook' });
  const evidence = JSON.parse(await readFile(resolve(context.repositoryRoot, result.artifactPath!), 'utf8'));
  expect(evidence.before.entry.entry).toEqual(targetType === 'worldbook'
    ? { type: 'character', content: characterContent } : { type: 'worldbook', content: worldbookContent });
  expect(evidence.after.entry.entry).toEqual({ type: targetType, content: characterContent });
});

it('refuses a stale revision before sending a conversion', async () => {
  const remote = server();
  const { context } = await createTestCapabilityContext({ provision }, { environment });
  await expect(runPromise(convert.run({ ...input, expectedRevision: '4', apply: true }, context))).rejects.toThrow('at revision 5');
  expect(remote.writes).toEqual([]);
});

it('rejects a readback that changes authored enabled state', async () => {
  const remote = server();
  remote.state.corruptReadback = true;
  const { context } = await createTestCapabilityContext({ provision }, { environment });
  await expect(runPromise(convert.run({ ...input, apply: true }, context))).rejects.toThrow('expected identity and content');
});
