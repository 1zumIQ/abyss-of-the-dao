/** @vitest-environment jsdom */

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithNotificationOwner as render } from '../../../../tooling/testing/notification-provider';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';

import { WorkshopMobileShell } from './WorkshopMobileShell';

const mockUsePathname = vi.hoisted(() => vi.fn(() => '/workshop'));
const mockEmbedMode = vi.hoisted(() => vi.fn(() => 'independent'));
const mockOpenSettings = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
}));

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({
      href,
      prefetch: _prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

vi.mock('./useWorkshopEmbedMode', () => ({
  useWorkshopEmbedMode: () => mockEmbedMode(),
}));

vi.mock('./useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ openSettings: mockOpenSettings }),
}));

function getTabBar(): HTMLElement {
  return screen.getByRole('navigation', { name: "DaoYuan Workshop tab navigation" });
}

describe('WorkshopMobileShell', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/workshop');
    mockEmbedMode.mockReturnValue('independent');
    mockOpenSettings.mockClear();
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: 0,
      writable: true,
    });
  });

  it('renders four section tabs and a separate Wiki destination', () => {
    render(<WorkshopMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).getAllByRole('link')).toHaveLength(4);
    expect(within(tabBar).queryByRole('link', { name: 'WIKI' })).not.toBeInTheDocument();
    expect(within(tabBar).getByRole('link', { name: "Directory" })).toHaveAttribute('href', '/workshop');
    expect(within(tabBar).getByRole('link', { name: "Local configuration" })).toHaveAttribute('href', '/workshop/configurations');
    expect(within(tabBar).getByRole('link', { name: "Create" })).toHaveAttribute('href', '/workshop/dashboard');
    expect(within(tabBar).getByRole('link', { name: "Admin" })).toHaveAttribute('href', '/workshop/admin/packages');
    expect(screen.getByRole('link', { name: 'WIKI' })).toHaveAttribute('href', '/');

    expect(within(tabBar).getByRole('link', { name: "Directory" })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', {
      level: 1,
      name: "DaoYuan WorkshopPublic directory",
    })).toBeInTheDocument();
  });

  it('exposes the shared light-mode toggle in the shell menu footer', () => {
    render(<WorkshopMobileShell />);

    const menuTrigger = screen.getByRole('button', {
      name: "Open filters and settings",
    });
    fireEvent.pointerDown(menuTrigger, { button: 0, ctrlKey: false });
    const menu = screen.getByRole('menu');
    const themeItem = within(menu).getByRole('menuitemcheckbox', {
      name: "Light mode",
    });
    expect(themeItem).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: "Account settings" }))
      .toBeInTheDocument();

    fireEvent.click(themeItem);
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(within(menu).queryByRole('menuitemcheckbox')).not.toBeInTheDocument();
  });

  it.each([
    ['/workshop/packages/example', 'Directory', 'Public directory'],
    ['/workshop/configurations', 'Local configuration', 'Configuration'],
    ['/workshop/dashboard', 'Create', 'Creation center'],
    ['/workshop/create', 'Create', 'Creation center'],
    ['/workshop/admin/packages', 'Admin', 'Administration'],
    ['/workshop/review', 'Admin', 'Administration'],
  ])('marks %s as the %s tab with title %s', (pathname, tabName, title) => {
    mockUsePathname.mockReturnValue(pathname);
    render(<WorkshopMobileShell />);

    expect(within(getTabBar()).getByRole('link', { name: tabName })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: `DaoYuan Workshop${title}` }))
      .toBeInTheDocument();
  });

  it('opens administration in a new window and hides WIKI in embed mode', () => {
    mockEmbedMode.mockReturnValue('embed');
    render(<WorkshopMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).queryByRole('link', { name: 'WIKI' })).not.toBeInTheDocument();
    const administrationLink = within(tabBar).getByRole('link', {
      name: "Admin (opens in a new window)",
    });
    expect(administrationLink).toHaveAttribute('target', '_blank');
    expect(administrationLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('keeps the shared mobile chrome on draft editor routes', () => {
    mockUsePathname.mockReturnValue('/workshop/drafts/draft-1/basic');
    render(<WorkshopMobileShell />);

    expect(within(getTabBar()).getByRole('link', { name: "Create" }))
      .toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: "DaoYuan WorkshopCreation center" }))
      .toBeInTheDocument();
  });

  it('opens the account settings from the collapse menu footer', () => {
    render(<WorkshopMobileShell />);

    const menuTrigger = screen.getByRole('button', {
      name: "Open filters and settings",
    });
    fireEvent.pointerDown(menuTrigger, { button: 0, ctrlKey: false });
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: "Account settings" }));

    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('keeps the collapse menu trigger stable while search is open', () => {
    render(
      <WorkshopMobileShell>
        <MobileShellChrome
          search={{
            label: "Search public content",
            value: '',
            onValueChange: vi.fn(),
          }}
        />
      </WorkshopMobileShell>,
    );

    const menuTrigger = screen.getByRole('button', { name: "Open filters and settings" });
    fireEvent.click(screen.getByRole('button', { name: "Search public content" }));

    expect(screen.getByRole('search')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Cancel" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Open filters and settings" })).toBe(menuTrigger);
  });

  it('hides scroll-to-top while search is open and restores focus when search closes', async () => {
    render(
      <WorkshopMobileShell>
        <MobileShellChrome
          search={{
            label: "Search public content",
            value: '',
            onValueChange: vi.fn(),
          }}
        />
      </WorkshopMobileShell>,
    );

    window.scrollY = 80;
    fireEvent.scroll(window);
    expect(await screen.findByRole('button', { name: "Back to top" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Search public content" }));
    expect(screen.getByRole('searchbox', { name: "Search public content" })).toHaveFocus();
    expect(screen.queryByRole('button', { name: "Back to top" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Cancel" }));
    expect(screen.getByRole('button', { name: "Search public content" })).toHaveFocus();
    expect(await screen.findByRole('button', { name: "Back to top" })).toBeInTheDocument();
  });

  it.each(['Escape', 'Cancel'])(
    'returns focus to the search trigger after closing with %s',
    (closeMethod) => {
      render(
        <WorkshopMobileShell>
          <MobileShellChrome
            search={{
              label: "Search public content",
              value: '',
              onValueChange: vi.fn(),
            }}
          />
        </WorkshopMobileShell>,
      );

      fireEvent.click(screen.getByRole('button', { name: "Search public content" }));
      const searchbox = screen.getByRole('searchbox', { name: "Search public content" });
      if (closeMethod === 'Escape') {
        fireEvent.keyDown(searchbox, { key: 'Escape' });
      } else {
        fireEvent.click(screen.getByRole('button', { name: "Cancel" }));
      }

      expect(screen.getByRole('button', { name: "Search public content" })).toHaveFocus();
    },
  );

  it.each([
    '/workshop',
    '/workshop/configurations',
    '/workshop/dashboard',
    '/workshop/admin/packages',
  ])('shows scroll-to-top on scroll on %s', async (pathname) => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    mockUsePathname.mockReturnValue(pathname);
    render(<WorkshopMobileShell />);

    expect(screen.queryByRole('button', { name: "Back to top" })).not.toBeInTheDocument();

    window.scrollY = 80;
    fireEvent.scroll(window);

    const scrollTopButton = await screen.findByRole('button', { name: "Back to top" });

    fireEvent.click(scrollTopButton);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

    window.scrollY = 0;
    fireEvent.scroll(window);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: "Back to top" })).not.toBeInTheDocument();
    });

    scrollTo.mockRestore();
  });

  it('uses instant scrolling when reduced motion is requested', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({ matches: true })),
    });

    render(<WorkshopMobileShell />);
    window.scrollY = 80;
    fireEvent.scroll(window);
    fireEvent.click(await screen.findByRole('button', { name: "Back to top" }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: originalMatchMedia,
    });
    scrollTo.mockRestore();
  });

  it('supports reusable nested menu choices', () => {
    const selectVersion = vi.fn();
    render(
      <WorkshopMobileShell>
        <MobileShellChrome
          menu={{
            label: 'Page settings',
            items: [{
              kind: 'submenu',
              key: 'version',
              label: "Version",
              ariaLabel: 'Version 5.2',
              trailing: '5.2',
              items: [
                {
                  key: 'v51',
                  label: '5.1',
                  ariaLabel: 'Version 5.1',
                  onSelect: selectVersion,
                },
                {
                  key: 'v52',
                  label: '5.2',
                  ariaLabel: 'Version 5.2',
                  checked: true,
                  onSelect: vi.fn(),
                },
              ],
            }],
          }}
        />
      </WorkshopMobileShell>,
    );

    fireEvent.pointerDown(
      screen.getByRole('button', { name: "Open filters and settings" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Version 5.2' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Version 5.1' }));

    expect(selectVersion).toHaveBeenCalledTimes(1);
  });

  it('returns focus to the search input after the reset action unmounts', () => {
    const onReset = vi.fn();
    const onValueChange = vi.fn();
    const { rerender } = render(
      <WorkshopMobileShell>
        <MobileShellChrome
          search={{
            label: "Search public content",
            value: '角色卡',
            onValueChange,
            onReset,
            resetLabel: "Reset conditions",
          }}
        />
      </WorkshopMobileShell>,
    );

    fireEvent.click(screen.getByRole('button', { name: "Search public content" }));

    const search = screen.getByRole('search');
    const reset = within(search).getByRole('button', { name: "Reset conditions" });

    fireEvent.click(reset);
    expect(onReset).toHaveBeenCalledTimes(1);

    rerender(
      <WorkshopMobileShell>
        <MobileShellChrome
          search={{
            label: "Search public content",
            value: '',
            onValueChange,
            onReset,
            resetLabel: "Reset conditions",
          }}
        />
      </WorkshopMobileShell>,
    );

    expect(screen.queryByRole('button', { name: "Reset conditions" })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: "Search public content" })).toHaveFocus();
  });
});
