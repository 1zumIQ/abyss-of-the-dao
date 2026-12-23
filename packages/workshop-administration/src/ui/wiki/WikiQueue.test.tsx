/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import {
  WIKI_HIDE_REASON_MAX_CHARS,
  wikiAuthoringUuidSchema,
  wikiBulkCommandSchema,
  wikiGenerationCommandSchema,
  WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT,
  type WikiBulkCommand,
  type WikiBulkResult,
  type WikiGenerationCommand,
  type WikiQueueQuery,
  type WikiQueueView,
} from '@daoyuan/workshop-administration/domain';

import { messages as sharedMessages } from '../shared-messages';
import { messages } from './messages';
import { WikiQueue } from './WikiQueue';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const WORK = '019b1022-8a8e-7a86-96e8-3d458ac39c01';
const entries = ['019b1022-8a8e-7a86-96e8-3d458ac39c11', '019b1022-8a8e-7a86-96e8-3d458ac39c12'] as const;
const heads = ['019b1022-8a8e-7a86-96e8-3d458ac39c21', '019b1022-8a8e-7a86-96e8-3d458ac39c22'] as const;

const query: WikiQueueQuery = {
  queue: 'unreviewed', search: '', packageRecordId: null, kind: 'all', model: null, cursor: null,
};

const view: WikiQueueView = {
  items: entries.map((entryId, index) => ({
    entryId,
    kind: index === 0 ? 'character' : 'lore',
    name: index === 0 ? '云中子' : '青云宗',
    work: { packageRecordId: WORK, packageId: 'dlc:daoyuan.pack', title: '青云宗扩展', version: '0.9.4' },
    head: {
      revisionId: heads[index]!,
      title: index === 0 ? '云中子' : '青云宗',
      visibility: 'listed',
      contentAuthor: 'agent',
      model: 'anthropic:direct/writer@default',
      sourceVersion: '0.9.4',
      sourceCurrent: true,
      writtenAt: '2026-11-14T09:12:00.000Z',
      reviewedAt: null,
    },
  })),
  total: 1_036,
  counts: { unreviewed: 1_036, missing: 412, outdated: 87, hidden: 23, all: 2_318 },
  failedRuns: 2,
  works: [{
    packageRecordId: WORK, packageId: 'dlc:daoyuan.pack', title: '青云宗扩展', publisherDisplayName: '清风',
    version: '0.9.4', entries: 214, missing: 19, outdated: 8,
  }],
  models: ['anthropic:direct/writer@default'],
  nextCursor: { sortAt: '2026-11-14T09:12:00.000Z', entryId: entries[1] },
};

const generationReply = (apply: boolean) => ({
  status: 'ready',
  packageId: 'dlc:daoyuan.pack',
  model: 'anthropic:direct/writer@default',
  sdkRevision: '0'.repeat(40),
  runs: [{
    release: { releaseId: heads[0], version: '0.9.4' }, fallback: false, entries: 12,
    kept: { human: 1, hidden: 1, newer_source: 0, unchanged_source: 1, in_progress: 0 }, runId: apply ? entries[0] : null,
    lanes: [{ lane: 0, groups: 1, entries: 12, workflowRunId: apply ? `wiki-generation-${entries[0]}-0` : null }],
  }, {
    release: { releaseId: heads[1], version: '0.9.3' }, fallback: true, entries: 11,
    kept: { human: 1, hidden: 0, newer_source: 1, unchanged_source: 2, in_progress: 0 }, runId: apply ? entries[1] : null,
    lanes: [{ lane: 0, groups: 1, entries: 11, workflowRunId: apply ? `wiki-generation-${entries[1]}-0` : null }],
  }],
});

function stubServer(...bulkReplies: (WikiBulkResult | Error)[]) {
  const sent = {
    bulk: [] as WikiBulkCommand['data'][],
    generation: [] as { command: WikiGenerationCommand['data']; key: string | null }[],
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), window.location.origin);
    const body: unknown = JSON.parse(String(init?.body));
    if (pathname === '/workshop/api/admin/wiki/generation') {
      const command = wikiGenerationCommandSchema.parse(body).data;
      const key = wikiAuthoringUuidSchema.nullable().parse(new Headers(init?.headers).get('Idempotency-Key'));
      sent.generation.push({ command, key });
      return Response.json({ schemaVersion: 1, data: generationReply(command.apply) });
    }
    expect(pathname).toBe('/workshop/api/admin/wiki/queue/bulk');
    sent.bulk.push(wikiBulkCommandSchema.parse(body).data);
    const reply = bulkReplies.shift();
    if (reply === undefined) throw new Error('Unexpected Wiki bulk request');
    if (reply instanceof Error) throw reply;
    return Response.json({ schemaVersion: 1, data: reply });
  });
  return sent;
}

function renderQueue(overrides: Partial<ComponentProps<typeof WikiQueue>> = {}) {
  const onReadModelChanged = vi.fn(async () => undefined);
  const queue = (props: Partial<ComponentProps<typeof WikiQueue>>) => (
    <WikiQueue
      generateOpen={false}
      onGenerateOpenChange={vi.fn()}
      onReadModelChanged={onReadModelChanged}
      pager={null}
      query={query}
      search={{ label: 'Search entries', placeholder: 'Search', value: '', onValueChange: vi.fn() }}
      view={view}
      {...props}
    />
  );
  const { rerender } = render(queue(overrides));
  return { onReadModelChanged, rerender: (props: Partial<ComponentProps<typeof WikiQueue>>) => rerender(queue(props)) };
}

const unreviewed = t('wiki.queue.unreviewed');
const selectionBar = () => screen.getByRole('region', { name: t('queue.selection') });
const selectPage = () => fireEvent.click(screen.getByRole('checkbox', { name: t('queue.selectPage') }));

function selectWholeQueue() {
  selectPage();
  fireEvent.click(within(selectionBar()).getByRole('button', {
    name: t('queue.selectAll', { count: '1,036', queue: unreviewed }),
  }));
}

/** A generation scope's radio, named by its label and its hint. */
const scope = (dialog: HTMLElement, label: string, hint: string) => within(dialog).getByRole('radio', {
  name: (name) => name.startsWith(label) && name.endsWith(hint),
});

afterEach(() => vi.unstubAllGlobals());

describe('the Wiki queues', () => {
  it('shows each queue with its count and the generation runs with their failures', () => {
    renderQueue();

    const tabs = screen.getByRole('navigation', { name: t('wiki.tabs') });
    expect(within(tabs).getByRole('link', { name: `${unreviewed} 1,036` })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: `${t('wiki.queue.missing')} 412` }))
      .toHaveAttribute('href', '/workshop/admin/wiki?queue=missing');
    expect(within(tabs).getByRole('link', {
      name: `${t('wiki.queue.runs')} ${t('wiki.runsFailed', { count: '2' })}`,
    })).toHaveAttribute('href', '/workshop/admin/wiki/runs');
    expect(screen.getByRole('status')).toHaveTextContent(t('queue.total', { count: '1,036' }));
  });

  it('shows a failed-run count at its read limit as a lower bound', () => {
    renderQueue({ view: { ...view, failedRuns: WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT } });

    expect(screen.getByRole('link', {
      name: `${t('wiki.queue.runs')} ${t('wiki.runsFailed', { count: '99+' })}`,
    })).toBeInTheDocument();
  });

  it('offers to widen a checked page to the whole queue', () => {
    renderQueue();

    selectPage();
    expect(selectionBar()).toHaveTextContent(t('queue.selected', { count: '2' }));
    fireEvent.click(within(selectionBar()).getByRole('button', {
      name: t('queue.selectAll', { count: '1,036', queue: unreviewed }),
    }));

    expect(selectionBar()).toHaveTextContent(t('queue.allSelected', { count: '1,036', queue: unreviewed }));
  });

  it('marks the whole queue reviewed round by round under one operation', async () => {
    const sent = stubServer(
      { action: 'mark_reviewed', changed: 200, unchanged: 0, remaining: true },
      { action: 'mark_reviewed', changed: 36, unchanged: 0, remaining: false },
    );
    const { onReadModelChanged } = renderQueue();
    selectWholeQueue();

    fireEvent.click(within(selectionBar()).getByRole('button', { name: t('queue.markReviewed') }));

    expect(await screen.findByText(t('queue.reviewed', { count: '236' }))).toBeInTheDocument();
    expect(sent.bulk).toHaveLength(2);
    expect(sent.bulk[0]).toMatchObject({
      target: { type: 'filter', filter: { queue: 'unreviewed', search: '', packageRecordId: null, kind: 'all', model: null } },
      action: { type: 'mark_reviewed' },
    });
    // Both rounds belong to one action.
    expect(sent.bulk[1]!.operationId).toBe(sent.bulk[0]!.operationId);
    expect(onReadModelChanged).toHaveBeenCalled();
  });

  it('hides the checked rows with a reason, against the revisions the page showed', async () => {
    const sent = stubServer({ action: 'hide', changed: 1, unchanged: 0, remaining: false, publication: 'started' });
    renderQueue();
    fireEvent.click(screen.getByRole('checkbox', { name: t('queue.selectEntry', { title: '青云宗' }) }));
    fireEvent.click(screen.getByRole('button', { name: t('queue.hide') }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: t('queue.hideTitleOne', { count: '1' }) })).toBeInTheDocument();
    expect(within(dialog).getByText(
      translate(sharedMessages, 'en', 'moderationreasondialog.count', { count: 0, max: WIKI_HIDE_REASON_MAX_CHARS }),
    )).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: t('queue.hideReason') }), {
      target: { value: 'Spoils the ending' },
    });

    fireEvent.click(within(dialog).getByRole('button', {
      name: `${t('queue.hideConfirm')} ${t('queue.selected', { count: '1' })}`,
    }));

    await waitFor(() => expect(sent.bulk).toHaveLength(1));
    expect(sent.bulk[0]).toMatchObject({
      target: { type: 'entries', entries: [{ entryId: entries[1], revisionId: heads[1] }] },
      action: { type: 'hide', reason: 'Spoils the ending' },
    });
  });

  it('offers every kind of entry in the Kind filter', () => {
    stubServer();
    renderQueue();
    const filter = screen.getByRole('group', { name: t('packages.kind') });
    expect(within(filter).getAllByRole('link').map((link) => [link.textContent, new URL(link.getAttribute('href')!, 'https://x').searchParams.get('kind')])).toEqual([
      [t('packages.all'), null], [t('kind.character'), 'character'], [t('kind.lore'), 'lore'],
    ]);
  });

  it('names the checked rows’ work and offers the checked rows as one more scope', async () => {
    stubServer();
    const { rerender } = renderQueue();
    selectPage();

    rerender({ generateOpen: true });

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('group', { name: t('generate.work') }))
      .toHaveTextContent(t('generate.workContextBy', { publisher: '清风', version: '0.9.4', count: '214' }));
    const scopes = [
      scope(dialog, t('generate.scopeMissing'), t('generate.scopeMissingHint', { missing: '19', outdated: '8' })),
      scope(dialog, t('generate.scopeSelected', { count: '2' }), '云中子, 青云宗'),
      scope(dialog, t('generate.scopeAll'), t('generate.scopeAllHint')),
    ];
    expect(within(dialog).getAllByRole('radio')).toEqual(scopes);
    expect(scopes[0]).toBeChecked();
  });

  it('shows the work’s plan before sending an identified generation command on confirmation', async () => {
    const sent = stubServer();
    const { rerender } = renderQueue();
    selectPage();

    rerender({ generateOpen: true });

    const dialog = await screen.findByRole('dialog');
    const confirm = await within(dialog).findByRole('button', { name: t('generate.confirm', { count: '23' }) });
    expect(within(dialog).getByText(t('generate.skippedBecause', {
      reasons: [
        t('generate.skippedHuman', { count: '2' }),
        t('generate.skippedHidden', { count: '1' }),
        t('generate.skippedNewer', { count: '1' }),
        t('generate.skippedUnchanged', { count: '3' }),
      ].join(' · '),
    }))).toBeInTheDocument();
    expect(sent.generation).toEqual([{ command: { packageId: 'dlc:daoyuan.pack', apply: false }, key: null }]);

    fireEvent.click(confirm);
    expect(await screen.findByText(t('generate.started', { count: '23' }))).toBeInTheDocument();
    expect(sent.generation[1]).toEqual({ command: { packageId: 'dlc:daoyuan.pack', apply: true }, key: expect.any(String) });
  });

  describe('regenerating the selection', () => {
    const regenerate = (runIds: string[] = [], pages = 2): WikiBulkResult => ({
      action: 'regenerate',
      overflow: false,
      works: [{
        packageId: 'dlc:daoyuan.pack', title: '青云宗扩展', status: 'ready', reason: null, entries: pages,
        kept: { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 }, lanes: 1,
        runIds,
      }],
    });

    async function openRegenerate() {
      selectPage();
      fireEvent.click(screen.getByRole('button', { name: t('queue.regenerate') }));
      const dialog = await screen.findByRole('dialog');
      return within(dialog).findByRole('button', { name: t('generate.confirm', { count: '2' }) });
    }

    it('names the entry limit when the selection holds more', async () => {
      stubServer({ action: 'regenerate', overflow: true, works: [] });
      renderQueue();
      selectPage();
      fireEvent.click(screen.getByRole('button', { name: t('queue.regenerate') }));
      expect(await screen.findByText(t('generate.overflow', { count: '1,000' }))).toBeInTheDocument();
    });

    it('plans a regeneration of the selection before it starts anything', async () => {
      const sent = stubServer(regenerate());
      renderQueue();

      await openRegenerate();

      expect(sent.bulk.map((command) => command.action)).toEqual([{ type: 'regenerate', apply: false }]);
    });

    it('plans again when a queue refresh changes the checked rows behind the dialog', async () => {
      const sent = stubServer(regenerate(), regenerate([], 1), regenerate(['019b1022-8a8e-7a86-96e8-3d458ac39c31'], 1));
      const { rerender } = renderQueue();
      await openRegenerate();
      // Another editor selected a new revision of the second row while the dialog stays open.
      const revised = '019b1022-8a8e-7a86-96e8-3d458ac39c23';
      rerender({
        view: {
          ...view,
          items: view.items.map((item, index) => (
            index === 1 ? { ...item, head: { ...item.head!, revisionId: revised } } : item
          )),
        },
      });

      fireEvent.click(await screen.findByRole('button', { name: t('generate.confirmOne', { count: '1' }) }));

      expect(await screen.findByText(t('generate.startedOne', { count: '1' }))).toBeInTheDocument();
      const checked = (second: string) => ({
        type: 'entries',
        entries: [{ entryId: entries[0], revisionId: heads[0] }, { entryId: entries[1], revisionId: second }],
      });
      expect(sent.bulk.map(({ target, action }) => ({ target, action }))).toEqual([
        { target: checked(heads[1]), action: { type: 'regenerate', apply: false } },
        { target: checked(revised), action: { type: 'regenerate', apply: false } },
        { target: checked(revised), action: { type: 'regenerate', apply: true } },
      ]);
    });

    it('reuses the confirmed regeneration when its response is lost', async () => {
      const sent = stubServer(regenerate(), new TypeError('Connection lost'), regenerate(['019b1022-8a8e-7a86-96e8-3d458ac39c31']));
      renderQueue();
      const confirm = await openRegenerate();

      fireEvent.click(confirm);
      await screen.findByText(translate(workshopShellMessages, 'en', 'mutationfailure.networkUnconfirmed'));
      fireEvent.click(confirm);

      expect(await screen.findByText(t('generate.started', { count: '2' }))).toBeInTheDocument();
      expect(sent.bulk[1]!.action).toEqual({ type: 'regenerate', apply: true });
      expect(sent.bulk[2]).toEqual(sent.bulk[1]);
    });
  });
});
