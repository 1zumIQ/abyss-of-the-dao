/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import {
  CreateAction,
  CreateDockAction,
} from './CreateAction';
import { messages } from './messages';

const mockPush = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean | null }) => <a {...props} />,
  useLinkStatus: () => ({ pending: false }),
}));

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);
const newWork = { name: t('dashboardcreateaction.newWork') };
const pageActions = { name: translate(uiMessages, 'en', 'pageActions') };

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function renderDock(permissions: Readonly<{ canCreateDlc: boolean; canCreateMod: boolean }>) {
  return render(
    <MobileShell tabs={[]} title="Creation center" linkComponent={TestLink}>
      <CreateDockAction {...permissions} />
    </MobileShell>,
  );
}

/**
 * Waits for the page's next animation frame, where the menu primitive opens,
 * closes and restores focus after a render; it is jsdom's frame timer, not a
 * fixed delay.
 */
function nextAnimationFrame() {
  return act(() => new Promise<void>((resolve) => { requestAnimationFrame(() => { resolve(); }); }));
}

async function openMenu() {
  fireEvent.pointerDown(screen.getByRole('button', newWork), { button: 0, ctrlKey: false });
  await screen.findByRole('menu');
}

beforeEach(() => {
  mockPush.mockReset();
});

describe('CreateAction', () => {
  it('merges both creation destinations into one menu when both permissions exist', async () => {
    render(<CreateAction canCreateDlc canCreateMod />);

    await openMenu();

    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: t('createOptions.createMod') })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: t('createOptions.createOfficialDlc') })).toBeInTheDocument();
  });

  it.each([
    ['createOptions.createOfficialDlc', true, '/workshop/create/dlc'],
    ['createOptions.quickCharacterUpload', false, '/workshop/create/character'],
  ] as const)('navigates to the %s destination', async (label, canCreateDlc, href) => {
    render(<CreateAction canCreateDlc={canCreateDlc} canCreateMod />);
    await openMenu();

    fireEvent.click(screen.getByRole('menuitem', { name: t(label) }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(href));
  });

  it('offers quick character and full MOD creation, but not DLC, with only MOD permission', async () => {
    render(<CreateAction canCreateDlc={false} canCreateMod />);

    await openMenu();

    expect(screen.getByRole('menuitem', { name: t('createOptions.quickCharacterUpload') })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: t('createOptions.createMod') })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: t('createOptions.createOfficialDlc') })).not.toBeInTheDocument();
  });

  it('closes creation choices and disables the trigger when stale', async () => {
    const view = render(<CreateAction canCreateDlc canCreateMod />);
    await openMenu();

    view.rerender(<CreateAction canCreateDlc canCreateMod disabled />);

    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(screen.getByRole('button', newWork)).toBeDisabled();
  });

  it('does not reopen creation choices after recovering from stale', async () => {
    const view = render(<CreateAction canCreateDlc canCreateMod />);
    await openMenu();
    view.rerender(<CreateAction canCreateDlc canCreateMod disabled />);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());

    view.rerender(<CreateAction canCreateDlc canCreateMod />);
    await waitFor(() => expect(screen.getByRole('button', newWork)).toBeEnabled());
    await nextAnimationFrame();

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('renders nothing without any creation permission', () => {
    render(<CreateAction canCreateDlc={false} canCreateMod={false} />);

    expect(screen.queryByRole('button', newWork)).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('CreateDockAction', () => {
  it('puts a labelled New work action in the dock that opens the creation menu', async () => {
    renderDock({ canCreateDlc: true, canCreateMod: true });

    fireEvent.pointerDown(within(screen.getByRole('toolbar', pageActions)).getByRole('button', newWork), {
      button: 0,
      ctrlKey: false,
    });

    expect(await screen.findByRole('menuitem', { name: t('createOptions.quickCharacterUpload') })).toBeInTheDocument();
  });

  it('links straight to the single permitted destination from the dock', () => {
    renderDock({ canCreateDlc: true, canCreateMod: false });

    expect(within(screen.getByRole('toolbar', pageActions)).getByRole('link', { name: t('createOptions.createOfficialDlc') }))
      .toHaveAttribute('href', '/workshop/create/dlc');
  });

  it('leaves the dock out without any creation permission', () => {
    renderDock({ canCreateDlc: false, canCreateMod: false });

    expect(screen.queryByRole('toolbar', pageActions)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', newWork)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: t('createOptions.createMod') })).not.toBeInTheDocument();
  });
});
