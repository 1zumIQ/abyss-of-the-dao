/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';
import { uiMessages } from '@daoyuan/ui/messages';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopShellTestNavigation } from './__fixtures__/navigation';
import { messages } from './messages';
import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';
import { WorkshopMobileShell } from './WorkshopMobileShell';
import type { EmbedMode } from './use-embed-mode';
import { WorkshopBrowserAuthProvider, useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';

vi.mock('next/navigation', () => ({
  usePathname: () => '/workshop',
  useRouter: () => ({ refresh: () => undefined }),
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

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

/** The account settings dialog's title, owned by @daoyuan/ui's unexported account settings catalog. */
const SETTINGS_DIALOG = 'Settings';
const SEARCH_LABEL = 'Search public content';

/** Renders the shared account dialog the way the Workshop header does. */
function AccountDialog() {
  const auth = useWorkshopBrowserAuth();
  return auth.dialog ? (
    <WorkshopAccountSettingsDialog reportingAvailable={false} open
      onOpenChange={(open) => { if (!open) auth.closeDialog(); }}
      returnTo={auth.dialog.returnTo} />
  ) : null;
}

/** The mobile shell with the fixture navigation for `/workshop`. */
function renderShell(
  props: Omit<ComponentProps<typeof WorkshopMobileShell>, 'navigation'> = {},
  embedMode: EmbedMode = 'independent',
) {
  const shell = (next: typeof props) => (
    <WorkshopBrowserAuthProvider>
      <WorkshopMobileShell navigation={workshopShellTestNavigation('/workshop', embedMode)} {...next} />
      <AccountDialog />
    </WorkshopBrowserAuthProvider>
  );
  const view = render(shell(props));
  return { rerender: (next: typeof props) => view.rerender(shell(next)) };
}

function searchChrome(search: Partial<ComponentProps<typeof MobileShellChrome>['search']> = {}) {
  return (
    <MobileShellChrome
      search={{
        label: SEARCH_LABEL,
        value: '',
        onValueChange: vi.fn(),
        ...search,
      }}
    />
  );
}

function getTabBar(): HTMLElement {
  return screen.getByRole('navigation', { name: t('workshopmobileshell.daoyuanWorkshopTabNavigation') });
}

function openMenu(): HTMLElement {
  fireEvent.pointerDown(screen.getByRole('button', { name: ui('openSettings') }), { button: 0, ctrlKey: false });
  return screen.getByRole('menu');
}

function scrollWindowTo(y: number): void {
  window.scrollY = y;
  fireEvent.scroll(window);
}

describe('WorkshopMobileShell', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: 0,
      writable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('tab bar', () => {
    it.each([
      ['Directory', '/workshop'],
      ['Local configuration', '/workshop/configurations'],
      ['Create', '/workshop/dashboard'],
      ['Admin', '/workshop/admin/packages'],
    ])('links the %s section tab', (name, href) => {
      renderShell();

      expect(within(getTabBar()).getByRole('link', { name })).toHaveAttribute('href', href);
    });

    it('holds exactly the four section tabs, with the Wiki destination beside it', () => {
      renderShell();

      expect(within(getTabBar()).getAllByRole('link')).toHaveLength(4);
      expect(within(getTabBar()).queryByRole('link', { name: 'WIKI' })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'WIKI' })).toHaveAttribute('href', '/');
    });

    it('marks the current section and titles the page after it', () => {
      renderShell();

      expect(within(getTabBar()).getByRole('link', { name: 'Directory' })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('heading', { level: 1, name: /Public directory/u })).toBeInTheDocument();
    });

    it('opens administration in a new window and hides WIKI in embed mode', () => {
      renderShell({}, 'embed');

      expect(screen.queryByRole('link', { name: 'WIKI' })).not.toBeInTheDocument();
      const administration = within(getTabBar()).getByRole('link', { name: 'Admin (opens in a new window)' });
      expect(administration).toHaveAttribute('target', '_blank');
      expect(administration).toHaveAttribute('rel', 'noopener noreferrer');
    });
  });

  describe('menu footer', () => {
    it('offers the shared light-mode toggle and account settings', () => {
      renderShell();

      const menu = openMenu();

      expect(within(menu).getByRole('menuitemcheckbox', { name: ui('lightMode') })).toBeInTheDocument();
      expect(within(menu).getByRole('menuitem', { name: t('workshopmobileshell.accountSettings') }))
        .toBeInTheDocument();
    });

    it('closes on Escape', () => {
      renderShell();
      const menu = openMenu();

      fireEvent.keyDown(menu, { key: 'Escape' });

      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('opens the account settings dialog', async () => {
      renderShell();
      const menu = openMenu();

      fireEvent.click(within(menu).getByRole('menuitem', { name: t('workshopmobileshell.accountSettings') }));

      expect(await screen.findByRole('dialog', { name: SETTINGS_DIALOG })).toBeInTheDocument();
    });

    it('supports reusable nested menu choices', () => {
      const selectVersion = vi.fn();
      renderShell({
        children: (
          <MobileShellChrome
            menu={{
              label: 'Page settings',
              items: [{
                kind: 'submenu',
                key: 'version',
                label: 'Version',
                ariaLabel: 'Version 5.2',
                trailing: '5.2',
                items: [
                  { key: 'v51', label: '5.1', ariaLabel: 'Version 5.1', onSelect: selectVersion },
                  { key: 'v52', label: '5.2', ariaLabel: 'Version 5.2', checked: true, onSelect: vi.fn() },
                ],
              }],
            }}
          />
        ),
      });

      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Version 5.2' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Version 5.1' }));

      expect(selectVersion).toHaveBeenCalledOnce();
    });
  });

  describe('search', () => {
    it('keeps the menu trigger stable while search is open', () => {
      renderShell({ children: searchChrome() });
      const menuTrigger = screen.getByRole('button', { name: ui('openSettings') });

      fireEvent.click(screen.getByRole('button', { name: SEARCH_LABEL }));

      expect(screen.getByRole('search')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: ui('cancel') })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: ui('openSettings') })).toBe(menuTrigger);
    });

    it('focuses the searchbox when search opens', () => {
      renderShell({ children: searchChrome() });

      fireEvent.click(screen.getByRole('button', { name: SEARCH_LABEL }));

      expect(screen.getByRole('searchbox', { name: SEARCH_LABEL })).toHaveFocus();
    });

    it('hides back-to-top while search is open and restores it on close', async () => {
      renderShell({ children: searchChrome() });
      scrollWindowTo(80);
      await screen.findByRole('button', { name: ui('backToTop') });

      fireEvent.click(screen.getByRole('button', { name: SEARCH_LABEL }));
      expect(screen.queryByRole('button', { name: ui('backToTop') })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: ui('cancel') }));
      expect(await screen.findByRole('button', { name: ui('backToTop') })).toBeInTheDocument();
    });

    it.each([
      ['Escape', () => { fireEvent.keyDown(screen.getByRole('searchbox', { name: SEARCH_LABEL }), { key: 'Escape' }); }],
      ['Cancel', () => { fireEvent.click(screen.getByRole('button', { name: ui('cancel') })); }],
    ])('returns focus to the search trigger after closing with %s', (_method, close) => {
      renderShell({ children: searchChrome() });
      fireEvent.click(screen.getByRole('button', { name: SEARCH_LABEL }));

      close();

      expect(screen.getByRole('button', { name: SEARCH_LABEL })).toHaveFocus();
    });

    it('returns focus to the search input after the reset action unmounts', () => {
      const onReset = vi.fn();
      const onValueChange = vi.fn();
      const { rerender } = renderShell({
        children: searchChrome({ value: '角色卡', onValueChange, onReset, resetLabel: 'Reset conditions' }),
      });
      fireEvent.click(screen.getByRole('button', { name: SEARCH_LABEL }));

      fireEvent.click(within(screen.getByRole('search')).getByRole('button', { name: 'Reset conditions' }));
      expect(onReset).toHaveBeenCalledOnce();
      rerender({ children: searchChrome({ value: '', onValueChange, onReset, resetLabel: 'Reset conditions' }) });

      expect(screen.queryByRole('button', { name: 'Reset conditions' })).not.toBeInTheDocument();
      expect(screen.getByRole('searchbox', { name: SEARCH_LABEL })).toHaveFocus();
    });
  });

  describe('back to top', () => {
    it('stays hidden at the top of the page', () => {
      renderShell();

      expect(screen.queryByRole('button', { name: ui('backToTop') })).not.toBeInTheDocument();
    });

    it('scrolls smoothly back to the top', async () => {
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      renderShell();
      scrollWindowTo(80);

      fireEvent.click(await screen.findByRole('button', { name: ui('backToTop') }));

      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });

    it('hides again once the page is back at the top', async () => {
      renderShell();
      scrollWindowTo(80);
      await screen.findByRole('button', { name: ui('backToTop') });

      act(() => { scrollWindowTo(0); });

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: ui('backToTop') })).not.toBeInTheDocument();
      });
    });

    it('scrolls instantly when reduced motion is requested', async () => {
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
      renderShell();
      scrollWindowTo(80);

      fireEvent.click(await screen.findByRole('button', { name: ui('backToTop') }));

      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
    });
  });
});
