/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import type { WorkshopPackageGovernanceReadModelV1 } from '@daoyuan/workshop-governance/moderation/domain';

import { PackageGovernance } from './package-governance';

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

function renderWorks(props: Partial<ComponentProps<typeof PackageGovernance>> = {}) {
  return render(<PackageGovernance packages={packages} query={query} search={search} {...props} />);
}

async function openMenu(title: string) {
  const table = screen.getByRole('table');
  fireEvent.pointerDown(within(table).getByRole('button', { name: `More for ${title}` }), {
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

describe('PackageGovernance', () => {
  it('names each work by its title, publisher and type and links it to the work', () => {
    renderWorks();

    const [, mod, dlc] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(mod!).getByRole('link', { name: '青云宗扩展' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${modRecordId}`);
    expect(mod).toHaveTextContent('by 清风 · Mod');
    expect(within(mod!).getAllByRole('cell').slice(1, 5).map((cell) => cell.textContent))
      .toEqual(['v0.9.4', '12', 'Mar 18, 2026', 'Available']);
    expect(mod).not.toHaveTextContent(publisherId);
    expect(dlc).toHaveTextContent('Official · DLC');
    expect(dlc).toHaveTextContent('Unlisted');
    expect(screen.getByRole('columnheader', { name: 'First published' }))
      .toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByRole('status')).toHaveTextContent('2 shown');
  });

  it('shows the same works as stacked rows that open each work', () => {
    renderWorks();

    const rows = within(screen.getByRole('list', { name: 'Works' })).getAllByRole('link');
    expect(rows.map((row) => row.getAttribute('href'))).toEqual([
      `/workshop/admin/packages/${modRecordId}`,
      `/workshop/admin/packages/${dlcRecordId}`,
    ]);
    expect(rows[0]).toHaveTextContent('by 清风 · Mod · v0.9.4');
    expect(rows[1]).toHaveTextContent('Unlisted');
  });

  it('applies filters by link, keeping the search and starting from the first page', () => {
    const onSecondPage = {
      deletion: 'deleted',
      packageType: 'all',
      search: '雪',
      cursor: { firstPublishedAt: '2026-03-18T04:00:00.000Z', packageId: modPackageId },
    } as const;
    renderWorks({ query: onSecondPage });

    expect(screen.getByRole('searchbox', { name: 'Search works' })).toBeInTheDocument();
    const type = screen.getByRole('group', { name: 'Type' });
    expect(within(type).getByRole('link', { name: 'All' })).toHaveAttribute('aria-current', 'page');
    expect(within(type).getByRole('link', { name: 'DLC' }))
      .toHaveAttribute('href', '/workshop/admin/packages?q=%E9%9B%AA&packageType=dlc&deletion=deleted');
    const status = screen.getByRole('group', { name: 'Status' });
    expect(within(status).getByRole('link', { name: 'Unlisted' })).toHaveAttribute('aria-current', 'page');
    // Phones name the option "Any status"; both names render and CSS shows one.
    expect(within(status).getByRole('link', { name: /^All/u }))
      .toHaveAttribute('href', '/workshop/admin/packages?q=%E9%9B%AA');
  });

  it('keeps the work pages and its ID in the row menu', async () => {
    renderWorks();

    const menu = await openMenu('青云宗扩展');
    expect(within(menu).getByRole('menuitem', { name: 'Versions' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${modRecordId}`);
    expect(within(menu).getByRole('menuitem', { name: 'Wiki entries' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${modRecordId}/wiki`);
    expect(within(menu).getByRole('menuitem', { name: 'Open in public directory' }))
      .toHaveAttribute('href', `/workshop/packages/${encodeURIComponent(modPackageId)}`);
    expect(within(menu).getByRole('menuitem', { name: 'Copy package ID' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Unlist…' })).toBeInTheDocument();
  });

  it('offers restoring an unlisted work, which has no public page', async () => {
    renderWorks();

    const menu = await openMenu('寒山雪境');
    expect(within(menu).queryByRole('menuitem', { name: 'Open in public directory' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Restore…' }));
    await flushPendingUpdates();
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Restore 寒山雪境?');
  });

  it('unlists a work from its menu with the availability token the page read', async () => {
    renderWorks();

    fireEvent.click(within(await openMenu('青云宗扩展')).getByRole('menuitem', { name: 'Unlist…' }));
    await flushPendingUpdates();
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Unlist 青云宗扩展?');
    expect(within(screen.getByRole('dialog')).getByText('by 清风 · Mod · v0.9.4 · 12 versions')).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: "Unlisting reason" }), {
      target: { value: 'Policy violation' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm unlisting 青云宗扩展' }));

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

  it('pauses the row menus while the data is stale', () => {
    renderWorks({ actionsDisabled: true });

    expect(within(screen.getByRole('table')).getByRole('button', { name: 'More for 青云宗扩展' }))
      .toBeDisabled();
  });

  it('asks to change the search or filters when nothing matches', () => {
    renderWorks({ packages: { items: [], nextCursor: null } });

    expect(screen.getByRole('status')).toHaveTextContent('0 shown');
    expect(screen.getByText('No works match')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    // Nothing narrows an unfiltered list, so there is nothing to clear.
    expect(screen.queryByRole('link', { name: 'Clear filters' })).toBeNull();
  });

  it('clears the search and filters of an empty filtered list in one click', () => {
    renderWorks({
      packages: { items: [], nextCursor: null },
      query: { deletion: 'deleted', packageType: 'mod', search: '雷' },
    });

    expect(screen.getByRole('link', { name: 'Clear filters' }))
      .toHaveAttribute('href', '/workshop/admin/packages');
  });
});
