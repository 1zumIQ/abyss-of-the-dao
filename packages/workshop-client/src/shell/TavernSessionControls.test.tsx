/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  MobileShell,
  MobileShellStatus,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { describe, expect, it, vi } from 'vitest';

import { messages } from './messages';
import { TavernSessionControls } from './TavernSessionControls';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

/** The desktop close control carries the close label; the mobile one leads with the session state. */
function closeControls(status: keyof typeof messages.en, close: keyof typeof messages.en): HTMLElement[] {
  return [
    screen.getByRole('button', { name: t(close) }),
    screen.getByRole('button', {
      name: t('workshoptavernsessioncontrols.statusThenClose', { value1: t(status), value2: t(close) }),
    }),
  ];
}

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
        <TavernSessionControls
          status={status}
          dismissible={dismissible}
          onDismiss={onDismiss}
        />
      </MobileShell>,
    ),
  };
}

describe('TavernSessionControls', () => {
  it('projects dismissible controls into desktop and mobile chrome', async () => {
    const { onDismiss } = renderControls(true);
    await screen.findByRole('button', { name: t('workshoptavernsessioncontrols.closeWorkshop') });

    for (const control of closeControls('workshoptavernconnectionlabel.connected', 'workshoptavernsessioncontrols.closeWorkshop')) {
      expect(control).toBeEnabled();
      fireEvent.click(control);
    }

    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      dismissible: false, status: 'ready',
      state: 'workshoptavernconnectionlabel.applyingChanges',
      close: 'workshoptavernsessioncontrols.applyingChangesWorkshopCannotBeClosed',
    },
    {
      dismissible: undefined, status: 'connecting',
      state: 'workshoptavernconnectionlabel.connecting',
      close: 'workshoptavernsessioncontrols.workshopCannotBeClosedYet',
    },
    {
      dismissible: undefined, status: 'failed',
      state: 'workshoptavernconnectionlabel.connectionFailed',
      close: 'workshoptavernsessioncontrols.workshopCannotBeClosedYet',
    },
  ] as const)('prevents dismissal while status=$status and dismissible=$dismissible', async ({ dismissible, status, state, close }) => {
    const { onDismiss } = renderControls(dismissible, vi.fn(), status);
    await screen.findByRole('button', { name: t(close) });

    for (const control of closeControls(state, close)) {
      expect(control).toBeVisible();
      expect(control).toBeDisabled();
      fireEvent.click(control);
    }

    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('shows the full session state in the mobile status line', async () => {
    renderControls(undefined, vi.fn(), 'failed');

    expect(await within(screen.getByRole('banner')).findByRole('status'))
      .toHaveTextContent(t('workshoptavernconnectionlabel.connectionFailed'));
  });

  it('shortens the session state once the page registers its own status line', async () => {
    const { rerender } = renderControls(undefined, vi.fn(), 'failed');
    await within(screen.getByRole('banner')).findByRole('status');

    rerender(
      <MobileShell tabs={[]} title="Local configuration preview" linkComponent={TestLink}>
        <MobileShellStatus label="2 to resolve" />
        <TavernSessionControls status="failed" dismissible={undefined} onDismiss={vi.fn()} />
      </MobileShell>,
    );

    const banner = screen.getByRole('banner');
    expect(await within(banner).findByText(t('workshoptavernconnectionlabel.short.failed'))).toBeInTheDocument();
    expect(within(banner).queryByText(t('workshoptavernconnectionlabel.connectionFailed'))).not.toBeInTheDocument();
  });
});
