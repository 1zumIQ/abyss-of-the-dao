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
  status: 'connecting' | 'ready' | 'failed' = 'ready',
) {
  return {
    onDismiss,
    ...render(
      <MobileShell
        tabs={[]}
        title="Local configuration preview"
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

    expect(screen.getByText("Tavern connected")).toBeInTheDocument();
    const desktopClose = screen.getByRole('button', {
      name: "Close Workshop",
    });
    const mobileClose = await screen.findByRole('button', {
      name: "Tavern connected，Close Workshop",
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
      name: "Local changes are being applied. Workshop cannot be closed yet.",
    })).toBeDisabled();
    expect(await screen.findByRole('button', {
      name: "Tavern connected，Local changes are being applied. Workshop cannot be closed yet.",
    })).toBeDisabled();
  });

  it('keeps both close controls visible but unavailable until Tavern can close', async () => {
    renderControls(undefined, vi.fn(), 'connecting');

    expect(screen.getByText("Connecting to Tavern")).toBeInTheDocument();
    for (const closeControl of screen.getAllByRole('button', {
      name: /Workshop cannot be closed yet/ui,
    })) {
      expect(closeControl).toBeDisabled();
    }
  });

  it('keeps both close controls visible when the Tavern connection fails', async () => {
    renderControls(undefined, vi.fn(), 'failed');

    expect(screen.getByText("Tavern connection failed")).toBeInTheDocument();
    for (const closeControl of screen.getAllByRole('button', {
      name: /Workshop cannot be closed yet/ui,
    })) {
      expect(closeControl).toBeDisabled();
    }
  });
});
