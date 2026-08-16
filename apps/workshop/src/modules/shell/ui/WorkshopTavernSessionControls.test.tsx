/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import { describe, expect, it, vi } from 'vitest';

import { WorkshopTavernSessionControls } from './WorkshopTavernSessionControls';

function TestLink({ href, children, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props}>{children}</a>;
}

function renderControls(
  dismissible: boolean | undefined,
  onDismiss = vi.fn(),
  status: 'connecting' | 'ready' = 'ready',
) {
  return {
    onDismiss,
    ...render(
      <MobileShell
        tabs={[]}
        title="本地配置预览"
        linkComponent={TestLink}
      >
        <WorkshopTavernSessionControls
          status={status}
          dismissible={dismissible}
          onDismiss={onDismiss}
        />
      </MobileShell>,
    ),
  };
}

describe('WorkshopTavernSessionControls', () => {
  it('projects one connected session into desktop and mobile chrome', async () => {
    const { onDismiss } = renderControls(true);

    expect(screen.getByText('Tavern 已连接')).toBeInTheDocument();
    const desktopClose = screen.getByRole('button', {
      name: '关闭 Workshop',
    });
    const mobileClose = await screen.findByRole('button', {
      name: 'Tavern 已连接，关闭 Workshop',
    });

    expect(desktopClose).toBeEnabled();
    expect(mobileClose).toBeEnabled();
    fireEvent.click(desktopClose);
    fireEvent.click(mobileClose);
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it('keeps both close controls visible but disabled during mutation', async () => {
    renderControls(false);

    expect(screen.getByRole('button', {
      name: '正在应用本地更改，暂不能关闭 Workshop',
    })).toBeDisabled();
    expect(await screen.findByRole('button', {
      name: 'Tavern 已连接，正在应用本地更改，暂不能关闭 Workshop',
    })).toBeDisabled();
  });

  it('shows status without a page close action before modal control is ready', () => {
    renderControls(undefined, vi.fn(), 'connecting');

    expect(screen.getByText('连接 Tavern 中')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /关闭 Workshop/u }))
      .not.toBeInTheDocument();
  });
});
