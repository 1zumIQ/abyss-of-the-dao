/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';
import {
  WIKI_REVISION_CONFLICT_CODE,
  type WikiEntryEditorView,
} from '@daoyuan/workshop-governance/administration/domain';

const client = vi.hoisted(() => ({
  useWikiEntryEditor: vi.fn(),
  selectWikiEntryRevision: vi.fn(),
  getWikiEntryRevision: vi.fn(),
  wikiAdministrationDataKeys: { entry: (entryId: string) => ['wiki-entry', entryId] },
}));
vi.mock('./client', () => client);
// The page reloads its read through the data layer; here that reload is the read's mutate.
vi.mock('@daoyuan/workshop-client/data', async (original) => ({
  ...await original<typeof import('@daoyuan/workshop-client/data')>(),
  useWorkshopDataReload: () => async () => { await mutate(); },
}));
vi.mock('../admin-page', () => ({
  AdministrationPage: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  AdministrationReturnActions: () => null,
}));
vi.mock('@daoyuan/workshop-client/shell/NavigationLink', () => ({
  NavigationLink: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const { WikiEntryEditorData } = await import('./WikiEntryEditorData');

const entryId = '018f0000-0000-7000-8000-00000000000a';
const headId = '018f0000-0000-7000-8000-0000000000b1';
const otherId = '018f0000-0000-7000-8000-0000000000b2';
const release = { releaseId: '018f0000-0000-7000-8000-0000000000aa', version: '1.0.0', displayName: 'Pack' };

function revision(revisionId: string, title: string) {
  return {
    revisionId,
    parentRevisionId: null,
    title,
    sourceReleaseId: release.releaseId,
    sourceVersion: '1.0.0',
    contentAuthor: 'human' as const,
    contentAuthorName: 'Editor',
    contentModel: null,
    contentWritingRuleRevision: null,
    actorName: 'Editor',
    visibility: 'listed' as const,
    createdAt: '2026-11-10T00:00:00.000Z',
  };
}

function view(revisionId: string | null, body = 'Body'): WikiEntryEditorView {
  return {
    entryId,
    packageRecordId: '018f0000-0000-7000-8000-0000000000e1',
    packageId: 'dlc:daoyuan.example',
    packageWithdrawn: false,
    kind: 'lore',
    latestRelease: { ...release, containsEntry: true },
    head: revisionId === null ? null : {
      revision: revision(revisionId, 'Sect'),
      content: { kind: 'lore', title: 'Sect', aliases: [], keywords: [], summary: '', body, category: 'factions' },
      images: [],
      sourceAvailable: true,
    },
    source: { version: '1.0.0', name: 'Sect entry', keys: ['sect'], text: 'Source text' },
    public: revisionId !== null,
    published: revisionId === null ? 'absent' : 'live',
    history: revisionId === null ? [] : [revision(revisionId, 'Sect')],
  };
}

let current: WikiEntryEditorView;
const mutate = vi.hoisted(() => vi.fn(async (): Promise<void> => undefined));

function renderEditor() {
  client.useWikiEntryEditor.mockImplementation(() => ({ data: current, error: undefined, mutate }));
  return render(<LocaleProvider initialLocale="en"><WikiEntryEditorData entryId={entryId} /></LocaleProvider>);
}

const body = () => screen.getByLabelText('Body (Markdown)') as HTMLTextAreaElement;

beforeEach(() => {
  vi.clearAllMocks();
  setClientLocale('en');
  current = view(headId);
});

describe('Wiki entry editor', () => {
  it('saves the form against the head it was loaded from', async () => {
    client.selectWikiEntryRevision.mockResolvedValue({ revisionId: otherId, publication: 'started' });
    renderEditor();

    fireEvent.change(body(), { target: { value: 'Corrected' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and publish' }));

    await screen.findByText('Saved. Publication started.');
    expect(client.selectWikiEntryRevision).toHaveBeenCalledWith(entryId, {
      operationId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
      base: headId,
      action: {
        type: 'save',
        content: {
          kind: 'lore', title: 'Sect', aliases: [], keywords: [], summary: '', body: 'Corrected', category: 'factions',
        },
      },
    });
    expect(mutate).toHaveBeenCalled();
  });

  it('says the revision was saved when the entry could not be reloaded after it', async () => {
    client.selectWikiEntryRevision.mockResolvedValue({ revisionId: otherId, publication: 'started' });
    mutate.mockRejectedValueOnce(new Error('reload failed'));
    renderEditor();

    fireEvent.change(body(), { target: { value: 'Corrected' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and publish' }));

    await screen.findByText(/^Saved, but the latest entry could not be reloaded/u);
    expect(screen.queryByText('Saved. Publication started.')).toBeNull();
    expect(screen.queryByText(/could not be saved/u)).toBeNull();
  });

  it('keeps the text after a conflict and blocks saving until the latest revision is loaded', async () => {
    client.selectWikiEntryRevision.mockRejectedValue(
      new WorkshopMutationError('conflict', 409, WIKI_REVISION_CONFLICT_CODE),
    );
    const rendered = renderEditor();
    fireEvent.change(body(), { target: { value: 'My correction' } });
    // The reload after the conflict finds the revision another editor selected.
    mutate.mockImplementationOnce(async () => { current = view(otherId, 'Their text'); });

    fireEvent.click(screen.getByRole('button', { name: 'Save and publish' }));

    await screen.findByText(/Nothing was saved and your text is kept/u);
    rendered.rerender(<LocaleProvider initialLocale="en"><WikiEntryEditorData entryId={entryId} /></LocaleProvider>);
    expect(body().value).toBe('My correction');
    expect(screen.getByRole('button', { name: 'Save and publish' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Load the latest revision' }));

    expect(body().value).toBe('Their text');
    expect(screen.getByRole('button', { name: 'Save and publish' })).toBeEnabled();
  });

  it('starts a first revision from the source entry and repeats the operation ID after an unknown outcome', async () => {
    current = view(null);
    client.selectWikiEntryRevision
      .mockRejectedValueOnce(new WorkshopMutationError('network', null, null, true))
      .mockResolvedValueOnce({ revisionId: headId, publication: 'not_started' });
    renderEditor();
    expect(body().value).toBe('Source text');
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'factions' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save and publish' }));
    await waitFor(() => expect(client.selectWikiEntryRevision).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save and publish' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save and publish' }));

    await screen.findByText(/the scheduled run will publish it/u);
    const [first, second] = client.selectWikiEntryRevision.mock.calls.map(([, command]) => command);
    expect(first).toMatchObject({ base: null, action: { type: 'save', content: { title: 'Sect entry' } } });
    expect(second.operationId).toBe(first.operationId);
  });

  it('edits a character\'s facets in labelled fields with the game\'s values as suggestions', async () => {
    client.selectWikiEntryRevision.mockResolvedValue({ revisionId: otherId, publication: 'started' });
    const lore = view(headId);
    current = {
      ...lore,
      kind: 'character',
      head: {
        ...lore.head!,
        content: {
          kind: 'character', title: 'Lin', aliases: [], keywords: [], summary: '', body: 'Body',
          facets: { world: '玄天界' }, extras: { 灵根: '木' },
        },
      },
    };
    renderEditor();

    const world = screen.getByLabelText('World') as HTMLInputElement;
    expect(world.value).toBe('玄天界');
    expect(world.list?.querySelectorAll('option')).toHaveLength(2);
    // The game defines no list of realms, so the field offers none.
    expect((screen.getByLabelText('Realm') as HTMLInputElement).list).toBeNull();
    expect((screen.getByLabelText('Other properties') as HTMLTextAreaElement).value).toBe('灵根: 木');
    fireEvent.change(screen.getByLabelText('Realm tier'), { target: { value: '金丹期' } });
    fireEvent.change(world, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and publish' }));

    await screen.findByText('Saved. Publication started.');
    expect(client.selectWikiEntryRevision).toHaveBeenCalledWith(entryId, expect.objectContaining({
      action: {
        type: 'save',
        content: {
          kind: 'character', title: 'Lin', aliases: [], keywords: [], summary: '', body: 'Body',
          facets: { realmTier: '金丹期' }, extras: { 灵根: '木' },
        },
      },
    }));
  });

  it('links a live entry to its Workshop detail route on the Wiki', () => {
    const rendered = renderEditor();
    expect(screen.getByRole('link', { name: 'Open on the Wiki' })).toHaveAttribute('href', `/lore/workshop/${entryId}`);

    current = { ...view(headId), kind: 'character' };
    rendered.rerender(<LocaleProvider initialLocale="en"><WikiEntryEditorData entryId={entryId} /></LocaleProvider>);
    expect(screen.getByRole('link', { name: 'Open on the Wiki' })).toHaveAttribute('href', `/characters/workshop/${entryId}`);
  });

  it('does not send content the contract rejects', async () => {
    renderEditor();
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'a/b' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save and publish' }));

    await screen.findByText(/Check the fields/u);
    expect(client.selectWikiEntryRevision).not.toHaveBeenCalled();
  });
});
