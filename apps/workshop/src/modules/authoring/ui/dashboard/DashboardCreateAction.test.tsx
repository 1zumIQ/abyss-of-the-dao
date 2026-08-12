/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import {
  DashboardCreateAction,
  DashboardCreateTopbarAction,
} from './DashboardCreateAction';

const mockPush = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({
      href,
      prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

describe('DashboardCreateAction', () => {
  it('merges both creation destinations into one menu button when both permissions exist', async () => {
    render(<DashboardCreateAction canCreateDlc canCreateMod />);

    const trigger = screen.getByRole('button', { name: '新建作品' });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: '创建 MOD' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: '创建官方 DLC' })).toBeInTheDocument();

    mockPush.mockClear();
    fireEvent.click(within(menu).getByRole('menuitem', { name: '创建官方 DLC' }));
    await flushPendingUpdates();
    expect(mockPush).toHaveBeenCalledWith('/workshop/create/dlc');
  });

  it('links straight to the only permitted creation destination', () => {
    render(<DashboardCreateAction canCreateDlc={false} canCreateMod />);

    const link = screen.getByRole('link', { name: '创建 MOD' });
    expect(link).toHaveAttribute('href', '/workshop/create');
    expect(screen.queryByRole('button', { name: '新建作品' })).not.toBeInTheDocument();
  });

  it('renders nothing without any creation permission', () => {
    const { container } = render(
      <DashboardCreateAction canCreateDlc={false} canCreateMod={false} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('registers a standalone topbar action that opens the same menu', async () => {
    render(
      <MobileShell tabs={[]} title="创作中心" linkComponent={TestLink}>
        <DashboardCreateTopbarAction canCreateDlc canCreateMod />
      </MobileShell>,
    );

    const trigger = screen.getByRole('button', { name: '新建作品' });
    expect(trigger).toHaveClass('c-mobile-topbar__action--highlight');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    expect(screen.getByRole('menu').textContent).toContain('创建 MOD');
    expect(screen.getByRole('menu').textContent).toContain('创建官方 DLC');
  });

  it('links straight to the single permitted destination from the topbar', () => {
    render(
      <MobileShell tabs={[]} title="创作中心" linkComponent={TestLink}>
        <DashboardCreateTopbarAction canCreateDlc={false} canCreateMod />
      </MobileShell>,
    );

    const link = screen.getByRole('link', { name: '创建 MOD' });
    expect(link).toHaveAttribute('href', '/workshop/create');
    expect(link).toHaveClass('c-mobile-topbar__action');
    expect(link).toHaveClass('c-mobile-topbar__action--highlight');
  });

  it('renders no topbar action without any creation permission', () => {
    const { container } = render(
      <MobileShell tabs={[]} title="创作中心" linkComponent={TestLink}>
        <DashboardCreateTopbarAction canCreateDlc={false} canCreateMod={false} />
      </MobileShell>,
    );
    const leadingActions = container.querySelector('.c-mobile-topbar__leading-actions');
    expect(leadingActions).not.toBeNull();
    expect(leadingActions?.innerHTML).toBe('');
  });
});
