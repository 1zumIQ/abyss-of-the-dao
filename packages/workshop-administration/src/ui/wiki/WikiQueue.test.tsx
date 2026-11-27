/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WikiQueueQuery, WikiQueueView } from '@daoyuan/workshop-administration/domain';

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

const generationPlan = {
  status: 'ready',
  packageId: 'dlc:daoyuan.pack',
  model: 'anthropic:direct/writer@default',
  sdkRevision: '0'.repeat(40),
  runs: [{
    release: { releaseId: heads[0], version: '0.9.4' }, fallback: false, entries: 23,
    kept: { human: 2, hidden: 1, newer_source: 1, unchanged_source: 3, in_progress: 0 }, runId: null,
    lanes: [{ lane: 0, groups: 1, entries: 12, workflowRunId: null }, { lane: 1, groups: 1, entries: 11, workflowRunId: null }],
  }],
};

type BulkCommand = Readonly<{
  operationId: string;
  target: unknown;
  action: Readonly<{ type: string; apply?: boolean; reason?: string }>;
}>;

/**
 * The Wiki command endpoints: bulk actions answer from `bulk` in turn (repeating the last), a
 * generation plan answers `generationPlan`. Records each command's data.
 */
function stubServer(bulk: readonly ((command: BulkCommand) => unknown)[] = []) {
  const sent = { bulk: [] as BulkCommand[], generation: [] as unknown[] };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), window.location.origin);
    const command = (JSON.parse(String(init?.body)) as { data: BulkCommand }).data;
    if (pathname === '/workshop/api/admin/wiki/generation') {
      sent.generation.push(command);
      return Response.json({ schemaVersion: 1, data: generationPlan });
    }
    expect(pathname).toBe('/workshop/api/admin/wiki/queue/bulk');
    const answer = bulk[Math.min(sent.bulk.length, bulk.length - 1)]!;
    sent.bulk.push(command);
    return Response.json({ schemaVersion: 1, data: answer(command) });
  }));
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
    const sent = stubServer([
      () => ({ action: 'mark_reviewed', changed: 200, unchanged: 0, remaining: true }),
      () => ({ action: 'mark_reviewed', changed: 36, unchanged: 0, remaining: false }),
    ]);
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
    const sent = stubServer([
      () => ({ action: 'hide', changed: 1, unchanged: 0, remaining: false, publication: 'started' }),
    ]);
    renderQueue();
    fireEvent.click(screen.getByRole('checkbox', { name: t('queue.selectEntry', { title: '青云宗' }) }));
    fireEvent.click(screen.getByRole('button', { name: t('queue.hide') }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: t('queue.hideTitle', { count: '1' }) })).toBeInTheDocument();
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

  it('plans the work’s missing and outdated pages when the dialog opens', async () => {
    const sent = stubServer();
    const { rerender } = renderQueue();
    selectPage();

    rerender({ generateOpen: true });

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('button', { name: t('generate.confirm', { count: '23' }) })).toBeEnabled();
    expect(within(dialog).getByText(t('generate.skippedBecause', {
      reasons: [
        t('generate.skippedHuman', { count: '2' }),
        t('generate.skippedHidden', { count: '1' }),
        t('generate.skippedNewer', { count: '1' }),
        t('generate.skippedUnchanged', { count: '3' }),
      ].join(' · '),
    }))).toBeInTheDocument();
    expect(sent.generation).toEqual([{ packageId: 'dlc:daoyuan.pack', apply: false }]);
  });

  describe('regenerating the selection', () => {
    const regenerate = (command: BulkCommand) => ({
      action: 'regenerate',
      overflow: false,
      works: [{
        packageId: 'dlc:daoyuan.pack', title: '青云宗扩展', status: 'ready', reason: null, entries: 2,
        kept: { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 }, lanes: 1,
        runIds: command.action.apply ? ['019b1022-8a8e-7a86-96e8-3d458ac39c31'] : [],
      }],
    });

    async function openRegenerate() {
      selectPage();
      fireEvent.click(screen.getByRole('button', { name: t('queue.regenerate') }));
      const dialog = await screen.findByRole('dialog');
      return within(dialog).findByRole('button', { name: t('generate.confirm', { count: '2' }) });
    }

    it('plans a regeneration of the selection before it starts anything', async () => {
      const sent = stubServer([regenerate]);
      renderQueue();

      await openRegenerate();

      expect(sent.bulk.map((command) => command.action)).toEqual([{ type: 'regenerate', apply: false }]);
    });

    it('reuses the confirmed regeneration when its response is lost', async () => {
      const sent = stubServer([regenerate, () => { throw new TypeError('Connection lost'); }, regenerate]);
      renderQueue();
      const confirm = await openRegenerate();

      fireEvent.click(confirm);
      await waitFor(() => {
        expect(sent.bulk).toHaveLength(2);
        expect(confirm).toBeEnabled();
      });
      fireEvent.click(confirm);

      expect(await screen.findByText(t('generate.started', { count: '2' }))).toBeInTheDocument();
      expect(sent.bulk[1]!.action).toEqual({ type: 'regenerate', apply: true });
      expect(sent.bulk[2]).toEqual(sent.bulk[1]);
    });
  });
});
