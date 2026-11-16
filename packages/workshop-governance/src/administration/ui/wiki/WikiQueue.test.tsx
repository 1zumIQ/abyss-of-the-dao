/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WikiQueueQuery, WikiQueueView } from '@daoyuan/workshop-governance/administration/domain';

import { WikiQueue } from './WikiQueue';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const client = vi.hoisted(() => ({
  sendWikiBulkAction: vi.fn(),
  requestWikiGeneration: vi.fn(),
}));
vi.mock('./client', () => client);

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

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the Wiki queues', () => {
  it('shows each queue with its count and the generation runs with their failures', () => {
    renderQueue();
    const tabs = screen.getByRole('navigation', { name: 'Wiki queues' });
    expect(within(tabs).getByRole('link', { name: /Unreviewed 1,036/u })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: /Missing page 412/u })).toHaveAttribute('href', '/workshop/admin/wiki?queue=missing');
    expect(within(tabs).getByRole('link', { name: /Generation runs 2 failed/u })).toHaveAttribute('href', '/workshop/admin/wiki/runs');
    expect(screen.getByText('1,036 entries')).toBeInTheDocument();
  });

  it('widens a checked page to the whole queue and marks it reviewed round by round', async () => {
    client.sendWikiBulkAction
      .mockResolvedValueOnce({ action: 'mark_reviewed', changed: 200, unchanged: 0, remaining: true })
      .mockResolvedValueOnce({ action: 'mark_reviewed', changed: 36, unchanged: 0, remaining: false });
    const { onReadModelChanged } = renderQueue();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select this page' }));
    const bar = screen.getByRole('region', { name: 'Selection' });
    expect(bar).toHaveTextContent('2 selected on this page');
    fireEvent.click(within(bar).getByRole('button', { name: 'Select all 1,036 in Unreviewed' }));
    expect(bar).toHaveTextContent('All 1,036 in Unreviewed selected');

    fireEvent.click(within(bar).getByRole('button', { name: 'Mark reviewed' }));
    await waitFor(() => expect(screen.getByText('236 pages marked reviewed.')).toBeInTheDocument());
    expect(client.sendWikiBulkAction).toHaveBeenCalledTimes(2);
    expect(client.sendWikiBulkAction.mock.calls[0]![0]).toMatchObject({
      target: { type: 'filter', filter: { queue: 'unreviewed', search: '', packageRecordId: null, kind: 'all', model: null } },
      action: { type: 'mark_reviewed' },
    });
    // Both rounds belong to one action.
    expect(client.sendWikiBulkAction.mock.calls[1]![0].operationId).toBe(client.sendWikiBulkAction.mock.calls[0]![0].operationId);
    expect(onReadModelChanged).toHaveBeenCalled();
  });

  it('hides the checked rows with a reason, against the revisions the page showed', async () => {
    client.sendWikiBulkAction.mockResolvedValue({ action: 'hide', changed: 1, unchanged: 0, remaining: false, publication: 'started' });
    renderQueue();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select 青云宗' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide…' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Hide 1 Wiki pages' })).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Reason' }), { target: { value: 'Spoils the ending' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Hide / }));

    await waitFor(() => expect(client.sendWikiBulkAction).toHaveBeenCalledWith(expect.objectContaining({
      target: { type: 'entries', entries: [{ entryId: entries[1], revisionId: heads[1] }] },
      action: { type: 'hide', reason: 'Spoils the ending' },
    })));
  });

  it('generates for the checked rows\' work, with the checked rows as one more scope', async () => {
    client.requestWikiGeneration.mockResolvedValue({
      status: 'ready',
      packageId: 'dlc:daoyuan.pack',
      model: 'anthropic:direct/writer@default',
      sdkRevision: '0'.repeat(40),
      runs: [{
        release: { releaseId: heads[0], version: '0.9.4' }, fallback: false, entries: 23,
        kept: { human: 2, hidden: 1, newer_source: 1 }, runId: null,
        lanes: [{ lane: 0, groups: 1, entries: 12, workflowRunId: null }, { lane: 1, groups: 1, entries: 11, workflowRunId: null }],
      }],
    });
    const { rerender } = renderQueue();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select this page' }));
    rerender({ generateOpen: true });

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('group', { name: 'Work' })).toHaveTextContent('by 清风 · v0.9.4 · 214 entries');
    const scopes = within(dialog).getAllByRole('radio');
    expect(scopes.map((radio) => radio.closest('label')?.textContent)).toEqual([
      'Missing and outdated pages19 without a page, 8 written for an older release',
      'The 2 selected entries云中子, 青云宗',
      'Every entry the rules allowRewrites Agent pages too; up to 1,000 entries per request',
    ]);
    expect(scopes[0]).toBeChecked();
    expect(await within(dialog).findByRole('button', { name: 'Generate 23 pages' })).toBeEnabled();
    expect(within(dialog).getByText('Skipped: 2 written by a person · 1 hidden · 1 has a page from a newer release')).toBeInTheDocument();
    expect(client.requestWikiGeneration).toHaveBeenCalledWith({ packageId: 'dlc:daoyuan.pack', apply: false });
  });

  it('plans a regeneration of the selection before it starts anything', async () => {
    client.sendWikiBulkAction.mockImplementation(async ({ action }: { action: { apply: boolean } }) => ({
      action: 'regenerate',
      overflow: false,
      works: [{
        packageId: 'dlc:daoyuan.pack', title: '青云宗扩展', status: 'ready', reason: null, entries: 2,
        kept: { human: 0, hidden: 0, newer_source: 0 }, lanes: 1, runIds: action.apply ? ['019b1022-8a8e-7a86-96e8-3d458ac39c31'] : [],
      }],
    }));
    renderQueue();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select this page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate…' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = await within(dialog).findByRole('button', { name: 'Generate 2 pages' });
    expect(client.sendWikiBulkAction).toHaveBeenCalledTimes(1);
    expect(client.sendWikiBulkAction.mock.calls[0]![0].action).toEqual({ type: 'regenerate', apply: false });

    fireEvent.click(confirm);
    await waitFor(() => expect(screen.getByText('Generation started for 2 pages.')).toBeInTheDocument());
    expect(client.sendWikiBulkAction.mock.calls[1]![0].action).toEqual({ type: 'regenerate', apply: true });
  });
});
