/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useWorkshopDataReload, WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import {
  workshopPackageGovernanceResponseCodec,
  type ListWorkshopPackageGovernanceQueryV1,
  type WorkshopPackageGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';

import { messages as administrationMessages } from '../messages';
import { administrationDataKeys } from './keys';
import { messages } from './messages';
import { PackagesData } from './PackagesData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tAdministration = (key: keyof typeof administrationMessages.en, parameters?: MessageParameters) =>
  translate(administrationMessages, 'en', key, parameters);
const tShell = (key: keyof typeof workshopShellMessages.en) => translate(workshopShellMessages, 'en', key);
const NEXT_PAGE = tShell('pagerlabels.nextPage');
const PREVIOUS_PAGE = tShell('pagerlabels.previousPage');
const RETRY = tShell('stalenote.retry');

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const title = '青云宗扩展';
const nextCursor = {
  firstPublishedAt: '2026-07-19T00:00:00.000Z',
  packageId: 'dlc:daoyuan.snow',
};
const firstPage: WorkshopPackageGovernanceReadModelV1 = {
  items: [{
    packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39501',
    packageId: `mod:pub_v1_${'a'.repeat(32)}.azure_cloud_sect`,
    packageType: 'mod',
    title,
    publisherDisplayName: '清风',
    firstPublishedAt: '2026-03-18T04:00:00.000Z',
    latestVersion: '0.9.4',
    releaseCount: 12,
    availability: 'available',
    availabilityRevision: 8,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
  }],
  nextCursor: null,
};
const query = { search: '', packageType: 'all', deletion: 'all', cursor: null, limit: 50 } as const;

const listed = (page: WorkshopPackageGovernanceReadModelV1 = firstPage) => () => (
  Response.json(workshopPackageGovernanceResponseCodec.encode(page))
);
const unavailable = () => Response.json(
  { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'refresh unavailable' } },
  { status: 503 },
);
/** A list read that never answers, as a slow page. */
const pending = () => new Promise<Response>(() => undefined);

/** Answers the list reads from `responses` in turn, repeating the last; records each read's URL. */
function stubServer(responses: readonly (() => Response | Promise<Response>)[]) {
  const reads: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.origin);
    expect(url.pathname).toBe('/workshop/api/admin/packages');
    const respond = responses[Math.min(reads.length, responses.length - 1)]!;
    reads.push(url);
    return respond();
  }));
  return reads;
}

/** A refresh of the list, as a committed command or focus asks for one. */
function Refresh({ list }: Readonly<{ list: ListWorkshopPackageGovernanceQueryV1 }>) {
  const reload = useWorkshopDataReload();
  return (
    <button onClick={() => { void reload([administrationDataKeys.packages(list)]).catch(() => undefined); }} type="button">
      Refresh list
    </button>
  );
}

function renderPackages(list: ListWorkshopPackageGovernanceQueryV1 = query) {
  return render(
    <WorkshopDataProvider scopeKey="admin-session">
      <Refresh list={list} />
      <PackagesData query={list} />
    </WorkshopDataProvider>,
  );
}

const rowMenu = () => screen.getByRole('button', { name: tAdministration('packagegovernance.moreFor', { title }) });
const searchBox = () => screen.getByRole('searchbox', { name: t('administrationpackagesdata.searchWorks') });

/** The note a failed refresh puts over the list. */
const staleNote = () => screen.queryAllByRole('status')
  .find((status) => status.textContent?.includes(t('administrationstaledata.unlistingIsPaused')));

async function refreshFailed() {
  fireEvent.click(screen.getByRole('button', { name: 'Refresh list' }));
  await waitFor(() => expect(staleNote()).toBeDefined());
}

beforeEach(() => {
  router.replace.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PackagesData while a refresh fails', () => {
  it('keeps the list readable, says unlisting is paused and pauses the row actions', async () => {
    stubServer([listed(), unavailable]);
    renderPackages();
    await screen.findByRole('table');

    await refreshFailed();

    // The note says what is paused, never the server's own message.
    expect(staleNote()).not.toHaveTextContent('refresh unavailable');
    expect(within(screen.getByRole('table')).getByText(title)).toBeInTheDocument();
    expect(rowMenu()).toBeDisabled();
  });

  it('keeps the search being typed', async () => {
    stubServer([listed(), unavailable]);
    renderPackages();
    await screen.findByRole('table');
    fireEvent.change(searchBox(), { target: { value: '保留筛选' } });

    await refreshFailed();

    expect(searchBox()).toHaveValue('保留筛选');
  });

  it('resumes the row actions once a retry reloads the list', async () => {
    stubServer([listed(), unavailable, listed()]);
    renderPackages();
    await screen.findByRole('table');
    fireEvent.change(searchBox(), { target: { value: '保留筛选' } });
    await refreshFailed();

    fireEvent.click(screen.getByRole('button', { name: RETRY }));

    await waitFor(() => expect(rowMenu()).toBeEnabled());
    expect(staleNote()).toBeUndefined();
    expect(searchBox()).toHaveValue('保留筛选');
  });
});

describe('PackagesData list frame', () => {
  it('names the order and page size beside the pager', async () => {
    stubServer([listed()]);
    renderPackages();

    expect(await screen.findByText(t('administrationpackagesdata.newestFirstPerPage', { count: 50 })))
      .toBeInTheDocument();
  });

  it('reads and shows the search the URL holds', async () => {
    const reads = stubServer([listed()]);
    renderPackages({ ...query, search: '雪' });

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(reads[0]?.searchParams.get('q')).toBe('雪');
    expect(searchBox()).toHaveValue('雪');
  });
});

describe('PackagesData cursor paging', () => {
  it('reads the next page from its cursor and records it in the address', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const reads = stubServer([listed({ ...firstPage, nextCursor }), listed()]);
    renderPackages();
    await screen.findByRole('table');

    fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE }));

    await waitFor(() => expect(reads).toHaveLength(2));
    expect(Object.fromEntries(reads[1]!.searchParams)).toMatchObject({
      cursorFirstPublishedAt: nextCursor.firstPublishedAt,
      cursorPackageId: nextCursor.packageId,
    });
    expect(replaceState).toHaveBeenLastCalledWith(
      window.history.state,
      '',
      expect.stringContaining('/workshop/admin/packages?cursorFirstPublishedAt='),
    );
  });

  it('goes back to the first page without a cursor', async () => {
    stubServer([listed({ ...firstPage, nextCursor }), listed()]);
    renderPackages();
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE }));
    await waitFor(() => expect(screen.getByRole('button', { name: PREVIOUS_PAGE })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: PREVIOUS_PAGE }));

    await waitFor(() => expect(window.location.search).not.toContain('cursorFirstPublishedAt'));
  });

  it('keeps the pager mounted and pending while the next page is read', async () => {
    stubServer([listed({ ...firstPage, nextCursor }), pending]);
    renderPackages();
    await screen.findByRole('table');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE }));
    });

    expect(screen.getByRole('button', { name: PREVIOUS_PAGE })).toBeDisabled();
    expect(screen.getByRole('button', { name: NEXT_PAGE })).toBeDisabled();
  });
});
