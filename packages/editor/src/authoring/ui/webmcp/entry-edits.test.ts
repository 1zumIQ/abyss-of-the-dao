import { describe, expect, it, vi } from 'vitest';

import { DraftMutationRequestError, DraftRevisionConflictError } from '../failures';
import { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import { draftEditor, draftTools, type DraftToolsOptions } from './__fixtures__/draft-tools';

const id = (index: number) => `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
const [edited, deleted] = [id(1), id(2)];
const patch = [{ op: 'replace', path: '/content/worldbook/content', value: 'Rewritten' }] as const;
const batch = { action: 'edit', edits: [{ entryId: edited, patch }], deletedEntryIds: [deleted] } as const;
type EditEntries = NonNullable<NonNullable<DraftToolsOptions['api']>['editEntries']>;

/** An agent on the entries page, beside an unsaved summary the author is typing. */
function agentOnEntries(editEntries: EditEntries) {
  const { draft: { draftId, revision } } = draftEditor();
  const server = { revision, reads: 0, summary: 'Saved' };
  const coordinator = new DraftMutationCoordinator({ draftId, revision });
  coordinator.register('entries', { revision, value: null }, {
    load: async () => {
      server.reads += 1;
      return { revision: server.revision, value: null };
    },
    save: async (_value, current) => ({ revision: current, changed: false }),
  });
  coordinator.register('basic', { revision, value: server.summary }, {
    load: async () => ({ revision: server.revision, value: server.summary }),
    save: async (value) => {
      server.summary = value;
      server.revision += 1;
      return { revision: server.revision, changed: true };
    },
  });
  const tools = draftTools({ coordinator, getStructuralAnchor: () => 'entries', api: { editEntries } });
  const manage = tools.find(({ name }) => name === 'daoyuan.workshop.manage_entries')!;
  return { server, coordinator, edit: (input: object = {}) => manage.execute({ ...batch, expectedRevision: revision, ...input }) };
}

const saved = (revision: number) => ({ draftId: draftEditor().draft.draftId, revision, changed: true, payloadBytes: 1, issues: [] });

describe('manage_entries action=edit', () => {
  it('changes 62 entries and deletes 50 with one request and one revision', async () => {
    const editEntries = vi.fn<EditEntries>(async ({ expectedRevision }) => {
      agent.server.revision = expectedRevision + 1;
      return saved(agent.server.revision);
    });
    const agent = agentOnEntries(editEntries);
    const editedEntryIds = Array.from({ length: 62 }, (_, index) => id(index));
    const deletedEntryIds = Array.from({ length: 50 }, (_, index) => id(100 + index));

    await expect(agent.edit({ edits: editedEntryIds.map((entryId) => ({ entryId, patch })), deletedEntryIds }))
      .resolves.toMatchObject({ ok: true, data: { action: 'edit', revision: 4, changed: true, editedEntryIds, deletedEntryIds } });
    expect(editEntries).toHaveBeenCalledTimes(1);
    expect(agent.server.reads).toBe(1);
  });

  it('saves what the author typed elsewhere first', async () => {
    const editEntries = vi.fn<EditEntries>(async ({ expectedRevision }) => {
      agent.server.revision = expectedRevision + 1;
      return saved(agent.server.revision);
    });
    const agent = agentOnEntries(editEntries);
    agent.coordinator.update('basic', 'Typed');

    await expect(agent.edit()).resolves.toMatchObject({ ok: true, data: { revision: 5 } });
    expect(agent.server.summary).toBe('Typed');
  });

  it('answers why each entry was refused and leaves the page as it is', async () => {
    const issues = [{ entryId: edited, code: 'ENTRY_NOT_FOUND', pointer: null, message: 'The Draft entry does not exist' }];
    const { server, coordinator, edit } = agentOnEntries(async ({ expectedRevision }) => (
      { ...saved(expectedRevision), changed: false, issues }
    ));

    await expect(edit()).resolves.toMatchObject({
      ok: false, error: { code: 'ENTRY_EDITS_REJECTED', details: { committed: false, revision: 3, issues } },
    });
    expect(server.reads).toBe(0);
    expect(coordinator.getSectionSnapshot('entries')).toMatchObject({ state: 'clean', message: null });
  });

  it('refuses a revision the page no longer has before it sends anything', async () => {
    const editEntries = vi.fn<EditEntries>();

    await expect(agentOnEntries(editEntries).edit({ expectedRevision: 2 }))
      .resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_REVISION_CHANGED' } });
    expect(editEntries).not.toHaveBeenCalled();
  });

  it.each([
    ['another tab saved first', new DraftRevisionConflictError(), 'DRAFT_REVISION_CHANGED'],
    ['the response is lost', new DraftMutationRequestError('The connection was interrupted.', true), 'MUTATION_OUTCOME_UNCERTAIN'],
  ])('reports when %s', async (_case, failure, code) => {
    const { edit } = agentOnEntries(async () => { throw failure; });

    await expect(edit()).resolves.toMatchObject({ ok: false, error: { code } });
  });

  it('names each entry once', async () => {
    const editEntries = vi.fn<EditEntries>();

    await expect(agentOnEntries(editEntries).edit({ deletedEntryIds: [edited] })).rejects.toThrow('Name each entry once');
    expect(editEntries).not.toHaveBeenCalled();
  });
});
