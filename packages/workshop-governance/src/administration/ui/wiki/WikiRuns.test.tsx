/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WikiRunDetailView, WikiRunsView } from '@daoyuan/workshop-governance/administration/domain';

import { WikiRuns } from './WikiRuns';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const RUN = '019b1022-8a8e-7a86-96e8-3d458ac39d01';
const ENTRY = '019b1022-8a8e-7a86-96e8-3d458ac39d11';
const WORK = '019b1022-8a8e-7a86-96e8-3d458ac39d21';

const detail: WikiRunDetailView = {
  run: undefined as never,
  entries: [
    { entryId: ENTRY, name: '紫霄雷池', kind: 'lore', outcome: 'refused', reason: null, problems: 'A citation does not resolve' },
    { entryId: WORK, name: '天劫录', kind: 'lore', outcome: 'selected', reason: null, problems: null },
  ],
};

const client = vi.hoisted(() => ({
  retryWikiRun: vi.fn(),
  useWikiRun: vi.fn(),
}));
vi.mock('./client', () => client);

const view: WikiRunsView = {
  items: [{
    runId: RUN,
    work: { packageRecordId: WORK, packageId: 'dlc:daoyuan.pack', title: '雷劫重制', version: '2.4.1' },
    trigger: { type: 'event', event: 'release_published' },
    scope: 'release',
    rewrite: false,
    fallback: false,
    model: 'anthropic:direct/writer@default',
    lanes: 4,
    planned: 44,
    written: 41,
    skipped: 0,
    failed: 3,
    status: 'partial',
    startedAt: '2026-11-14T07:35:00.000Z',
    finishedAt: '2026-11-14T07:41:40.000Z',
    retried: false,
  }],
  total: 1,
  counts: { unreviewed: 1, missing: 0, outdated: 0, hidden: 0, all: 1 },
  failedRuns: 1,
  nextCursor: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  client.useWikiRun.mockReturnValue({ data: detail, error: undefined });
});

function renderRuns() {
  const onReadModelChanged = vi.fn(async () => undefined);
  render(
    <WikiRuns
      onReadModelChanged={onReadModelChanged}
      pager={null}
      query={{ search: '', status: 'all', startedBy: 'anyone', cursor: null }}
      search={{ label: 'Search runs', placeholder: 'Search', value: '', onValueChange: vi.fn() }}
      view={view}
    />,
  );
  return { onReadModelChanged };
}

describe('the generation runs', () => {
  it('names what started a run and opens it to its failed entries first', () => {
    renderRuns();
    expect(screen.getByText('Release published')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '41 written, 0 skipped, 3 failed' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand 雷劫重制 v2.4.1' }));
    expect(screen.getByRole('button', { name: 'Failed 1' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('A citation does not resolve')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open 紫霄雷池' })).toHaveAttribute('href', `/workshop/admin/wiki/entries/${ENTRY}`);
    fireEvent.click(screen.getByRole('button', { name: 'Written 1' }));
    expect(screen.getByText('天劫录')).toBeInTheDocument();
  });

  it('retries the failed entries of a finished run', async () => {
    client.retryWikiRun.mockResolvedValue({
      status: 'ready', packageId: 'dlc:daoyuan.pack', model: 'm', sdkRevision: 'a'.repeat(40),
      runs: [{
        release: { releaseId: RUN, version: '2.4.1' }, fallback: false, entries: 3,
        kept: { human: 0, hidden: 0, newer_source: 0 }, runId: RUN, lanes: [],
      }],
    });
    const { onReadModelChanged } = renderRuns();
    const row = screen.getByRole('row', { name: /雷劫重制/u });
    fireEvent.click(within(row).getByRole('button', { name: 'Retry failed entries of 雷劫重制 v2.4.1' }));
    await waitFor(() => expect(screen.getByText('A new run writes the 3 failed entries.')).toBeInTheDocument());
    expect(client.retryWikiRun).toHaveBeenCalledWith(RUN);
    expect(onReadModelChanged).toHaveBeenCalled();
  });
});
