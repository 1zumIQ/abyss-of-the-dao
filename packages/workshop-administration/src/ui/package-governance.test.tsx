/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import type { WorkshopPackageGovernanceReadModelV1 } from '@daoyuan/workshop-governance/moderation/domain';

import { messages } from './work-messages';
import { messages as sharedMessages } from './shared-messages';
import { PackageGovernance } from './package-governance';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);

const fetchMutation = vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined));
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));

vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const modRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39501';
const dlcRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39502';
const modPackageId = `mod:${publisherId}.azure_cloud_sect`;
const dlcPackageId = 'dlc:daoyuan.snow';

const packages: WorkshopPackageGovernanceReadModelV1 = {
  items: [{
    packageRecordId: modRecordId,
    packageId: modPackageId,
    packageType: 'mod',
    title: '青云宗扩展',
    publisherDisplayName: '清风',
    firstPublishedAt: '2026-03-18T04:00:00.000Z',
    latestVersion: '0.9.4',
    releaseCount: 12,
    availability: 'available',
    availabilityRevision: 8,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
  }, {
    packageRecordId: dlcRecordId,
    packageId: dlcPackageId,
    packageType: 'dlc',
    title: '寒山雪境',
    publisherDisplayName: null,
    firstPublishedAt: '2025-12-02T04:00:00.000Z',
    latestVersion: '2.1.0',
    releaseCount: 6,
    availability: 'withdrawn',
    availabilityRevision: 3,
    availabilityUpdatedAt: '2026-07-21T00:00:00.000Z',
  }],
  nextCursor: null,
};

const query = { deletion: 'all', packageType: 'all', search: '' } as const;
const search = { label: 'Search works', value: '', onValueChange: vi.fn() };
const modContext = t('packagegovernance.byPublisher', { publisher: '清风' });

function renderWorks(props: Partial<ComponentProps<typeof PackageGovernance>> = {}) {
  return render(<PackageGovernance packages={packages} query={query} search={search} {...props} />);
}

/** The table's body rows, in list order. */
function tableRows() {
  const [, ...rows] = within(screen.getByRole('table')).getAllByRole('row');
  return rows;
}

async function openMenu(title: string) {
  const table = screen.getByRole('table');
  fireEvent.pointerDown(within(table).getByRole('button', { name: t('packagegovernance.moreFor', { title }) }), {
    button: 0,
    ctrlKey: false,
  });
  await flushPendingUpdates();
  return screen.getByRole('menu');
}

beforeEach(() => {
  fetchMutation.mockClear();
  router.replace.mockClear();
  vi.stubGlobal('fetch', fetchMutation);
});

afterEach(() => vi.unstubAllGlobals());

describe('PackageGovernance table', () => {
  it('names a work by its title and publisher and links it to the work', () => {
    renderWorks();

    const [mod] = tableRows();
    const [work] = within(mod!).getAllByRole('cell');
    expect(within(work!).getByRole('link', { name: '青云宗扩展' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${modRecordId}`);
    expect(within(work!).getByText(modContext)).toBeInTheDocument();
    expect(mod).not.toHaveTextContent(publisherId);
  });

  it('shows the latest version, version count, first publication and status per work', () => {
    renderWorks();

    const [mod] = tableRows();
    expect(within(mod!).getAllByRole('cell').slice(1, 5).map((cell) => cell.textContent))
      .toEqual(['v0.9.4', '12', 'Mar 18, 2026', tShared('available')]);
  });

  it('names an official DLC without a publisher and shows it unlisted', () => {
    renderWorks();

    const [, dlc] = tableRows();
    const cells = within(dlc!).getAllByRole('cell');
    expect(within(cells[0]!).getByText(t('packagegovernance.officialDlc'))).toBeInTheDocument();
    expect(within(cells[4]!).getByText(tShared('unlisted'))).toBeInTheDocument();
  });

  it('sorts by first publication, newest first, and counts the works shown', () => {
    renderWorks();

    expect(screen.getByRole('columnheader', { name: t('packagegovernance.firstPublished') }))
      .toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByRole('status')).toHaveTextContent(tShared('administrationlist.shown', { count: 2 }));
  });

  it('pauses the row menus while the data is stale', () => {
    renderWorks({ actionsDisabled: true });

    expect(within(screen.getByRole('table')).getByRole('button', {
      name: t('packagegovernance.moreFor', { title: '青云宗扩展' }),
    })).toBeDisabled();
  });
});

describe('PackageGovernance stacked rows', () => {
  it('shows the same works as stacked rows that open each work', () => {
    renderWorks();

    const rows = within(screen.getByRole('list', { name: tShared('packagegovernance.works') })).getAllByRole('link');
    expect(rows.map((row) => row.getAttribute('href'))).toEqual([
      `/workshop/admin/packages/${modRecordId}`,
      `/workshop/admin/packages/${dlcRecordId}`,
    ]);
    expect(within(rows[0]!).getByText(tShared('packagegovernance.contextWithVersion', {
      context: modContext,
      version: '0.9.4',
    }))).toBeInTheDocument();
    expect(within(rows[1]!).getByText(tShared('unlisted'))).toBeInTheDocument();
  });
});

describe('PackageGovernance filters', () => {
  const onSecondPage = {
    deletion: 'deleted',
    packageType: 'all',
    search: '雪',
    cursor: { firstPublishedAt: '2026-03-18T04:00:00.000Z', packageId: modPackageId },
  } as const;

  it('links each type with the search and status kept, from the first page', () => {
    renderWorks({ query: onSecondPage });

    expect(screen.getByRole('searchbox', { name: 'Search works' })).toBeInTheDocument();
    const type = screen.getByRole('group', { name: t('packagegovernance.type') });
    expect(within(type).getByRole('link', { name: t('packagegovernance.all') }))
      .toHaveAttribute('aria-current', 'page');
    expect(within(type).getByRole('link', { name: tShared('packagegovernance.dlc') }))
      .toHaveAttribute('href', '/workshop/admin/packages?q=%E9%9B%AA&packageType=dlc&deletion=deleted');
  });

  it('links each status with the search kept, from the first page', () => {
    renderWorks({ query: onSecondPage });

    const status = screen.getByRole('group', { name: tShared('packagegovernance.status') });
    expect(within(status).getByRole('link', { name: tShared('unlisted') })).toHaveAttribute('aria-current', 'page');
    // Phones name the option "Any status"; both names render and CSS shows one.
    expect(within(status).getByRole('link', { name: new RegExp(`^${t('packagegovernance.all')}`, 'u') }))
      .toHaveAttribute('href', '/workshop/admin/packages?q=%E9%9B%AA');
  });
});

describe('PackageGovernance row menu', () => {
  it('keeps the work pages and its ID in the row menu', async () => {
    renderWorks();

    const menu = await openMenu('青云宗扩展');
    expect(within(menu).getByRole('menuitem', { name: tShared('packagegovernance.versions') }))
      .toHaveAttribute('href', `/workshop/admin/packages/${modRecordId}`);
    expect(within(menu).getByRole('menuitem', { name: t('packagegovernance.wikiEntries') }))
      .toHaveAttribute('href', `/workshop/admin/packages/${modRecordId}/wiki`);
    expect(within(menu).getByRole('menuitem', { name: t('packagegovernance.openInPublicDirectory') }))
      .toHaveAttribute('href', `/workshop/packages/${encodeURIComponent(modPackageId)}`);
    expect(within(menu).getByRole('menuitem', { name: t('packagegovernance.copyPackageId') })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: t('packagegovernance.unlist') })).toBeInTheDocument();
  });

  it('offers restoring an unlisted work, which has no public page', async () => {
    renderWorks();

    const menu = await openMenu('寒山雪境');
    expect(within(menu).queryByRole('menuitem', { name: t('packagegovernance.openInPublicDirectory') })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: t('packagegovernance.restore') }));
    await flushPendingUpdates();
    expect(screen.getByRole('dialog'))
      .toHaveAccessibleName(t('packagemoderationaction.restorePackage', { value1: '寒山雪境' }));
  });

  it('names the work being unlisted with its publisher, type, version and version count', async () => {
    renderWorks();

    fireEvent.click(within(await openMenu('青云宗扩展')).getByRole('menuitem', { name: t('packagegovernance.unlist') }));
    await flushPendingUpdates();

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName(t('packagemoderationaction.unlistPackage', { value1: '青云宗扩展' }));
    expect(within(dialog).getByText(t('moderationtarget.workContext', {
      owner: t('moderationtarget.byPublisher', { name: '清风' }),
      type: tShared('packagegovernance.mod'),
      version: '0.9.4',
      versions: t('moderationtarget.versionCount', { count: 12 }),
    }))).toBeVisible();
  });

  it('unlists a work from its menu with the availability token the page read', async () => {
    renderWorks();

    fireEvent.click(within(await openMenu('青云宗扩展')).getByRole('menuitem', { name: t('packagegovernance.unlist') }));
    await flushPendingUpdates();
    fireEvent.change(screen.getByRole('textbox', { name: t('packagemoderationaction.unlistingReason') }), {
      target: { value: 'Policy violation' },
    });
    fireEvent.click(screen.getByRole('button', { name: `${t('packagemoderationaction.confirmUnlisting')} 青云宗扩展` }));

    await waitFor(() => expect(fetchMutation).toHaveBeenCalledTimes(1));
    const [url, request] = fetchMutation.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe(`/workshop/api/admin/packages/${modRecordId}`);
    expect(request?.method).toBe('DELETE');
    expect(JSON.parse(String(request?.body))).toEqual({
      schemaVersion: 1,
      data: {
        mutationId: expect.any(String),
        packageRecordId: modRecordId,
        reason: 'Policy violation',
        expectedAvailability: 'available',
        expectedAvailabilityRevision: 8,
        expectedAvailabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
      },
    });
  });
});

describe('PackageGovernance empty results', () => {
  it('asks to change the search or filters when nothing matches', () => {
    renderWorks({ packages: { items: [], nextCursor: null } });

    expect(screen.getByRole('status')).toHaveTextContent(tShared('administrationlist.shown', { count: 0 }));
    expect(screen.getByText(t('packagegovernance.noMatchingWorks'))).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    // Nothing narrows an unfiltered list, so there is nothing to clear.
    expect(screen.queryByRole('link', { name: tShared('administrationlist.clearFilters') })).toBeNull();
  });

  it('clears the search and filters of an empty filtered list in one click', () => {
    renderWorks({
      packages: { items: [], nextCursor: null },
      query: { deletion: 'deleted', packageType: 'mod', search: '雷' },
    });

    expect(screen.getByRole('link', { name: tShared('administrationlist.clearFilters') }))
      .toHaveAttribute('href', '/workshop/admin/packages');
  });
});
