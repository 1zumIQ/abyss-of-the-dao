/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import {
  CreateAction,
  CreateDockAction,
} from './CreateAction';

const mockPush = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean | null }) => <a {...props} />,
  useLinkStatus: () => ({ pending: false }),
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

describe('CreateAction', () => {
  it('merges both creation destinations into one menu button when both permissions exist', async () => {
    render(<CreateAction canCreateDlc canCreateMod />);

    const trigger = screen.getByRole('button', { name: "New work" });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: "Create MOD" })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: "Create official DLC" })).toBeInTheDocument();

    mockPush.mockClear();
    fireEvent.click(within(menu).getByRole('menuitem', { name: "Create official DLC" }));
    await flushPendingUpdates();
    expect(mockPush).toHaveBeenCalledWith('/workshop/create/dlc');
  });

  it('closes creation choices when stale and does not reopen them after recovery', async () => {
    const view = render(<CreateAction canCreateDlc canCreateMod />);
    fireEvent.pointerDown(screen.getByRole('button', { name: "New work" }), { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    expect(screen.getByRole('menu')).toBeInTheDocument();
    view.rerender(<CreateAction canCreateDlc canCreateMod disabled />);
    await flushPendingUpdates();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "New work" })).toBeDisabled();
    view.rerender(<CreateAction canCreateDlc canCreateMod />);
    await flushPendingUpdates();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('offers quick character and full MOD creation with MOD permission', async () => {
    render(<CreateAction canCreateDlc={false} canCreateMod />);
    fireEvent.pointerDown(screen.getByRole('button', { name: "New work" }), { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    expect(screen.queryByRole('menuitem', { name: "Create official DLC" })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: "Create MOD" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: "Quick character upload" }));
    await flushPendingUpdates();
    expect(mockPush).toHaveBeenCalledWith('/workshop/create/character');
  });

  it('renders nothing without any creation permission', () => {
    const { container } = render(
      <CreateAction canCreateDlc={false} canCreateMod={false} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('puts a labelled New work action in the dock that opens the same menu', async () => {
    render(
      <MobileShell tabs={[]} title="Creation center" linkComponent={TestLink}>
        <CreateDockAction canCreateDlc canCreateMod />
      </MobileShell>,
    );

    const trigger = within(screen.getByRole('toolbar', { name: 'Page actions' }))
      .getByRole('button', { name: "New work" });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    expect(screen.getByRole('menuitem', { name: "Quick character upload" })).toBeInTheDocument();
  });

  it('links straight to the single permitted destination from the dock', () => {
    render(
      <MobileShell tabs={[]} title="Creation center" linkComponent={TestLink}>
        <CreateDockAction canCreateDlc canCreateMod={false} />
      </MobileShell>,
    );

    const link = within(screen.getByRole('toolbar', { name: 'Page actions' }))
      .getByRole('link', { name: "Create official DLC" });
    expect(link).toHaveAttribute('href', '/workshop/create/dlc');
  });

  it('leaves the dock out without any creation permission', () => {
    render(
      <MobileShell tabs={[]} title="Creation center" linkComponent={TestLink}>
        <CreateDockAction canCreateDlc={false} canCreateMod={false} />
      </MobileShell>,
    );
    expect(screen.queryByRole('toolbar', { name: 'Page actions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "New work" })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: "Create MOD" })).not.toBeInTheDocument();
  });
});
