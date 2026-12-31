import { describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringEntryDetails } from '@daoyuan/editor/authoring/domain';

import { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import { draftEditor, draftTools, type DraftToolsOptions } from './__fixtures__/draft-tools';

type GetEntryDetails = NonNullable<NonNullable<DraftToolsOptions['api']>['getEntryDetails']>;
const id = (index: number) => `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
const detail = (index: number): WorkshopAuthoringEntryDetails['entries'][number] => ({
  entryId: id(index), type: 'worldbook', operation: 'add', label: `Lore ${index}`, change: null,
});

/** An agent on a draft of five entries, which the server returns two at a time. */
function agentReading() {
  const { draft: { draftId, revision } } = draftEditor();
  const server = { revision };
  const coordinator = new DraftMutationCoordinator({ draftId, revision });
  coordinator.register(`entry:${id(1)}`, { revision, value: 'Saved' }, {
    load: async () => ({ revision: server.revision, value: 'Saved' }),
    save: async () => ({ revision: ++server.revision, changed: true }),
  });
  const getEntryDetails = vi.fn<GetEntryDetails>(async (_draftId, { offset }) => ({
    draftId, revision: server.revision, baselineVersion: '1.0.0', total: 5, missingEntryIds: [],
    entries: [0, 1, 2, 3, 4].slice(offset, offset + 2).map(detail), nextOffset: offset + 2 < 5 ? offset + 2 : null,
  }));
  const tool = draftTools({ coordinator, api: { getEntryDetails } }).find(({ name }) => name === 'daoyuan.workshop.read_entries')!;
  return {
    server, coordinator, getEntryDetails,
    read: (input: object = {}) => tool.execute(input) as Promise<{ data: { nextPage: object | null } }>,
  };
}

describe('read_entries', () => {
  it('continues with the page that the previous result names', async () => {
    const { getEntryDetails, read } = agentReading();
    const request = { entryIds: [0, 1, 2, 3, 4].map(id), fields: ['/content/worldbook/content'] };

    const first = await read(request);
    expect(first).toMatchObject({ ok: true, data: { total: 5, entries: [{ entryId: id(0) }, { entryId: id(1) }], nextPage: { revision: 3, offset: 2 } } });
    const second = await read({ ...request, page: first.data.nextPage });
    await expect(read({ ...request, page: second.data.nextPage })).resolves.toMatchObject({ data: { entries: [{ entryId: id(4) }], nextPage: null } });
    expect(getEntryDetails.mock.calls.map(([, input]) => input)).toEqual([0, 2, 4].map((offset) => ({ ...request, offset })));
  });

  it('refuses to continue on a revision that this page saved meanwhile, then starts over', async () => {
    const { coordinator, read } = agentReading();
    const { data: { nextPage } } = await read();
    coordinator.update(`entry:${id(1)}`, 'Typed');
    await coordinator.flush(`entry:${id(1)}`);

    await expect(read({ page: nextPage })).resolves.toMatchObject({ ok: false, error: { code: 'ENTRY_PAGES_CHANGED' } });
    await expect(read()).resolves.toMatchObject({ ok: true, data: { revision: 4, nextPage: { revision: 4, offset: 2 } } });
  });

  it('refuses a revision that another tab saved', async () => {
    const { server, read } = agentReading();
    const { data: { nextPage } } = await read();
    server.revision += 1;

    await expect(read({ page: nextPage })).resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_RELOAD_REQUIRED' } });
  });

  it('names the entries whose open editor has unsaved input', async () => {
    const { coordinator, read } = agentReading();
    await expect(read()).resolves.toMatchObject({ data: { unsavedEntryIds: [] } });
    coordinator.update(`entry:${id(1)}`, 'Typed');

    await expect(read()).resolves.toMatchObject({ data: { unsavedEntryIds: [id(1)] } });
  });
});
