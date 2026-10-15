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
  it('projects dismissible controls into desktop and mobile chrome', async () => {
    const { onDismiss } = renderControls(true);
    const closeControls = await screen.findAllByRole('button', { name: /clos/iu });

    expect(closeControls).toHaveLength(2);
    for (const closeControl of closeControls) {
      expect(closeControl).toBeEnabled();
      fireEvent.click(closeControl);
    }
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it.each([
    { dismissible: false, status: 'ready' },
    { dismissible: undefined, status: 'connecting' },
    { dismissible: undefined, status: 'failed' },
  ] as const)('prevents dismissal while status=$status and dismissible=$dismissible', async ({ dismissible, status }) => {
    const { onDismiss } = renderControls(dismissible, vi.fn(), status);
    const closeControls = await screen.findAllByRole('button', { name: /clos/iu });

    expect(closeControls).toHaveLength(2);
    for (const closeControl of closeControls) {
      expect(closeControl).toBeVisible();
      expect(closeControl).toBeDisabled();
      fireEvent.click(closeControl);
    }
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
