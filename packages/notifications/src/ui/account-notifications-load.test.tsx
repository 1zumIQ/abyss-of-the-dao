// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';

import { NotificationBell, NotificationProvider } from './index';
import { notificationMessages } from './messages';

const chunkGone = vi.hoisted(() => new TypeError('Failed to fetch dynamically imported module'));

// What a page kept open across a deployment gets for a chunk that no longer exists.
vi.mock('./account-notifications', () => { throw chunkGone; });

afterEach(() => { vi.unstubAllGlobals(); });

function renderBell(): HTMLElement {
  render(
    <ToastProvider>
      <NotificationProvider auth={{ loading: false, scope: 'login-a', onRequireLogin: () => undefined, onSessionExpired: () => undefined }}>
        <NotificationBell />
      </NotificationProvider>
    </ToastProvider>,
  );

  return screen.getByRole('button', { name: translate(notificationMessages, 'en', 'notifications') });
}

it('keeps the page and reports the failure when the account runtime cannot load', async () => {
  const reportError = vi.fn();
  vi.stubGlobal('reportError', reportError);

  const bell = renderBell();

  await waitFor(() => expect(reportError).toHaveBeenCalledOnce());
  expect(bell).toBeInTheDocument();
});

it('closes the center and says so on every press when the account runtime cannot load', async () => {
  const reportError = vi.fn();
  vi.stubGlobal('reportError', reportError);
  const bell = renderBell();
  await waitFor(() => expect(reportError).toHaveBeenCalledOnce());

  for (const loads of [2, 3]) {
    fireEvent.pointerDown(bell);
    fireEvent.click(bell);
    await waitFor(() => expect(reportError).toHaveBeenCalledTimes(loads));
    await waitFor(() => expect(bell).toHaveAttribute('aria-expanded', 'false'));
  }
  expect((await screen.findAllByText(translate(uiMessages, 'en', 'partUnavailable'))).length).toBeGreaterThan(0);
});
