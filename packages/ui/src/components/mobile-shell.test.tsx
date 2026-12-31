/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';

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
import { uiMessages } from './ui-messages';

const t = (key: keyof typeof uiMessages.en) => translate(uiMessages, 'en', key);

/**
 * Animation frames the test paints by hand: the shell defers its measurements
 * to frames, and jsdom paints none a test could wait for deterministically.
 */
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;

beforeEach(() => {
  frames = new Map();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextFrame++;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Lets React commit what is queued and paints frames until none waits. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let painted = 0; painted < 20 && frames.size > 0; painted += 1) {
      const due = frames;
      frames = new Map();
      for (const callback of due.values()) callback(painted * 16);
      await Promise.resolve();
    }
  });
}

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
  fireEvent.pointerDown(screen.getByRole('button', { name: t('openSettings') }), { button: 0, ctrlKey: false });
  await settle();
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
    await settle();

    const line = within(screen.getByRole('banner')).getByRole('status');
    expect(line).toHaveAttribute('aria-live', 'polite');
    expect(line).toHaveTextContent(/Not saved.*Save now.*Connected/);
    fireEvent.click(within(line).getByRole('button', { name: 'Save changes now' }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('gives the leading slot to the session close control when the page has no back link', async () => {
    renderShell(<MobileShellSession control={closeControl} menuItem={closeItem} />);
    await settle();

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
    await settle();

    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('link', { name: 'Back to directory' })).toBeInTheDocument();
    expect(within(banner).queryByRole('button', { name: 'Close Workshop' })).not.toBeInTheDocument();

    const items = within(await openMenu()).getAllByRole('menuitem');
    expect(items[0]).toHaveAccessibleName('Close Workshop');
    expect(items[1]).toHaveAccessibleName('Other action');
  });

  it('shows the page actions toolbar only while the page registers a task', async () => {
    const { rerender } = renderShell(null);
    await settle();
    expect(screen.queryByRole('toolbar', { name: t('pageActions') })).not.toBeInTheDocument();

    rerender(
      <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink}>
        <MobileShellDock>
          <MobileShellDockAction>Cancel</MobileShellDockAction>
          <MobileShellDockAction variant="primary" loading>Saving to SillyTavern</MobileShellDockAction>
        </MobileShellDock>
      </MobileShell>,
    );
    await settle();

    const dock = await screen.findByRole('toolbar', { name: t('pageActions') });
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
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Fit view' }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: t('backToTop') })).not.toBeInTheDocument();

    await openMenu();
    // The menu's modal layer hides it from assistive technology; it stays drawn under the menu.
    expect(screen.getByRole('button', { name: 'Fit view', hidden: true })).toBeInTheDocument();
  });

  it('lets a page open search itself: no bar button, its field while expanded, Cancel back to the page', async () => {
    const onCancel = vi.fn();
    const search = { label: 'Search items', value: '', onValueChange: vi.fn(), onCancel };
    const { rerender } = renderShell(<MobileShellChrome search={{ ...search, expanded: false }} />);
    await settle();
    expect(screen.queryByRole('button', { name: 'Search items' })).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();

    rerender(
      <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink} menuFooterItems={[]}>
        <MobileShellChrome search={{ ...search, expanded: true }} />
      </MobileShell>,
    );
    await settle();
    expect(screen.getByRole('searchbox', { name: 'Search items' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('cancel') }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('takes its bars out of reach while the page covers them', async () => {
    const shell = (inert: boolean) => (
      <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink} scrollToTop>
        <MobileShellChrome inert={inert} />
        <MobileShellDock><MobileShellDockAction>Save</MobileShellDockAction></MobileShellDock>
      </MobileShell>
    );
    const { rerender } = render(shell(true));
    await settle();
    const bars = [
      screen.getByRole('banner'),
      screen.getByRole('navigation', { name: t('tabNavigation') }),
      await screen.findByRole('toolbar', { name: t('pageActions') }),
    ];
    for (const bar of bars) expect(bar.closest('[inert]')).not.toBeNull();

    rerender(shell(false));
    await settle();
    for (const bar of bars) expect(bar.closest('[inert]')).toBeNull();
  });

  it('names the menu trigger from its badge, falling back to the shell’s name', async () => {
    const triggerLabel = (count: number | undefined) => (count ? `More, ${count} unread notifications` : undefined);
    const { rerender } = renderShell(<MobileShellChrome menu={{ label: 'Page menu', items: [closeItem], triggerLabel }} />);
    await settle();
    expect(screen.getByRole('button', { name: t('openSettings') })).toBeInTheDocument();

    rerender(
      <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink} menuBadgeCount={3}>
        <MobileShellChrome menu={{ label: 'Page menu', items: [closeItem], triggerLabel }} />
      </MobileShell>,
    );
    await settle();
    expect(screen.getByRole('button', { name: 'More, 3 unread notifications' })).toBeInTheDocument();
  });

  it('shortens a status only while another shares the line', async () => {
    const session = <MobileShellSession control={closeControl} menuItem={closeItem} status={{ label: 'Connection expired', shortLabel: 'Expired' }} />;
    const { rerender } = renderShell(session);
    await settle();
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent('Connection expired');

    rerender(
      <MobileShell tabs={[]} title="Public directory" linkComponent={TestLink} menuFooterItems={[]}>
        <MobileShellStatus label="2 to resolve" />
        {session}
      </MobileShell>,
    );
    await settle();
    const line = within(screen.getByRole('banner')).getByRole('status');
    expect(line).toHaveTextContent(/2 to resolve.*Expired/);
    expect(line).not.toHaveTextContent('Connection expired');
  });

  it('shortens the page status beside a session status', async () => {
    renderShell(<>
      <MobileShellStatus label="Saved a minute ago" shortLabel="Saved" />
      <MobileShellSession control={closeControl} menuItem={closeItem} status={{ label: 'Tavern' }} />
    </>);
    await settle();
    const line = within(screen.getByRole('banner')).getByRole('status');
    expect(line).toHaveTextContent(/Saved.*Tavern/);
    expect(line).not.toHaveTextContent('Saved a minute ago');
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

  // The bar appearance is styled through data-appearance and data-tone, which
  // the shell stylesheet reads; those attributes are the design-system contract.
  it('marks its bars and menu with the bar appearance', async () => {
    renderBar(null, [closeItem]);
    await settle();
    expect(screen.getByRole('banner')).toHaveAttribute('data-appearance', 'bar');
    expect(await openMenu()).toHaveAttribute('data-appearance', 'bar');
  });

  it('says On or Off at a toggle row’s end and flips the toggle when chosen', async () => {
    const onCheckedChange = vi.fn();
    renderBar(null, [{ kind: 'toggle', key: 'theme', label: 'Light mode', checked: false, onCheckedChange }]);
    await settle();
    const toggle = within(await openMenu()).getByRole('menuitemcheckbox', { name: 'Light mode' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toHaveTextContent(new RegExp(`Light mode\\s*${t('toggleOff')}`, 'u'));
    fireEvent.click(toggle);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('draws a session’s way out as the accent first row with its state', async () => {
    const accent: MobileShellMenuItem = { ...closeItem, kind: 'action', tone: 'accent', trailing: 'Connected' };
    renderBar(
      <>
        <MobileShellTopBarBack><a href="#back" aria-label="Back">Back</a></MobileShellTopBarBack>
        <MobileShellSession control={closeControl} menuItem={accent} />
      </>,
    );
    await settle();
    const first = within(await openMenu()).getAllByRole('menuitem')[0]!;
    expect(first).toHaveAccessibleName(/Close Workshop/u);
    expect(first).toHaveTextContent(/Close Workshop\s*Connected/u);
    expect(first).toHaveAttribute('data-tone', 'accent');
  });

  // The destructive variant class is the dock stylesheet's contract.
  it('gives a destructive dock action the destructive variant', async () => {
    renderBar(
      <MobileShellDock>
        <MobileShellDockAction disabled variant="destructive">Session expired</MobileShellDockAction>
      </MobileShellDock>,
    );
    await settle();
    const action = within(await screen.findByRole('toolbar', { name: t('pageActions') }))
      .getByRole('button', { name: 'Session expired' });
    expect(action).toBeDisabled();
    expect(action).toHaveClass('c-mobile-dock__action--destructive');
  });

  it('keeps the menu trigger while search takes the bar, and clears the query on request', async () => {
    const onValueChange = vi.fn();
    const search = { label: 'Search items', value: 'qing', onValueChange, expanded: true, resetIcon: 'clear' as const };
    renderBar(<MobileShellChrome search={search} menu={{ label: 'Page menu', items: [closeItem] }} />);
    await settle();
    const banner = screen.getByRole('banner');
    // The stylesheet hides the other bar actions under data-search-open.
    expect(within(banner).getByRole('button', { name: t('openSettings') }).closest('[data-search-open="true"]'))
      .not.toBeNull();
    fireEvent.click(within(banner).getByRole('button', { name: t('clearSearch') }));
    expect(onValueChange).toHaveBeenLastCalledWith('');
  });
});
