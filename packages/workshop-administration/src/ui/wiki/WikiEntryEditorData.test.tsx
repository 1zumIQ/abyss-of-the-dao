/** @vitest-environment jsdom */
import { builtinWikiCharacterFacetValues } from '@daoyuan/content/wiki-dataset/character-facets';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import {
  WIKI_REVISION_CONFLICT_CODE,
  type WikiEntryEditorView,
} from '@daoyuan/workshop-administration/domain';

import { messages } from './messages';
import { WikiEntryEditorData } from './WikiEntryEditorData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShell = (key: keyof typeof workshopShellMessages.en) => translate(workshopShellMessages, 'en', key);

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ snapshot: { status: 'authenticated' } }),
}));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const entryId = '018f0000-0000-7000-8000-00000000000a';
const headId = '018f0000-0000-7000-8000-0000000000b1';
const otherId = '018f0000-0000-7000-8000-0000000000b2';
const earlierId = '018f0000-0000-7000-8000-0000000000b0';
const release = { releaseId: '018f0000-0000-7000-8000-0000000000aa', version: '1.0.0', displayName: 'Pack' };
const entryPath = `/workshop/api/admin/wiki/entries/${entryId}`;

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

/** The entry at `headId`, with an earlier revision in its history to restore. */
function restorableView(): WikiEntryEditorView {
  const current = view(headId);
  return { ...current, history: [...current.history, revision(earlierId, 'Earlier sect')] };
}

function characterView(): WikiEntryEditorView {
  const lore = view(headId);
  return {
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
}

type RevisionCommand = Readonly<{
  operationId: string;
  base: string | null;
  action: Readonly<Record<string, unknown>>;
}>;
type Answer = (() => Response) | 'network-failure';

const published = (publication: 'started' | 'not_started' = 'started') => () => (
  Response.json({ schemaVersion: 1, data: { revisionId: otherId, publication } })
);
const conflict = () => Response.json(
  { schemaVersion: 1, data: { code: WIKI_REVISION_CONFLICT_CODE, message: 'revision conflict' } },
  { status: 409 },
);

/**
 * The entry read answers from `reads` in turn (repeating the last; `null` is an outage); revision
 * commands answer from `commands` in turn. Records every command's body.
 */
function stubServer({ reads, commands = [published()], revisions = [] }: Readonly<{
  reads: readonly (WikiEntryEditorView | null)[];
  commands?: readonly Answer[];
  /** The answers of successive revision reads. */
  revisions?: readonly (() => Response | Promise<Response>)[];
}>) {
  let revisionReads = 0;
  const sent: RevisionCommand[] = [];
  let readCount = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), window.location.origin);
    if (pathname === '/api/v1/workshop-wiki/visibility') return new Response(null, { status: 204 });
    if (init?.method === 'POST') {
      expect(pathname).toBe(`${entryPath}/revisions`);
      const answer = commands[Math.min(sent.length, commands.length - 1)]!;
      sent.push((JSON.parse(String(init.body)) as { data: RevisionCommand }).data);
      if (answer === 'network-failure') throw new TypeError('Failed to fetch');
      return answer();
    }
    if (pathname.startsWith(`${entryPath}/revisions/`)) {
      revisionReads += 1;
      return revisions[revisionReads - 1]!();
    }
    expect(pathname).toBe(entryPath);
    const read = reads[Math.min(readCount, reads.length - 1)];
    readCount += 1;
    return read === null
      ? Response.json({ schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'down' } }, { status: 503 })
      : Response.json({ schemaVersion: 1, data: read });
  }));
  return { sent, reads: () => readCount, revisionReads: () => revisionReads };
}

function renderEditor() {
  return render(
    <WorkshopDataProvider scopeKey="admin-session">
      <WikiEntryEditorData entryId={entryId} />
    </WorkshopDataProvider>,
  );
}

const body = () => screen.getByRole('textbox', { name: t('form.body') });
const publish = () => screen.getByRole('button', { name: t('form.save') });

afterEach(() => vi.unstubAllGlobals());

describe('Wiki entry editor', () => {
  it('keeps saving a hidden revision separate from republishing it', async () => {
    const current = view(headId);
    const hidden = { ...current.head!.revision, visibility: 'hidden' as const };
    const server = stubServer({ reads: [{
      ...current, head: { ...current.head!, revision: hidden }, history: [hidden], public: false, published: 'absent',
    }] });
    renderEditor();
    fireEvent.change(await screen.findByRole('textbox', { name: t('form.body') }), { target: { value: 'Corrected' } });
    expect(screen.getByRole('button', { name: t('form.republish') })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: t('form.saveHidden') }));
    await waitFor(() => expect(server.sent).toMatchObject([{ action: { type: 'save' } }]));
  });

  it('saves the form against the head it was loaded from and reloads the entry', async () => {
    const server = stubServer({ reads: [view(headId)] });
    renderEditor();

    fireEvent.change(await screen.findByRole('textbox', { name: t('form.body') }), { target: { value: 'Corrected' } });
    fireEvent.click(publish());

    expect(await screen.findByText(t('notice.saved'))).toBeInTheDocument();
    expect(server.sent).toEqual([{
      operationId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
      base: headId,
      action: {
        type: 'save',
        content: {
          kind: 'lore', title: 'Sect', aliases: [], keywords: [], summary: '', body: 'Corrected', category: 'factions',
        },
      },
    }]);
    await waitFor(() => expect(server.reads()).toBe(2));
  });

  it('sends one command for a form submitted twice before it renders again', async () => {
    const server = stubServer({ reads: [view(headId)] });
    renderEditor();
    const form = (await screen.findByRole('textbox', { name: t('form.body') })).closest('form')!;

    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(await screen.findByText(t('notice.saved'))).toBeInTheDocument();
    expect(server.sent).toHaveLength(1);
  });

  it('keeps the text after a conflict and pauses saving until the latest revision is loaded', async () => {
    // The reload after the conflict finds the revision another editor selected.
    stubServer({ reads: [view(headId), view(otherId, 'Their text')], commands: [conflict] });
    renderEditor();
    fireEvent.change(await screen.findByRole('textbox', { name: t('form.body') }), {
      target: { value: 'My correction' },
    });

    fireEvent.click(publish());

    expect(await screen.findByText(t('notice.conflict'))).toBeInTheDocument();
    await waitFor(() => expect(publish()).toBeDisabled());
    expect(body()).toHaveValue('My correction');
  });

  it.each(['head', 'close'])('keeps a late revision out of the preview after choosing %s', async (choice) => {
    let finish!: (response: Response) => void;
    const delayed = new Promise<Response>((resolve) => { finish = resolve; });
    const server = stubServer({ reads: [restorableView()], revisions: [() => delayed] });
    renderEditor();
    const [head, earlier] = await screen.findAllByRole('button', { name: t('history.view') });
    fireEvent.click(earlier!);
    const preview = () => screen.queryByRole('region', { name: t('history.viewing') });
    await waitFor(() => expect(server.revisionReads()).toBe(1));
    fireEvent.click(choice === 'head' ? head! : screen.getByRole('button', { name: t('history.close') }));

    await act(async () => {
      finish(Response.json({
        schemaVersion: 1,
        data: { revisionId: earlierId, content: view(earlierId, 'Earlier text').head!.content, images: [] },
      }));
    });

    if (choice === 'head') {
      expect(preview()).toHaveTextContent(t('history.source', { version: release.version }));
      expect(preview()).toHaveTextContent('Body');
      expect(server.revisionReads()).toBe(1);
    } else {
      expect(preview()).not.toBeInTheDocument();
    }
  });

  it('withdraws the editor and cached revisions when another revision loses access', async () => {
    const initial = restorableView();
    stubServer({
      reads: [{ ...initial, history: [...initial.history, revision(otherId, 'Another revision')] }, view(headId, 'After retry')],
      revisions: [
        () => Response.json({
          schemaVersion: 1,
          data: { revisionId: earlierId, content: view(earlierId, 'Earlier text').head!.content, images: [] },
        }),
        () => Response.json({ schemaVersion: 1, data: { code: 'FORBIDDEN', message: 'denied' } }, { status: 403 }),
      ],
    });
    renderEditor();
    const [, earlier, other] = await screen.findAllByRole('button', { name: t('history.view') });
    fireEvent.click(earlier!);
    await screen.findByText('Earlier text');
    fireEvent.click(other!);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: t('form.body') })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: t('history.title') })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: t('history.retry') }));
    expect(await screen.findByRole('textbox', { name: t('form.body') })).toHaveValue('After retry');
  });

  it.each([404, 503])('names a revision read that failed with %s and reads it again on request', async (status) => {
    const failureId = '018f0000-0000-4000-8000-0000000000f1';
    stubServer({
      reads: [restorableView()],
      revisions: [
        () => Response.json(
          { schemaVersion: 1, data: { code: status === 404 ? 'NOT_FOUND' : 'SERVICE_UNAVAILABLE', message: 'failed' } },
          { status, headers: { 'X-DaoYuan-Failure-Id': failureId } },
        ),
        () => Response.json({ schemaVersion: 1, data: { revisionId: earlierId, content: view(earlierId).head!.content, images: [] } }),
      ],
    });
    renderEditor();

    fireEvent.click((await screen.findAllByRole('button', { name: t('history.view') }))[1]!);
    const viewer = await screen.findByRole('region', { name: t('history.viewing') });
    expect(await within(viewer).findByText(t('history.loadFailed'))).toBeInTheDocument();
    expect(viewer).toHaveTextContent(failureId);

    fireEvent.click(within(viewer).getByRole('button', { name: t('history.retry') }));
    await waitFor(() => expect(within(viewer).queryByText(t('history.loadFailed'))).not.toBeInTheDocument());
    expect(viewer).toHaveTextContent('Body');
  });

  it('replaces the text with the latest revision on request', async () => {
    stubServer({ reads: [view(headId), view(otherId, 'Their text')], commands: [conflict] });
    renderEditor();
    fireEvent.change(await screen.findByRole('textbox', { name: t('form.body') }), {
      target: { value: 'My correction' },
    });
    fireEvent.click(publish());
    const loadLatest = await screen.findByRole('button', { name: t('editor.loadLatest') });

    fireEvent.click(loadLatest);

    expect(body()).toHaveValue('Their text');
    expect(publish()).toBeEnabled();
  });

  it('loads a restored revision into the form and saves against it', async () => {
    // The restore selects `otherId`, holding the earlier revision's text.
    const server = stubServer({ reads: [restorableView(), view(otherId, 'Earlier text')] });
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: t('history.restore') }));
    await waitFor(() => expect(body()).toHaveValue('Earlier text'));
    await waitFor(() => expect(publish()).toBeEnabled());

    fireEvent.click(publish());

    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1]).toMatchObject({ base: otherId, action: { type: 'save', content: { body: 'Earlier text' } } });
  });

  it('loads the restored revision once a failed reload after the restore is retried', async () => {
    stubServer({ reads: [restorableView(), null, view(otherId, 'Earlier text')] });
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: t('history.restore') }));
    const retry = await screen.findByRole('button', { name: tShell('stalenote.retry') });

    fireEvent.click(retry);

    await waitFor(() => expect(body()).toHaveValue('Earlier text'));
    expect(screen.queryByRole('button', { name: t('editor.loadLatest') })).not.toBeInTheDocument();
  });

  it('keeps edited text through a restore and pauses saving until the latest revision is loaded', async () => {
    stubServer({ reads: [restorableView(), view(otherId, 'Earlier text')] });
    renderEditor();
    fireEvent.change(await screen.findByRole('textbox', { name: t('form.body') }), { target: { value: 'My draft' } });

    fireEvent.click(screen.getByRole('button', { name: t('history.restore') }));

    expect(await screen.findByRole('button', { name: t('editor.loadLatest') })).toBeInTheDocument();
    expect(body()).toHaveValue('My draft');
    expect(publish()).toBeDisabled();
  });

  it('starts a first revision from the source entry', async () => {
    const server = stubServer({ reads: [view(null)], commands: [published('not_started')] });
    renderEditor();
    expect(await screen.findByRole('textbox', { name: t('form.body') })).toHaveValue('Source text');
    fireEvent.change(screen.getByRole('textbox', { name: t('form.category') }), { target: { value: 'factions' } });

    fireEvent.click(publish());

    expect(await screen.findByText(t('notice.savedNotStarted'))).toBeInTheDocument();
    expect(server.sent[0]).toMatchObject({ base: null, action: { type: 'save', content: { title: 'Sect entry' } } });
  });

  it('repeats the operation ID when the first attempt’s outcome is unknown', async () => {
    const server = stubServer({ reads: [view(null)], commands: ['network-failure', published()] });
    renderEditor();
    fireEvent.change(await screen.findByRole('textbox', { name: t('form.category') }), {
      target: { value: 'factions' },
    });
    fireEvent.click(publish());
    await waitFor(() => expect(publish()).toBeEnabled());

    fireEvent.click(publish());

    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1]!.operationId).toBe(server.sent[0]!.operationId);
  });

  it('shows a character’s facets in labelled fields with the game’s values as suggestions', async () => {
    stubServer({ reads: [characterView()] });
    renderEditor();

    const world = await screen.findByRole('combobox', { name: t('facet.world') });
    expect(world).toHaveValue('玄天界');
    const suggestions = within((world as HTMLInputElement).list!).getAllByRole('option', { hidden: true });
    expect(suggestions.map((option) => option.getAttribute('value')))
      .toEqual(builtinWikiCharacterFacetValues('world'));
    // The game defines no list of realms, so the field offers none.
    expect(screen.getByRole('textbox', { name: t('facet.realm') })).not.toHaveAttribute('list');
    expect(screen.getByRole('textbox', { name: t('form.extras') })).toHaveValue('灵根: 木');
  });

  it('saves edited facets and drops the ones cleared', async () => {
    const server = stubServer({ reads: [characterView()] });
    renderEditor();
    fireEvent.change(await screen.findByRole('combobox', { name: t('facet.realmTier') }), {
      target: { value: '金丹期' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: t('facet.world') }), { target: { value: '' } });

    fireEvent.click(publish());

    expect(await screen.findByText(t('notice.saved'))).toBeInTheDocument();
    expect(server.sent[0]!.action).toEqual({
      type: 'save',
      content: {
        kind: 'character', title: 'Lin', aliases: [], keywords: [], summary: '', body: 'Body',
        facets: { realmTier: '金丹期' }, extras: { 灵根: '木' },
      },
    });
  });

  it.each([
    ['lore', `/vws/lore/${entryId}`],
    ['character', `/vws/characters/${entryId}`],
  ] as const)('links a live %s entry to its Workshop detail route on the Wiki', async (kind, href) => {
    stubServer({ reads: [{ ...view(headId), kind }] });
    renderEditor();

    expect(await screen.findByRole('link', { name: t('editor.openOnWiki') })).toHaveAttribute('href', href);
  });

  it('does not send content the contract rejects', async () => {
    const server = stubServer({ reads: [view(headId)] });
    renderEditor();
    fireEvent.change(await screen.findByRole('textbox', { name: t('form.category') }), { target: { value: 'a/b' } });

    fireEvent.click(publish());

    expect(await screen.findByText(t('form.invalid'))).toBeInTheDocument();
    expect(server.sent).toHaveLength(0);
  });
});
