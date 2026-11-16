/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import type { WorkshopAdministrationNavigationViewV1 } from '@daoyuan/workshop-governance/administration/domain';

import { AdministrationPage } from './admin-page';
import { ManagementNavigationAccessProvider } from './administration-navigation';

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
  navigation?: WorkshopAdministrationNavigationViewV1,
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
  counts: { pendingReviews: 0, stalledCleanup: 100, failedWikiRuns: null },
};

async function openMobileMenu() {
  fireEvent.pointerDown(
    screen.getByRole('button', { name: "Administration navigation and settings" }),
    { button: 0, ctrlKey: false },
  );
  await flushPendingUpdates();
  return screen.getByRole('menu');
}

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

  it('keeps every governance destination visible on the content section', () => {
    renderAdminPage('packages');

    const navigation = screen.getByRole('navigation', { name: "Administration navigation" });
    const contentLink = within(navigation).getByRole('link', { name: "Works" });

    expect(contentLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(contentLink).toHaveAttribute('aria-current', 'page');
    const publisherLink = within(navigation).getByRole('link', { name: "Publishers" });
    const cleanupLink = within(navigation).getByRole('link', { name: "Cleanup issues" });
    const cardManifestLink = within(navigation).getByRole('link', { name: "Card manifests" });
    expect(publisherLink).toHaveAttribute('href', '/workshop/admin/publishers');
    expect(cleanupLink).toHaveAttribute('href', '/workshop/admin/cleanup');
    expect(cardManifestLink).toHaveAttribute('href', '/workshop/admin/card-manifests');

    const reviewLink = within(navigation).getByRole('link', { name: "Review desk" });
    expect(reviewLink).toHaveAttribute('href', '/workshop/review');
    expect(reviewLink).not.toHaveAttribute('aria-current');
    expect(screen.queryByRole('link', { name: "Creation center" })).not.toBeInTheDocument();
  });

  it('groups the destinations by job in the rail', () => {
    renderAdminPage('cleanup');

    const navigation = screen.getByRole('navigation', { name: "Administration navigation" });
    const groups = within(navigation).getAllByRole('group').map((group) => [
      group.getAttribute('aria-labelledby') && document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent,
      within(group).getAllByRole('link').map((link) => link.textContent),
    ]);
    expect(groups).toEqual([
      ['Moderation', ['Review desk']],
      ['Content', ['Works', 'Wiki', 'Card manifests']],
      ['Accounts', ['Publishers']],
      ['Operations', ['Cleanup issues', 'Notifications']],
    ]);
    expect(within(navigation).getByRole('link', { name: "Cleanup issues" })).toHaveAttribute('aria-current', 'page');
  });

  it('moves management navigation into the mobile menu and opens its destination', async () => {
    renderAdminPage('packages');

    fireEvent.pointerDown(
      screen.getByRole('button', { name: "Administration navigation and settings" }),
      { button: 0, ctrlKey: false },
    );
    await flushPendingUpdates();
    const menu = screen.getByRole('menu');

    mockPush.mockClear();
    fireEvent.click(within(menu).getByRole('menuitem', { name: "Publishers" }));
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

    fireEvent.pointerDown(
      screen.getByRole('button', { name: "Administration navigation and settings" }),
      { button: 0, ctrlKey: false },
    );
    await flushPendingUpdates();
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: "Works" }));
    await flushPendingUpdates();

    expect(mockPush).not.toHaveBeenCalled();
    expect(openMock).toHaveBeenCalledWith(
      '/workshop/admin/packages',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('shows a reviewer only the destinations their account opens, with the queue counts', async () => {
    renderAdminPage('packages', undefined, reviewer);

    const navigation = screen.getByRole('navigation', { name: "Administration navigation" });
    expect(within(navigation).getAllByRole('group').map((group) => (
      within(group).getAllByRole('link').map((link) => link.getAttribute('href'))
    ))).toEqual([['/workshop/review'], ['/workshop/admin/packages', '/workshop/admin/wiki']]);
    expect(within(navigation).getByRole('link', { name: 'Review desk 7 waiting' })).toBeVisible();
    expect(within(navigation).getByRole('link', { name: 'Wiki 2 generation runs with failures' })).toBeVisible();
    expect(within(navigation).queryByRole('link', { name: /Publishers|Cleanup issues|Card manifests|Notifications/u }))
      .not.toBeInTheDocument();

    const menu = await openMobileMenu();
    expect(within(menu).getAllByRole('menuitem').map((item) => item.getAttribute('aria-label') ?? item.textContent))
      .toEqual(['Review desk 7 waiting', 'Works', 'Wiki 2 generation runs with failures']);
  });

  it('counts only queues with something waiting and caps a long one', () => {
    renderAdminPage('cleanup', undefined, administrator);

    const navigation = screen.getByRole('navigation', { name: "Administration navigation" });
    expect(within(navigation).getByRole('link', { name: 'Review desk' })).toBeVisible();
    expect(within(navigation).getByRole('link', { name: 'Cleanup issues 99+ stalled' }))
      .toHaveAttribute('aria-current', 'page');
  });
});
