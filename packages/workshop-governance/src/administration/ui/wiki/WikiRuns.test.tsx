/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import type { WikiRunDetailView, WikiRunsView } from '@daoyuan/workshop-governance/administration/domain';

import { messages } from './messages';
import { WikiRuns } from './WikiRuns';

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

const RUN = '019b1022-8a8e-7a86-96e8-3d458ac39d01';
const ENTRY = '019b1022-8a8e-7a86-96e8-3d458ac39d11';
const WORK = '019b1022-8a8e-7a86-96e8-3d458ac39d21';
/** The run's name as its row's controls carry it: the work and its version. */
const runName = '雷劫重制 v2.4.1';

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

const detail: WikiRunDetailView = {
  run: view.items[0]!,
  entries: [
    { entryId: ENTRY, name: '紫霄雷池', kind: 'lore', outcome: 'refused', reason: null, problems: 'A citation does not resolve' },
    { entryId: WORK, name: '天劫录', kind: 'lore', outcome: 'selected', reason: null, problems: null },
  ],
};

const retryPlan = {
  status: 'ready', packageId: 'dlc:daoyuan.pack', model: 'm', sdkRevision: 'a'.repeat(40),
  runs: [{
    release: { releaseId: RUN, version: '2.4.1' }, fallback: false, entries: 3,
    kept: { human: 0, hidden: 0, newer_source: 0 }, runId: RUN, lanes: [],
  }],
};

/** The run's outcomes read and its retry command; records each request's method and path. */
function stubServer() {
  const requests: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), window.location.origin);
    requests.push(`${init?.method ?? 'GET'} ${pathname}`);
    if (init?.method === 'POST') {
      expect(pathname).toBe(`/workshop/api/admin/wiki/runs/${RUN}/retry`);
      return Response.json({ schemaVersion: 1, data: retryPlan });
    }
    expect(pathname).toBe(`/workshop/api/admin/wiki/runs/${RUN}`);
    return Response.json({ schemaVersion: 1, data: detail });
  }));
  return requests;
}

function renderRuns() {
  const onReadModelChanged = vi.fn(async () => undefined);
  render(
    <WorkshopDataProvider scopeKey="admin-session">
      <WikiRuns
        onReadModelChanged={onReadModelChanged}
        pager={null}
        query={{ search: '', status: 'all', startedBy: 'anyone', cursor: null }}
        search={{ label: 'Search runs', placeholder: 'Search', value: '', onValueChange: vi.fn() }}
        view={view}
      />
    </WorkshopDataProvider>,
  );
  return { onReadModelChanged };
}

async function expandRun() {
  fireEvent.click(screen.getByRole('button', { name: t('runs.expandRun', { name: runName }) }));
  return screen.findByRole('group', { name: t('runs.outcome') });
}

afterEach(() => vi.unstubAllGlobals());

describe('the generation runs', () => {
  it('names what started a run and what it wrote', () => {
    stubServer();
    renderRuns();

    const row = screen.getByRole('row', { name: /雷劫重制/u });
    expect(within(row).getByText(t('runs.event.release_published'))).toBeInTheDocument();
    expect(within(row).getByRole('img', { name: t('runs.counts', { written: '41', skipped: '0', failed: '3' }) }))
      .toBeInTheDocument();
  });

  it('opens a run to its failed entries first', async () => {
    const requests = stubServer();
    renderRuns();

    const outcomes = await expandRun();

    expect(within(outcomes).getByRole('button', { name: t('runs.outcomes.failed', { count: '1' }) }))
      .toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('A citation does not resolve')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('runs.openEntryNamed', { name: '紫霄雷池' }) }))
      .toHaveAttribute('href', `/workshop/admin/wiki/entries/${ENTRY}`);
    expect(requests).toEqual([`GET /workshop/api/admin/wiki/runs/${RUN}`]);
  });

  it('switches an open run to the entries it wrote', async () => {
    stubServer();
    renderRuns();
    const outcomes = await expandRun();

    fireEvent.click(within(outcomes).getByRole('button', { name: t('runs.outcomes.written', { count: '1' }) }));

    expect(screen.getByText('天劫录')).toBeInTheDocument();
    expect(screen.queryByText('A citation does not resolve')).not.toBeInTheDocument();
  });

  it('shows both summaries before sending the explicit approval', async () => {
    const proposal = { summary: 'A pool that gathers lightning.', currentSummary: 'An old summary.', base: WORK, applied: false };
    let approval: unknown;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(String(input), window.location.origin);
      if (init?.method === 'POST') {
        expect(pathname).toBe(`/workshop/api/admin/wiki/entries/${ENTRY}/revisions`);
        approval = JSON.parse(String(init.body)).data;
        return Response.json({ schemaVersion: 1, data: { revisionId: RUN, publication: 'started' } });
      }
      return Response.json({ schemaVersion: 1, data: {
        ...detail,
        entries: [{ ...detail.entries[0], outcome: 'proposed', problems: null, proposal: { ...proposal, applied: approval !== undefined } }],
      } });
    }));
    renderRuns();
    await expandRun();
    expect(screen.getByText(proposal.currentSummary)).toBeInTheDocument();
    expect(screen.getByText(proposal.summary)).toBeInTheDocument();
    expect(approval).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: t('runs.confirmSummary') }));
    await waitFor(() => expect(screen.queryByRole('button', { name: t('runs.confirmSummary') })).not.toBeInTheDocument());
    expect(approval).toMatchObject({ base: WORK, action: { type: 'accept_generated_summary', runId: RUN } });
  });

  it('retries the failed entries of a finished run', async () => {
    const requests = stubServer();
    const { onReadModelChanged } = renderRuns();
    const row = screen.getByRole('row', { name: /雷劫重制/u });

    fireEvent.click(within(row).getByRole('button', { name: t('runs.retryNamed', { name: runName }) }));

    expect(await screen.findByText(t('runs.retried', { count: '3' }))).toBeInTheDocument();
    expect(requests).toContain(`POST /workshop/api/admin/wiki/runs/${RUN}/retry`);
    await waitFor(() => expect(onReadModelChanged).toHaveBeenCalled());
  });
});
