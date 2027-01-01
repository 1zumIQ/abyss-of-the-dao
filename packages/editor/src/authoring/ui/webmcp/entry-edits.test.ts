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
function agentOnEntries(editEntries: EditEntries, api: DraftToolsOptions['api'] = {}) {
  const { draft: { draftId, revision } } = draftEditor();
  const server = { revision, reads: 0, summary: 'Saved', saving: async () => {} };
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
      await server.saving();
      server.summary = value;
      server.revision += 1;
      return { revision: server.revision, changed: true };
    },
  });
  /** The author's editor of one entry, with text that is not saved yet. */
  const typeInto = (entryId: string) => {
    const sectionId = `entry:${entryId}`;
    coordinator.register(sectionId, { revision: server.revision, value: 'Saved' }, {
      load: async () => ({ revision: server.revision, value: 'Saved' }),
      save: async () => ({ revision: server.revision += 1, changed: true }),
    });
    coordinator.update(sectionId, 'Typed');
  };
  const tools = draftTools({ coordinator, getStructuralAnchor: () => 'entries', api: { ...api, editEntries } });
  const tool = tools.find(({ name }) => name === 'daoyuan.workshop.manage_entries')!;
  const manage = (input: object, signal = new AbortController().signal) => tool.execute({ expectedRevision: revision, ...input }, { signal });
  return {
    server, coordinator, typeInto, manage,
    edit: (input: object = {}, signal?: AbortSignal) => manage({ ...batch, ...input }, signal),
  };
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

  it.each([['changes', edited], ['deletes', deleted]])('saves unsaved text of an entry it %s and asks for a fresh read', async (_effect, entryId) => {
    const editEntries = vi.fn<EditEntries>(async ({ expectedRevision }) => {
      agent.server.revision = expectedRevision + 1;
      return saved(agent.server.revision);
    });
    const agent = agentOnEntries(editEntries);
    agent.typeInto(entryId);

    await expect(agent.edit()).resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_REVISION_CHANGED' } });
    expect(editEntries).not.toHaveBeenCalled();
    expect(agent.coordinator.getSectionSnapshot(`entry:${entryId}`)).toMatchObject({ value: 'Typed', state: 'clean' });
    await expect(agent.edit({ expectedRevision: 4 })).resolves.toMatchObject({ ok: true, data: { revision: 5 } });
  });

  it('keeps text typed into its entry while another section is being saved', async () => {
    const editEntries = vi.fn<EditEntries>();
    const agent = agentOnEntries(editEntries);
    agent.server.saving = async () => { agent.typeInto(edited); };
    agent.coordinator.update('basic', 'Typed');

    await expect(agent.edit()).resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_REVISION_CHANGED' } });
    expect(editEntries).not.toHaveBeenCalled();
  });

  it('sends nothing once it is cancelled while the author’s text is being saved', async () => {
    const editEntries = vi.fn<EditEntries>();
    const agent = agentOnEntries(editEntries);
    const invocation = new AbortController();
    agent.server.saving = async () => { invocation.abort(); };
    agent.coordinator.update('basic', 'Typed');

    await expect(agent.edit({}, invocation.signal)).resolves.toMatchObject({ ok: false, error: { code: 'INVOCATION_ABORTED' } });
    expect(editEntries).not.toHaveBeenCalled();
    expect(agent.server.summary).toBe('Typed');
    expect(agent.coordinator.getSectionSnapshot('entries')).toMatchObject({ state: 'clean', message: null });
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

describe('manage_entries beside unsaved text', () => {
  const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' };

  it.each([
    ['delete', 'deleteEntry', { action: 'delete', entryId: edited }],
    ['update_replacement', 'updateEntry', { action: 'update_replacement', entryId: edited, ownerVersion: '5.7.1', patch: patch.map((operation) => ({ ...operation, path: '/worldbook/content' })) }],
    ['import mode=replace', 'importEntries', { action: 'import', mode: 'replace', tavernJson: JSON.stringify({ entries: { 0: { uid: 0, key: ['snow'], comment: 'Snow', content: 'Snow' } } }) }],
  ] as const)('asks for a fresh read before %s erases it', async (_action, command, input) => {
    const request = vi.fn();
    const agent = agentOnEntries(vi.fn(), {
      [command]: request,
      getEntry: async () => ({ revision: agent.server.revision, entryId: edited, entry: { type: 'worldbook', operation: 'replace', target, patch: [] } }) as never,
      getEntryList: async () => ({ revision: agent.server.revision, entries: [], worldbookOrder: [], regexOrder: [], scriptOrder: [] }) as never,
      getRelationsSection: async () => ({ revision: agent.server.revision, dependencies: {}, conflicts: {} }) as never,
    });
    agent.typeInto(edited);

    await expect(agent.manage(input)).resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_REVISION_CHANGED' } });
    expect(request).not.toHaveBeenCalled();
  });
});
