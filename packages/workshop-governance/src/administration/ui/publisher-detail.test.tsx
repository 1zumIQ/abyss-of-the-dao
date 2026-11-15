/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import type {
  WorkshopPublisherDetailReadModelV1,
  WorkshopPublisherPunishmentHistoryReadModelV1,
  WorkshopPublisherRoleHistoryReadModelV1,
  WorkshopPublisherWorksReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';

import type { WorkshopAdministrationNavigationViewV1 } from '@daoyuan/workshop-governance/administration/domain';

import { ManagementNavigationAccessProvider } from './administration-navigation';
import { PublisherDetail } from './publisher-detail';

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
const operatorPublisherId = `pub_v1_${'b'.repeat(32)}`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39501';
const packageId = `mod:${publisherId}.azure_cloud_sect`;

const publisher: WorkshopPublisherDetailReadModelV1 = {
  publisherId,
  securityRevision: 4,
  username: 'qingfeng',
  displayName: '清风',
  status: 'active',
  roles: ['moderator'],
  createdAt: '2026-02-03T00:00:00.000Z',
  updatedAt: '2026-07-20T01:00:00.000Z',
  lastSeenAt: '2026-07-20T01:00:00.000Z',
  viewerIsTarget: false,
  packageCount: 1,
  publishedPackageCount: 1,
  releaseCount: 12,
};

const punishments: WorkshopPublisherPunishmentHistoryReadModelV1 = {
  publisherId,
  securityRevision: 4,
  items: [],
  nextCursor: null,
};

const operator = { publisherId: operatorPublisherId, displayName: '白泽', username: 'baize' };

const roleHistory: WorkshopPublisherRoleHistoryReadModelV1 = {
  publisherId,
  securityRevision: 4,
  currentRoles: ['moderator'],
  items: [{
    eventId: '0198a111-2222-7333-8444-555555555553',
    actor: operator,
    action: 'granted',
    role: 'moderator',
    reason: 'Back from leave',
    beforeRoles: [],
    afterRoles: ['moderator'],
    occurredAt: '2026-06-02T07:10:00.000Z',
  }, {
    eventId: '0198a111-2222-7333-8444-555555555551',
    actor: null,
    action: 'granted',
    role: 'admin',
    reason: 'Privileged CLI role grant',
    beforeRoles: [],
    afterRoles: ['admin'],
    occurredAt: '2026-02-10T01:00:00.000Z',
  }, {
    eventId: '0198a111-2222-7333-8444-555555555552',
    actor: null,
    action: 'bootstrap',
    role: 'admin',
    reason: null,
    beforeRoles: null,
    afterRoles: null,
    occurredAt: '2026-02-03T01:00:00.000Z',
  }],
  nextCursor: null,
};

const works: WorkshopPublisherWorksReadModelV1 = {
  publisherId,
  items: [{
    packageRecordId,
    packageId,
    packageType: 'mod',
    title: '青云宗扩展',
    latestVersion: '0.9.4',
    releaseCount: 12,
    lastPublishedAt: '2026-09-02T02:41:00.000Z',
    availability: 'available',
    availabilityRevision: 8,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
  }],
  nextCursor: null,
};

function renderDetail(overrides: Partial<ComponentProps<typeof PublisherDetail>> = {}) {
  return render(
    <PublisherDetail
      pagers={{ punishments: null, roles: null, works: null }}
      publisher={publisher}
      punishments={punishments}
      roleHistory={roleHistory}
      works={works}
      {...overrides}
    />,
  );
}

async function openMenu(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  await flushPendingUpdates();
  return screen.getByRole('menu');
}

beforeEach(() => {
  fetchMutation.mockClear();
  vi.stubGlobal('fetch', fetchMutation);
});

afterEach(() => vi.unstubAllGlobals());

describe('PublisherDetail', () => {
  it('heads the page with the account, crumbs back to Publishers and a copyable ID', () => {
    renderDetail();

    expect(screen.getByRole('heading', { level: 1, name: '清风' })).toBeVisible();
    expect(screen.getByText('@qingfeng')).toBeVisible();
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
      .getByRole('link', { name: 'Publishers' })).toHaveAttribute('href', '/workshop/admin/publishers');
    expect(screen.getByTitle(publisherId)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy publisher ID' })).toBeVisible();
    expect(screen.queryByRole('link', { name: /return to publishers/iu })).toBeNull();
  });

  it('lists one row per work linking to its versions', () => {
    renderDetail();

    const [, row] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(row!).getByRole('link', { name: '青云宗扩展' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${packageRecordId}`);
    expect(within(row!).getAllByRole('cell').slice(1, 5).map((cell) => cell.textContent))
      .toEqual(['v0.9.4', '12', 'Sep 2, 2026, 10:41 AM', 'Available']);
    expect(row).not.toHaveTextContent(packageId);
  });

  it('unlists a work from its row menu with the token the page read', async () => {
    renderDetail();

    const menu = await openMenu(screen.getByRole('button', { name: 'More for 青云宗扩展' }));
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Unlist…' }));
    await flushPendingUpdates();
    const dialog = screen.getByRole('dialog', { name: 'Unlist 青云宗扩展?' });
    expect(within(dialog).getByText('by 清风 · Mod · v0.9.4 · 12 versions')).toBeVisible();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Unlisting reason' }), {
      target: { value: 'Policy violation' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm unlisting 青云宗扩展' }));

    await waitFor(() => expect(fetchMutation).toHaveBeenCalledTimes(1));
    const [url, request] = fetchMutation.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe(`/workshop/api/admin/packages/${packageRecordId}`);
    expect(JSON.parse(String(request?.body))).toMatchObject({
      data: {
        expectedAvailability: 'available',
        expectedAvailabilityRevision: 8,
        expectedAvailabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
      },
    });
  });

  it('names role operators by name and @username, and what acted when no account did', () => {
    renderDetail();

    const history = screen.getByRole('region', { name: 'Role history' });
    const [granted, cli, bootstrap] = within(history).getAllByRole('listitem');
    expect(granted).toHaveTextContent('Granted Reviewer');
    expect(within(granted!).getByRole('link', { name: '白泽' }))
      .toHaveAttribute('href', `/workshop/admin/publishers/${operatorPublisherId}`);
    expect(granted).toHaveTextContent('@baize');
    expect(granted).not.toHaveTextContent(operatorPublisherId);
    expect(cli).toHaveTextContent('by CLI operations');
    expect(bootstrap).toHaveTextContent('Initial grant of Administrator');
    expect(bootstrap).toHaveTextContent('by System bootstrap');
  });

  it('names ban operators and shows a clear ban history in one line', () => {
    const view = renderDetail();
    expect(within(screen.getByRole('region', { name: 'Ban history' }))
      .getByText('No penalty records.')).toBeVisible();

    view.rerender(
      <PublisherDetail
        pagers={{ punishments: null, roles: null, works: null }}
        publisher={{ ...publisher, status: 'banned' }}
        punishments={{
          ...punishments,
          items: [{
            eventId: '0198a111-2222-7333-8444-555555555554',
            actor: operator,
            previousStatus: 'active',
            nextStatus: 'banned',
            reason: 'Repeated spam',
            occurredAt: '2026-07-01T00:00:00.000Z',
          }],
        }}
        roleHistory={roleHistory}
        works={works}
      />,
    );
    const [ban] = within(screen.getByRole('region', { name: 'Ban history' })).getAllByRole('listitem');
    expect(ban).toHaveTextContent('Banned');
    expect(ban).toHaveTextContent('Repeated spam');
    expect(within(ban!).getByRole('link', { name: '白泽' })).toBeVisible();
  });

  it('offers Manage account only to a viewer the navigation read lets change accounts', () => {
    const navigation = (destinations: WorkshopAdministrationNavigationViewV1['destinations']) => ({
      access: 'reviewer' as const,
      destinations,
      counts: { pendingReviews: null, stalledCleanup: null, failedWikiRuns: null },
    });
    const detail = (
      <PublisherDetail
        pagers={{ punishments: null, roles: null, works: null }}
        publisher={publisher}
        punishments={punishments}
        roleHistory={roleHistory}
        works={works}
      />
    );
    const view = render(
      <ManagementNavigationAccessProvider value={navigation(['review', 'packages', 'wiki'])}>
        {detail}
      </ManagementNavigationAccessProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Manage account' })).not.toBeInTheDocument();

    view.rerender(
      <ManagementNavigationAccessProvider value={navigation(['review', 'packages', 'wiki', 'publishers'])}>
        {detail}
      </ManagementNavigationAccessProvider>,
    );
    expect(screen.getByRole('button', { name: 'Manage account' })).toBeVisible();
  });

  it('opens each account action from Manage account in its own reason dialog', async () => {
    renderDetail();

    const menu = await openMenu(screen.getByRole('button', { name: 'Manage account' }));
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Revoke reviewer role…',
      'Grant administrator role…',
      'Ban publisher…',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Grant administrator role…' }));
    await flushPendingUpdates();
    const dialog = screen.getByRole('dialog', { name: 'Grant 清风 the administrator role?' });
    expect(within(dialog).getByText('@qingfeng · Active · Reviewer')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Confirm administrator grant 清风' }))
      .toBeDisabled();
    expect(fetchMutation).not.toHaveBeenCalled();
  });
});
