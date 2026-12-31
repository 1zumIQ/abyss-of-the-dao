/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { useSWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import {
  WIKI_REVISION_CONFLICT_CODE,
  wikiAuthoringUuidSchema,
  type WikiRunDetailView,
  type WikiRunsView,
} from '@daoyuan/workshop-administration/domain';

import { messages as sharedMessages } from '../shared-messages';
import { messages } from './messages';
import { WikiRuns } from './WikiRuns';
import { WikiRunsData } from './WikiRunsData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));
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
    kept: { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 }, runId: RUN, lanes: [],
  }],
};

/** The run's outcomes read and its retry command; records each request's method and path. */
function stubServer(retry?: (key: string | null) => Response, data = detail) {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), window.location.origin);
    requests.push(`${init?.method ?? 'GET'} ${pathname}`);
    if (retry && init?.method === 'POST') {
      expect(pathname).toBe(`/workshop/api/admin/wiki/runs/${RUN}/retry`);
      return retry(new Headers(init.headers).get('Idempotency-Key'));
    }
    expect(pathname).toBe(`/workshop/api/admin/wiki/runs/${RUN}`);
    return Response.json({ schemaVersion: 1, data });
  });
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
  it('withdraws the open generation plan when the work options are no longer authorized', async () => {
    const work = { ...view.items[0]!.work, publisherDisplayName: null, entries: 3, missing: 3, outdated: 0 };
    const commands: unknown[] = [];
    let allowed = true;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname, search } = new URL(String(input), window.location.origin);
      if (pathname === '/workshop/api/admin/wiki/runs') return Response.json({ schemaVersion: 1, data: view });
      if (pathname === '/workshop/api/admin/wiki/generation') {
        commands.push(JSON.parse(String(init?.body)));
        return Response.json({ schemaVersion: 1, data: retryPlan });
      }
      expect(pathname + search).toBe('/workshop/api/admin/wiki/queue?view=works');
      return allowed ? Response.json({ schemaVersion: 1, data: { works: [work] } })
        : Response.json({ schemaVersion: 1, data: { code: 'FORBIDDEN', message: 'denied' } }, { status: 403 });
    });
    let refresh!: () => Promise<unknown>;
    function Runs() {
      const { mutate } = useSWRConfig();
      refresh = () => mutate(() => true);
      return <WikiRunsData query={{ search: '', status: 'all', startedBy: 'anyone', cursor: null }} />;
    }
    render(<WorkshopDataProvider scopeKey="admin-session"><Runs /></WorkshopDataProvider>);
    fireEvent.click(await screen.findByRole('button', { name: t('wiki.generate') }));
    const confirm = await screen.findByRole('button', { name: t('generate.confirm', { count: '3' }) });
    expect(confirm).toBeEnabled();

    allowed = false;
    await act(async () => { await refresh(); });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(confirm).not.toBeInTheDocument();
    expect(commands).toEqual([{ schemaVersion: 1, data: { packageId: work.packageId, apply: false } }]);
  });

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

  it('shows the configured model and distinguishes rejected tool settings from an image timeout', async () => {
    const model = 'ai-gateway-anthropic:anthropic-native/claude-opus-5-6@medium';
    stubServer(undefined, {
      run: { ...detail.run, model },
      entries: [
        { ...detail.entries[0]!, outcome: 'failed', reason: 'tool_choice_unsupported', problems: null },
        { ...detail.entries[1]!, outcome: 'failed', reason: 'image_refresh_timeout' },
      ],
    });
    renderRuns();
    await expandRun();
    expect(screen.getByText(t('runs.model', { model }))).toBeInTheDocument();
    expect(screen.getByText(t('wiki.reason.tool_choice_unsupported'))).toBeInTheDocument();
    expect(screen.getByText(t('wiki.reason.image_refresh_timeout'))).toBeInTheDocument();
  });

  it('switches an open run to the entries it wrote', async () => {
    stubServer();
    renderRuns();
    const outcomes = await expandRun();

    fireEvent.click(within(outcomes).getByRole('button', { name: t('runs.outcomes.written', { count: '1' }) }));

    expect(screen.getByText('天劫录')).toBeInTheDocument();
    expect(screen.queryByText('A citation does not resolve')).not.toBeInTheDocument();
  });

  it('requires a new confirmation after the reviewed summary changes', async () => {
    const summary = 'A pool that gathers lightning.';
    const current = { summary: 'An old summary.', revisionId: WORK };
    const edited = { summary: 'A newer human edit.', revisionId: ENTRY };
    const approvals: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(String(input), window.location.origin);
      if (init?.method === 'POST') {
        expect(pathname).toBe(`/workshop/api/admin/wiki/entries/${ENTRY}/revisions`);
        approvals.push(JSON.parse(String(init.body)).data);
        if (approvals.length === 1) {
          return Response.json({
            schemaVersion: 1, data: { code: WIKI_REVISION_CONFLICT_CODE, message: 'Head changed' },
          }, { status: 409 });
        }
        return Response.json({ schemaVersion: 1, data: { revisionId: RUN, publication: 'started' } });
      }
      expect(pathname).toBe(`/workshop/api/admin/wiki/runs/${RUN}`);
      const head = approvals.length === 0 ? current : edited;
      return Response.json({ schemaVersion: 1, data: {
        ...detail,
        entries: [{ ...detail.entries[0], outcome: 'proposed', problems: null, proposal: {
          summary, currentSummary: head.summary, base: head.revisionId, applied: approvals.length === 2,
        } }],
      } });
    }));
    renderRuns();
    await expandRun();
    const button = { name: t('runs.confirmSummary') };
    expect(screen.getByText(current.summary)).toBeInTheDocument();
    expect(screen.getByText(summary)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', button));
    expect(await screen.findByText(edited.summary)).toBeInTheDocument();
    const conflict = translate(sharedMessages, 'en', 'conflictmessages.wikiEntryChangedReviewLatestSummary');
    expect(screen.getByText(conflict)).toBeInTheDocument();
    expect(approvals).toMatchObject([{ base: WORK, action: { type: 'accept_generated_summary', runId: RUN } }]);

    await waitFor(() => expect(screen.getByRole('button', button)).toBeEnabled());
    fireEvent.click(screen.getByRole('button', button));
    await waitFor(() => expect(screen.queryByRole('button', button)).not.toBeInTheDocument());
    expect(screen.getByText(summary)).toBeInTheDocument();
    expect(approvals[1]).toMatchObject({ base: ENTRY, action: { type: 'accept_generated_summary', runId: RUN } });
  });

  it('brings a running row up to date once its opened outcomes have failed', async () => {
    const failedRun = { ...view.items[0]!, written: 0, failed: 44, status: 'failed' as const };
    const runningRun = { ...failedRun, failed: 0, status: 'running' as const, finishedAt: null };
    // The list was read while the run was running; its outcomes, read when opened, have settled.
    const lists = [{ ...view, items: [runningRun] }, { ...view, items: [failedRun] }];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const { pathname } = new URL(String(input), window.location.origin);
      if (pathname === '/workshop/api/admin/wiki/runs') {
        return Response.json({ schemaVersion: 1, data: lists.length > 1 ? lists.shift() : lists[0] });
      }
      expect(pathname).toBe(`/workshop/api/admin/wiki/runs/${RUN}`);
      return Response.json({ schemaVersion: 1, data: { ...detail, run: failedRun } });
    });
    render(
      <WorkshopDataProvider scopeKey="admin-session">
        <WikiRunsData query={{ search: '', status: 'all', startedBy: 'anyone', cursor: null }} />
      </WorkshopDataProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: t('runs.expandRun', { name: runName }) }));

    const row = screen.getByRole('row', { name: /雷劫重制/u });
    expect(await within(row).findByRole('button', { name: t('runs.retryNamed', { name: runName }) })).toBeEnabled();
    expect(within(row).getByText(t('runs.status.failed'))).toBeInTheDocument();
    expect(within(row).getByRole('img', { name: t('runs.counts', { written: '0', skipped: '0', failed: '44' }) }))
      .toBeInTheDocument();
  });

  it('recovers a retry when the server could not confirm its commit', async () => {
    const keys: (string | null)[] = [];
    stubServer((key) => {
      keys.push(key);
      return keys.length === 1
        ? Response.json({ schemaVersion: 1, data: {
          code: 'SERVICE_UNAVAILABLE', message: 'Dispatch unavailable', outcomeUnknown: true,
        } }, { status: 503 })
        : Response.json({ schemaVersion: 1, data: retryPlan });
    });
    const { onReadModelChanged } = renderRuns();
    const row = screen.getByRole('row', { name: /雷劫重制/u });

    const retry = within(row).getByRole('button', { name: t('runs.retryNamed', { name: runName }) });
    fireEvent.click(retry);
    await screen.findByText(translate(workshopShellMessages, 'en', 'mutationfailure.outcomeUnconfirmed'));
    fireEvent.click(retry);

    expect(await screen.findByText(t('runs.retried', { count: '3' }))).toBeInTheDocument();
    const key = wikiAuthoringUuidSchema.parse(keys[0]);
    expect(keys).toEqual([key, key]);
    await waitFor(() => expect(onReadModelChanged).toHaveBeenCalled());
  });
});
