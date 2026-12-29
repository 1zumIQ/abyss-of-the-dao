/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopPublisherDetailReadModelV1,
  WorkshopPublisherPunishmentHistoryReadModelV1,
  WorkshopPublisherRoleHistoryReadModelV1,
  WorkshopPublisherWorksReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';

import type { WorkshopAdministrationNavigationViewV1 } from '@daoyuan/workshop-administration/domain';

import { ManagementNavigationAccessProvider } from './administration-navigation';
import { messages } from './publisher-messages';
import { messages as workMessages } from './work-messages';
import { messages as sharedMessages } from './shared-messages';
import { PublisherDetail } from './publisher-detail';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { useAdministrationPublisherDetail } from './data/hooks';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tWork = (key: keyof typeof workMessages.en, parameters?: MessageParameters) =>
  translate(workMessages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);
const MANAGE_ACCOUNT = t('publisheraccountmenu.manageAccount');
const accountAction = (key: keyof typeof messages.en) => t('publisheraccountmenu.item', { action: t(key) });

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
  return screen.findByRole('menu');
}

beforeEach(() => {
  fetchMutation.mockClear();
  vi.stubGlobal('fetch', fetchMutation);
});

afterEach(() => vi.unstubAllGlobals());

const navigation = (
  destinations: Readonly<WorkshopAdministrationNavigationViewV1['destinations']>,
): WorkshopAdministrationNavigationViewV1 => ({
  access: 'reviewer',
  destinations: [...destinations],
  counts: { pendingReviews: null, stalledCleanup: null, failedWikiRuns: null },
});

const banEvent = {
  eventId: '0198a111-2222-7333-8444-555555555554',
  actor: operator,
  previousStatus: 'active',
  nextStatus: 'banned',
  reason: 'Repeated spam',
  occurredAt: '2026-07-01T00:00:00.000Z',
} as const;

const roleHistoryRegion = () => screen.getByRole('region', { name: t('publisherdetail.roleHistory') });
const banHistoryRegion = () => screen.getByRole('region', { name: t('publisherdetail.banHistory') });

it('reads only role history when its pager advances', async () => {
  const reads: URL[] = [];
  const rolesPath = `/workshop/api/admin/roles/${publisherId}`;
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input, window.location.origin);
    reads.push(url);
    const data = url.pathname === rolesPath
      ? url.searchParams.has('cursorEventId') ? { ...roleHistory, items: [] } : roleHistory
      : url.pathname.endsWith('/works') ? works : url.pathname.endsWith('/punishments') ? punishments : publisher;
    return Response.json({ schemaVersion: 1, data });
  });
  const { eventId, occurredAt } = roleHistory.items[0]!;
  const first = { limit: 5, cursor: null };
  const view = renderHook(
    (next: boolean) => useAdministrationPublisherDetail(publisherId, {
      roles: { ...first, cursor: next ? { eventId, occurredAt } : null }, punishments: first, works: first,
    }),
    { initialProps: false, wrapper: ({ children }) => <WorkshopDataProvider scopeKey="admin">{children}</WorkshopDataProvider> },
  );
  await waitFor(() => expect(view.result.current.data?.roleHistory.items.length).toBeGreaterThan(0));
  reads.length = 0;
  view.rerender(true);
  await waitFor(() => expect(view.result.current.data?.roleHistory.items).toHaveLength(0));
  expect(reads.map((url) => url.pathname)).toEqual([rolesPath]);
});

describe('PublisherDetail head', () => {
  it('heads the page with the account name and @username', () => {
    renderDetail();

    expect(screen.getByRole('heading', { level: 1, name: '清风' })).toBeVisible();
    expect(screen.getByText('@qingfeng')).toBeVisible();
  });

  it('crumbs back to Publishers as the only way back to the list', () => {
    renderDetail();

    expect(within(screen.getByRole('navigation', { name: tShared('administrationdetail.breadcrumb') }))
      .getByRole('link', { name: tShared('managementNavigationDestinations.publishers') }))
      .toHaveAttribute('href', '/workshop/admin/publishers');
    expect(screen.getAllByRole('link').filter((link) => link.getAttribute('href') === '/workshop/admin/publishers'))
      .toHaveLength(1);
  });

  it('shows the publisher ID with a copy action', () => {
    renderDetail();

    expect(screen.getByTitle(publisherId)).toBeVisible();
    expect(screen.getByRole('button', { name: t('moderationtarget.copyPublisherId') })).toBeVisible();
  });
});

describe('PublisherDetail works', () => {
  it('lists one row per work linking to its versions', () => {
    renderDetail();

    const [, row] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(row!).getByRole('link', { name: '青云宗扩展' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${packageRecordId}`);
    expect(within(row!).getAllByRole('cell').slice(1, 5).map((cell) => cell.textContent))
      .toEqual(['v0.9.4', '12', 'Sep 2, 2026, 10:41 AM', tShared('available')]);
    expect(row).not.toHaveTextContent(packageId);
  });

  async function openUnlisting() {
    const menu = await openMenu(screen.getByRole('button', { name: tWork('packagegovernance.moreFor', { title: '青云宗扩展' }) }));
    fireEvent.click(within(menu).getByRole('menuitem', { name: tWork('packagegovernance.unlist') }));
    return screen.findByRole('dialog', { name: tWork('packagemoderationaction.unlistPackage', { value1: '青云宗扩展' }) });
  }

  it('names the work being unlisted from its row menu', async () => {
    renderDetail();

    const dialog = await openUnlisting();

    // The work's line interpolates its publisher, type, version and version count.
    expect(within(dialog).getByText(tWork('moderationtarget.workContext', {
      owner: tWork('moderationtarget.byPublisher', { name: '清风' }),
      type: tShared('packagegovernance.mod'),
      version: '0.9.4',
      versions: tWork('moderationtarget.versionCount', { count: '12' }),
    }))).toBeVisible();
  });

  it('unlists a work with the token the page read', async () => {
    renderDetail();
    const dialog = await openUnlisting();
    fireEvent.change(within(dialog).getByRole('textbox', { name: tWork('packagemoderationaction.unlistingReason') }), {
      target: { value: 'Policy violation' },
    });

    fireEvent.click(within(dialog).getByRole('button', {
      name: `${tWork('packagemoderationaction.confirmUnlisting')} 青云宗扩展`,
    }));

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
});

describe('PublisherDetail histories', () => {
  it('names a role operator by name and @username, linking to their account', () => {
    renderDetail();

    const [granted] = within(roleHistoryRegion()).getAllByRole('listitem');
    expect(within(granted!).getByText(t('publisherdetail.granted', { role: t('reviewer') }))).toBeInTheDocument();
    expect(within(granted!).getByRole('link', { name: '白泽' }))
      .toHaveAttribute('href', `/workshop/admin/publishers/${operatorPublisherId}`);
    expect(granted).toHaveTextContent('@baize');
    expect(granted).not.toHaveTextContent(operatorPublisherId);
  });

  it.each([
    ['a CLI grant', 1, t('publisherdetail.granted', { role: t('administrator') }), t('publisherdetail.cliOperations')],
    ['the bootstrap', 2, t('publisherdetail.initialGrantOf', { value1: t('administrator') }), t('publisherdetail.systemBootstrap')],
  ])('names what acted for %s when no account did', (_case, index, what, operatorName) => {
    renderDetail();

    const entry = within(roleHistoryRegion()).getAllByRole('listitem')[index]!;
    expect(within(entry).getByText(what)).toBeInTheDocument();
    expect(within(entry).getByText(t('publisherdetail.byOperator', { name: operatorName }))).toBeInTheDocument();
    expect(within(entry).queryByRole('link')).toBeNull();
  });

  it('shows a clear ban history in one line', () => {
    renderDetail();

    expect(within(banHistoryRegion()).getByText(t('noPenaltyRecords'))).toBeVisible();
    expect(within(banHistoryRegion()).queryByRole('listitem')).toBeNull();
  });

  it('names a ban, its reason and its operator', () => {
    renderDetail({
      publisher: { ...publisher, status: 'banned' },
      punishments: { ...punishments, items: [banEvent] },
    });

    const [ban] = within(banHistoryRegion()).getAllByRole('listitem');
    expect(within(ban!).getByText(t('publisherdetail.banned'))).toBeInTheDocument();
    expect(within(ban!).getByText('Repeated spam')).toBeInTheDocument();
    expect(within(ban!).getByRole('link', { name: '白泽' })).toBeVisible();
  });
});

describe('PublisherDetail account actions', () => {
  it.each([
    ['without', ['review', 'packages', 'wiki'], false],
    ['with', ['review', 'packages', 'wiki', 'publishers'], true],
  ] as const)('%s Publishers in the navigation read, offers Manage account: %s', (_case, destinations, offered) => {
    render(
      <ManagementNavigationAccessProvider value={navigation(destinations)}>
        <PublisherDetail
          pagers={{ punishments: null, roles: null, works: null }}
          publisher={publisher}
          punishments={punishments}
          roleHistory={roleHistory}
          works={works}
        />
      </ManagementNavigationAccessProvider>,
    );

    if (offered) expect(screen.getByRole('button', { name: MANAGE_ACCOUNT })).toBeVisible();
    else expect(screen.queryByRole('button', { name: MANAGE_ACCOUNT })).not.toBeInTheDocument();
  });

  it('lists the account actions that apply now, banning last', async () => {
    renderDetail();

    const menu = await openMenu(screen.getByRole('button', { name: MANAGE_ACCOUNT }));

    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      accountAction('publishersecurityactionsform.revokeReviewerRole'),
      accountAction('publishersecurityactionsform.grantAdministratorRole'),
      accountAction('publishersecurityactionsform.banPublisher'),
    ]);
  });

  it('opens an account action in its own reason dialog without sending it', async () => {
    renderDetail();
    const menu = await openMenu(screen.getByRole('button', { name: MANAGE_ACCOUNT }));

    fireEvent.click(within(menu).getByRole('menuitem', { name: accountAction('publishersecurityactionsform.grantAdministratorRole') }));

    const dialog = await screen.findByRole('dialog', { name: t('operationpolicy.grantAdministratorRole', { name: '清风' }) });
    expect(within(dialog).getByText(`@qingfeng · ${t('active')} · ${t('reviewer')}`)).toBeVisible();
    expect(within(dialog).getByRole('button', { name: `${t('operationpolicy.confirmAdministratorGrant')} 清风` }))
      .toBeDisabled();
    expect(fetchMutation).not.toHaveBeenCalled();
  });
});
