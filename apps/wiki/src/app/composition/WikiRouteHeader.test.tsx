import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import type { ReactNode } from 'react';

import { WikiRouteHeader } from './WikiRouteHeader';

const mockUsePathname = vi.fn(() => '/v51');

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    usePathname: () => mockUsePathname(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  });
});

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({ href, prefetch: _prefetch, children, ...props }: { href: string; prefetch?: boolean | null; children?: ReactNode }) =>
      React.createElement('a', { href, ...props }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

function topbar(): HTMLElement {
  return screen.getByRole('banner');
}

describe('WikiRouteHeader leading slot and rankings view', () => {
  it.each([
    { section: 'changelog' as const, pathname: '/changelog' },
    { section: 'character' as const, pathname: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0' },
  ])('fills the empty leading slot of $section with Home, the character catalog', ({ section, pathname }) => {
    mockUsePathname.mockReturnValue(pathname);
    render(<WikiRouteHeader version="v51" section={section} />);

    const home = within(topbar()).getByRole('link', { name: 'Back to WIKI home' });
    expect(home).toHaveAttribute('href', '/v51');
    expect(home).toHaveClass('c-back-button');
    expect(within(topbar()).queryByRole('link', { name: 'Rankings' })).not.toBeInTheDocument();
  });

  it('fills the leading slot of a Workshop entry with Home', () => {
    mockUsePathname.mockReturnValue('/workshop/entries/sample');
    render(<WikiRouteHeader section="workshop" breadcrumbs={[{ label: 'Workshop' }]} />);
    expect(within(topbar()).getByRole('link', { name: 'Back to WIKI home' })).toBeInTheDocument();
  });

  it('leaves the leading slot to the sidebar toggle where a directory has one', () => {
    mockUsePathname.mockReturnValue('/v51/lore');
    render(<WikiRouteHeader version="v51" section="lore" />);
    expect(within(topbar()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(within(topbar()).queryByRole('link', { name: 'Back to WIKI home' })).not.toBeInTheDocument();
  });

  it('keeps the gallery bar in the rankings view: Back, the section menu and the trophy on', () => {
    mockUsePathname.mockReturnValue('/applause/rankings/weekly/2026-W46');
    render(<WikiRouteHeader version="v51" section="rankings" />);

    expect(within(topbar()).getByRole('link', { name: 'Back to characters' })).toHaveAttribute('href', '/v51');
    expect(within(topbar()).queryByRole('link', { name: 'Back to WIKI home' })).not.toBeInTheDocument();

    const trophy = within(topbar()).getByRole('link', { name: 'Rankings' });
    expect(trophy).toHaveAttribute('aria-current', 'page');
    expect(trophy).toHaveAttribute('href', '/v51');
    expect(trophy).toHaveAttribute('title', 'Back to characters');

    // The gallery's bar: its brand, section menu, version and search mode.
    expect(within(topbar()).getByRole('link', { name: 'DaoyuanWIKI' })).toBeInTheDocument();
    expect(within(topbar()).getByRole('search')).toContainElement(within(topbar()).getByRole('button', { name: /Keywords/ }));
    expect(within(topbar()).getByRole('searchbox', { name: 'Search characters' })).toHaveAttribute('placeholder', 'Search characters');

    fireEvent.click(within(topbar()).getByRole('button', { name: 'Switch section: Character list' }));
    expect(screen.getByRole('link', { name: 'Character list', current: 'page' })).toHaveAttribute('href', '/v51');
    expect(screen.getAllByRole('link', { name: 'Rankings' })).toEqual([trophy]);
  });
});
