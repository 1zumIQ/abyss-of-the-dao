// @vitest-environment jsdom

import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { ToastProvider } from '@daoyuan/ui/toast';

import { NotificationBell, NotificationProvider } from './index';
import { notificationMessages } from './messages';

const chunkGone = vi.hoisted(() => new TypeError('Failed to fetch dynamically imported module'));

// What a page kept open across a deployment gets for a chunk that no longer exists.
vi.mock('./account-notifications', () => { throw chunkGone; });

afterEach(() => { vi.unstubAllGlobals(); });

it('keeps the page and reports the failure when the account runtime cannot load', async () => {
  const reportError = vi.fn();
  vi.stubGlobal('reportError', reportError);

  render(
    <ToastProvider>
      <NotificationProvider auth={{ loading: false, scope: 'login-a', onRequireLogin: () => undefined, onSessionExpired: () => undefined }}>
        <NotificationBell />
      </NotificationProvider>
    </ToastProvider>,
  );

  await waitFor(() => expect(reportError).toHaveBeenCalledOnce());
  expect(screen.getByRole('button', { name: translate(notificationMessages, 'en', 'notifications') })).toBeInTheDocument();
});
