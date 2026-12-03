/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import type { WorkshopAdministrationNavigationViewV1 } from '@daoyuan/workshop-administration/domain';

import { AdministrationPage } from './admin-page';
import { ManagementNavigationAccessProvider } from './administration-navigation';
import { messages } from './navigation-messages';
import { messages as sharedMessages } from './shared-messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);
const REVIEW_DESK = t('managementNavigationDestinations.reviewDesk');
const WORKS = t('managementNavigationDestinations.works');
const WIKI = t('managementNavigationDestinations.wiki');
const PUBLISHERS = tShared('managementNavigationDestinations.publishers');
const CLEANUP = t('managementNavigationDestinations.cleanupIssues');
const CARD_MANIFESTS = t('managementNavigationDestinations.cardManifests');
const NOTIFICATIONS = t('managementNavigationDestinations.notifications');
const NAVIGATION = t('administrationtabs.administrationNavigation');
const MENU = t('usemanagementnavigationmenu.administrationNavigationAndSettings');
/** A destination with its queue count, named as one link: "Review desk 7 waiting". */
const counted = (label: string, count: string) => `${label} ${count}`;

const mockPush = vi.hoisted(() => vi.fn());
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean | null }) => <a {...props} />,
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function renderAdminPage(
  section: 'card-manifests' | 'cleanup' | 'packages' | 'publishers',
  search?: ComponentProps<typeof AdministrationPage>['search'],
  navigation: WorkshopAdministrationNavigationViewV1 = administrator,
) {
  return render(
    <MobileShell
      tabs={[]}
      title="Administration"
      linkComponent={TestLink}
    >
      <ManagementNavigationAccessProvider value={navigation}>
        <AdministrationPage
          lead="Administration description"
          search={search}
          section={section}
          title="Works"
        >
          <p>Administration content</p>
        </AdministrationPage>
      </ManagementNavigationAccessProvider>
    </MobileShell>,
  );
}

const reviewer: WorkshopAdministrationNavigationViewV1 = {
  access: 'reviewer',
  destinations: ['review', 'packages', 'wiki'],
  counts: { pendingReviews: 7, stalledCleanup: null, failedWikiRuns: 2 },
};

const administrator: WorkshopAdministrationNavigationViewV1 = {
  access: 'administrator',
  destinations: ['review', 'packages', 'wiki', 'card-manifests', 'publishers', 'cleanup', 'notifications'],
  counts: { pendingReviews: 0, stalledCleanup: 0, failedWikiRuns: 0 },
};

async function openMobileMenu() {
  fireEvent.pointerDown(screen.getByRole('button', { name: MENU }), { button: 0, ctrlKey: false });
  await flushPendingUpdates();
  return screen.getByRole('menu');
}

const rail = () => screen.getByRole('navigation', { name: NAVIGATION });

function embedWindow(): void {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: { postMessage: vi.fn() },
  });
}

describe('AdministrationPage', () => {
  afterEach(() => {
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    vi.unstubAllGlobals();
  });

  it.each([
    [REVIEW_DESK, '/workshop/review'],
    [WORKS, '/workshop/admin/packages'],
    [PUBLISHERS, '/workshop/admin/publishers'],
    [CLEANUP, '/workshop/admin/cleanup'],
    [CARD_MANIFESTS, '/workshop/admin/card-manifests'],
  ])('keeps %s visible in the rail on the content section', (label, href) => {
    renderAdminPage('packages');

    expect(within(rail()).getByRole('link', { name: label })).toHaveAttribute('href', href);
  });

  it('marks only the current section in the rail', () => {
    renderAdminPage('packages');

    expect(within(rail()).getByRole('link', { name: WORKS })).toHaveAttribute('aria-current', 'page');
    expect(within(rail()).getByRole('link', { name: REVIEW_DESK })).not.toHaveAttribute('aria-current');
  });

  it('leaves the creation center out of the rail', () => {
    renderAdminPage('packages');

    expect(within(rail()).getAllByRole('link').map((link) => link.getAttribute('href')))
      .not.toContain('/workshop/dashboard');
  });

  it('groups the destinations by job in the rail', () => {
    renderAdminPage('cleanup');

    const groups = [
      [t('managementNavigationGroups.moderation'), [REVIEW_DESK]],
      [t('managementNavigationGroups.content'), [WORKS, WIKI, CARD_MANIFESTS]],
      [t('managementNavigationGroups.accounts'), [PUBLISHERS]],
      [t('managementNavigationGroups.operations'), [CLEANUP, NOTIFICATIONS]],
    ] as const;
    expect(within(rail()).getAllByRole('group'))
      .toEqual(groups.map(([name]) => within(rail()).getByRole('group', { name })));
    for (const [name, links] of groups) {
      expect(within(within(rail()).getByRole('group', { name })).getAllByRole('link').map((link) => link.textContent))
        .toEqual(links);
    }
    expect(within(rail()).getByRole('link', { name: CLEANUP })).toHaveAttribute('aria-current', 'page');
  });

  it('moves management navigation into the mobile menu and opens its destination', async () => {
    renderAdminPage('packages');
    const menu = await openMobileMenu();
    mockPush.mockClear();

    fireEvent.click(within(menu).getByRole('menuitem', { name: PUBLISHERS }));
    await flushPendingUpdates();

    expect(mockPush).toHaveBeenCalledWith('/workshop/admin/publishers');
  });

  it('carries the list search in the mobile top bar', async () => {
    const onValueChange = vi.fn();
    renderAdminPage('packages', { label: 'Search works', value: '', onValueChange });

    fireEvent.click(screen.getByRole('button', { name: 'Search works' }));
    await flushPendingUpdates();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search works' }), { target: { value: '雪' } });

    expect(onValueChange).toHaveBeenCalledWith('雪');
  });

  it('opens administration destinations in a new window from the menu in embed mode', async () => {
    embedWindow();
    const openMock = vi.fn();
    vi.stubGlobal('open', openMock);
    renderAdminPage('packages');

    fireEvent.click(within(await openMobileMenu()).getByRole('menuitem', { name: WORKS }));
    await flushPendingUpdates();

    expect(mockPush).not.toHaveBeenCalled();
    expect(openMock).toHaveBeenCalledWith(
      '/workshop/admin/packages',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('shows a reviewer only the destinations their account opens', () => {
    renderAdminPage('packages', undefined, reviewer);

    expect(within(rail()).getAllByRole('group').map((group) => (
      within(group).getAllByRole('link').map((link) => link.getAttribute('href'))
    ))).toEqual([['/workshop/review'], ['/workshop/admin/packages', '/workshop/admin/wiki']]);
    for (const name of [PUBLISHERS, CLEANUP, CARD_MANIFESTS, NOTIFICATIONS]) {
      expect(within(rail()).queryByRole('link', { name: new RegExp(`^${name}`, 'u') })).not.toBeInTheDocument();
    }
  });

  it('counts a reviewer\'s queues in the rail', () => {
    renderAdminPage('packages', undefined, reviewer);

    expect(within(rail()).getByRole('link', {
      name: counted(REVIEW_DESK, t('managementNavigationCounts.waiting', { count: '7' })),
    })).toBeVisible();
    expect(within(rail()).getByRole('link', {
      name: counted(WIKI, t('managementNavigationCounts.failedRuns', { count: '2' })),
    })).toBeVisible();
  });

  it('counts a reviewer\'s queues in the mobile menu', async () => {
    renderAdminPage('packages', undefined, reviewer);

    const menu = await openMobileMenu();

    const names = [
      counted(REVIEW_DESK, t('managementNavigationCounts.waiting', { count: '7' })),
      WORKS,
      counted(WIKI, t('managementNavigationCounts.failedRuns', { count: '2' })),
    ];
    expect(within(menu).getAllByRole('menuitem'))
      .toEqual(names.map((name) => within(menu).getByRole('menuitem', { name })));
  });

  it('counts only queues with something waiting and caps a long one', () => {
    renderAdminPage('cleanup', undefined, {
      ...administrator, counts: { pendingReviews: 0, stalledCleanup: 100, failedWikiRuns: null },
    });

    expect(within(rail()).getByRole('link', { name: REVIEW_DESK })).toBeVisible();
    expect(within(rail()).getByRole('link', {
      name: counted(CLEANUP, t('managementNavigationCounts.stalled', { count: t('managementNavigationCounts.overflow') })),
    })).toHaveAttribute('aria-current', 'page');
  });
});
