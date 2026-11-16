/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  MobileShell,
  MobileShellChrome,
  MobileShellDock,
  MobileShellDockAction,
  MobileShellFloatAction,
  MobileShellSession,
  MobileShellStatus,
  MobileShellTopBarBack,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
} from './mobile-shell';

function TestLink(props: MobileShellLinkComponentProps) {
  return <a {...props} />;
}

const closeItem: MobileShellMenuItem = {
  kind: 'action',
  key: 'close',
  label: 'Close Workshop',
  icon: X,
  onSelect: vi.fn(),
};
const closeControl = <button type="button" aria-label="Close Workshop" />;

function renderShell(children: ReactNode) {
  return render(
    <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink} menuFooterItems={[]}>
      {children}
    </MobileShell>,
  );
}

async function openMenu() {
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Open filters and settings' }), { button: 0, ctrlKey: false });
  await flushPendingUpdates();
  return screen.getByRole('menu');
}

describe('MobileShell slots', () => {
  it('announces the page status before the host session in one polite line', async () => {
    const onSelect = vi.fn();
    renderShell(
      <>
        <MobileShellStatus
          label="Not saved"
          tone="warning"
          indicator
          action={{ label: 'Save now', ariaLabel: 'Save changes now', onSelect }}
        />
        <MobileShellSession
          control={closeControl}
          menuItem={closeItem}
          status={{ label: 'Connected', tone: 'accent', indicator: true }}
        />
      </>,
    );
    await flushPendingUpdates();

    const line = within(screen.getByRole('banner')).getByRole('status');
    expect(line).toHaveAttribute('aria-live', 'polite');
    expect(line).toHaveTextContent(/Not saved.*Save now.*Connected/);
    fireEvent.click(within(line).getByRole('button', { name: 'Save changes now' }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('gives the leading slot to the session close control when the page has no back link', async () => {
    renderShell(<MobileShellSession control={closeControl} menuItem={closeItem} />);
    await flushPendingUpdates();

    const close = within(screen.getByRole('banner')).getByRole('button', { name: 'Close Workshop' });
    const title = screen.getByRole('heading', { level: 1, name: /Public directory/ });
    expect(close.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('moves the session command to the top of the menu while a back link holds the leading slot', async () => {
    renderShell(
      <>
        <MobileShellTopBarBack><a href="/workshop" aria-label="Back to directory" /></MobileShellTopBarBack>
        <MobileShellSession control={closeControl} menuItem={closeItem} />
        <MobileShellChrome
          menu={{ label: 'Package settings', items: [{ kind: 'action', key: 'other', label: 'Other action' }] }}
        />
      </>,
    );
    await flushPendingUpdates();

    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('link', { name: 'Back to directory' })).toBeInTheDocument();
    expect(within(banner).queryByRole('button', { name: 'Close Workshop' })).not.toBeInTheDocument();

    const items = within(await openMenu()).getAllByRole('menuitem');
    expect(items[0]).toHaveAccessibleName('Close Workshop');
    expect(items[1]).toHaveAccessibleName('Other action');
  });

  it('shows the page actions toolbar only while the page registers a task', async () => {
    const { rerender } = renderShell(null);
    await flushPendingUpdates();
    expect(screen.queryByRole('toolbar', { name: 'Page actions' })).not.toBeInTheDocument();

    rerender(
      <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink}>
        <MobileShellDock>
          <MobileShellDockAction>Cancel</MobileShellDockAction>
          <MobileShellDockAction variant="primary" loading>Saving to SillyTavern</MobileShellDockAction>
        </MobileShellDock>
      </MobileShell>,
    );
    await flushPendingUpdates();

    const dock = await screen.findByRole('toolbar', { name: 'Page actions' });
    expect(within(dock).getByRole('button', { name: 'Cancel' })).toBeEnabled();
    const busy = within(dock).getByRole('button', { name: 'Saving to SillyTavern' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
  });
});

describe('MobileShell page registrations', () => {
  it('puts a page float action in the end slot, where it stays under an open menu', async () => {
    const onSelect = vi.fn();
    renderShell(
      <>
        <MobileShellChrome menu={{ label: 'Page menu', items: [closeItem] }} />
        <MobileShellFloatAction icon={<X aria-hidden="true" />} label="Fit view" onSelect={onSelect} />
      </>,
    );
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('button', { name: 'Fit view' }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Back to top' })).not.toBeInTheDocument();

    await openMenu();
    // The menu's modal layer hides it from assistive technology; it stays drawn under the menu.
    expect(screen.getByRole('button', { name: 'Fit view', hidden: true })).toBeInTheDocument();
  });

  it('lets a page open search itself: no bar button, its field while expanded, Cancel back to the page', async () => {
    const onCancel = vi.fn();
    const search = { label: 'Search items', value: '', onValueChange: vi.fn(), onCancel };
    const { rerender } = renderShell(<MobileShellChrome search={{ ...search, expanded: false }} />);
    await flushPendingUpdates();
    expect(screen.queryByRole('button', { name: 'Search items' })).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();

    rerender(
      <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink} menuFooterItems={[]}>
        <MobileShellChrome search={{ ...search, expanded: true }} />
      </MobileShell>,
    );
    await flushPendingUpdates();
    expect(screen.getByRole('searchbox', { name: 'Search items' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('names the menu trigger from its badge, falling back to the shell’s name', async () => {
    const triggerLabel = (count: number | undefined) => (count ? `More, ${count} unread notifications` : undefined);
    const { rerender } = renderShell(<MobileShellChrome menu={{ label: 'Page menu', items: [closeItem], triggerLabel }} />);
    await flushPendingUpdates();
    expect(screen.getByRole('button', { name: 'Open filters and settings' })).toBeInTheDocument();

    rerender(
      <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink} menuBadgeCount={3}>
        <MobileShellChrome menu={{ label: 'Page menu', items: [closeItem], triggerLabel }} />
      </MobileShell>,
    );
    await flushPendingUpdates();
    expect(screen.getByRole('button', { name: 'More, 3 unread notifications' })).toBeInTheDocument();
  });

  it('shortens a status only while another shares the line', async () => {
    const session = <MobileShellSession control={closeControl} menuItem={closeItem} status={{ label: 'Connection expired', shortLabel: 'Expired' }} />;
    const { rerender } = renderShell(session);
    await flushPendingUpdates();
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent('Connection expired');

    rerender(
      <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink} menuFooterItems={[]}>
        <MobileShellStatus label="2 to resolve" />
        {session}
      </MobileShell>,
    );
    await flushPendingUpdates();
    const line = within(screen.getByRole('banner')).getByRole('status');
    expect(line).toHaveTextContent(/2 to resolve.*Expired/);
    expect(line).not.toHaveTextContent('Connection expired');
  });
});

describe('MobileShell slot bar', () => {
  function renderBar(children: ReactNode, footer: readonly MobileShellMenuItem[] = []) {
    return render(
      <MobileShell appearance="bar" tabs={[]} title="Configuration" linkComponent={TestLink} menuFooterItems={footer}>
        {children}
      </MobileShell>,
    );
  }

  it('marks its bars and menu, and says On or Off at a toggle row’s end instead of drawing a switch', async () => {
    const onCheckedChange = vi.fn();
    renderBar(null, [{ kind: 'toggle', key: 'theme', label: 'Light mode', checked: false, onCheckedChange }]);
    await flushPendingUpdates();
    expect(screen.getByRole('banner')).toHaveAttribute('data-appearance', 'bar');
    const menu = await openMenu();
    expect(menu).toHaveAttribute('data-appearance', 'bar');
    const toggle = within(menu).getByRole('menuitemcheckbox', { name: 'Light mode' });
    expect(toggle).toHaveTextContent(/Light mode\s*Off/u);
    expect(toggle.querySelector('.c-mobile-menu__switch')).toBeNull();
    fireEvent.click(toggle);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('draws a session’s way out as the gold first row with its state, and a destructive dock action', async () => {
    const accent: MobileShellMenuItem = { ...closeItem, kind: 'action', tone: 'accent', trailing: 'Connected' };
    renderBar(
      <>
        <MobileShellTopBarBack><a className="c-back-button" href="#back" aria-label="Back">Back</a></MobileShellTopBarBack>
        <MobileShellSession control={closeControl} menuItem={accent} />
        <MobileShellDock>
          <MobileShellDockAction disabled variant="destructive">Session expired</MobileShellDockAction>
        </MobileShellDock>
      </>,
    );
    await flushPendingUpdates();
    expect(screen.getByRole('button', { name: 'Session expired' })).toHaveClass('c-mobile-dock__action--destructive');
    const menu = await openMenu();
    const first = within(menu).getAllByRole('menuitem')[0]!;
    expect(first).toHaveAttribute('data-tone', 'accent');
    expect(first).toHaveTextContent(/Close Workshop\s*Connected/u);
  });

  it('keeps the menu mounted while search takes the bar, and clears with a cross when asked', async () => {
    const search = { label: 'Search items', value: 'qing', onValueChange: vi.fn(), expanded: true, resetIcon: 'clear' as const };
    renderBar(<MobileShellChrome search={search} menu={{ label: 'Page menu', items: [closeItem] }} />);
    await flushPendingUpdates();
    const actions = screen.getByRole('banner').querySelector('.c-mobile-topbar__actions')!;
    expect(actions).toHaveAttribute('data-search-open', 'true');
    expect(within(actions as HTMLElement).getByRole('button', { name: 'Open filters and settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear search' })).toHaveAttribute('data-icon', 'clear');
  });
});
