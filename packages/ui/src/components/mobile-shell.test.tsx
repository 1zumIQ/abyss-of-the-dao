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
          status={{ label: 'Tavern connected', tone: 'accent', indicator: true }}
        />
      </>,
    );
    await flushPendingUpdates();

    const line = within(screen.getByRole('banner')).getByRole('status');
    expect(line).toHaveAttribute('aria-live', 'polite');
    expect(line).toHaveTextContent(/Not saved.*Save now.*Tavern connected/);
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
