/** @vitest-environment jsdom */

import { WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import { translate } from '@daoyuan/i18n/core';
import { ToastProvider } from '@daoyuan/ui/toast';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopShellTestNavigation } from './__fixtures__/navigation';
import { Header } from './Header';
import { messages } from './messages';
import { useWorkshopBrowserAuth, WorkshopBrowserAuthProvider } from './useWorkshopBrowserAuth';

vi.mock('next/navigation', () => ({
  usePathname: () => '/workshop',
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock('./WorkshopAccountSettingsDialog', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});

function Download() {
  const { requestConsumerAuthorization } = useWorkshopBrowserAuth();
  const [outcome, setOutcome] = useState('idle');
  return (
    <>
      <button type="button" onClick={() => {
        setOutcome('waiting');
        void requestConsumerAuthorization(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID)
          .then((authorized) => { setOutcome(authorized ? 'authorized' : 'refused'); });
      }}
      >
        Download
      </button>
      <output aria-label="Download state">{outcome}</output>
    </>
  );
}

describe('account settings that do not load', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ schemaVersion: 2, data: { authenticated: false } })));
    render(
      <ToastProvider>
        <WorkshopBrowserAuthProvider>
          <Header reportingAvailable={false} navigation={workshopShellTestNavigation('/workshop')} />
          <Download />
        </WorkshopBrowserAuthProvider>
      </ToastProvider>,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('refuses the download that waited for a sign-in', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));

    await waitFor(() => expect(screen.getByRole('status', { name: 'Download state' })).toHaveTextContent('refused'));
  });

  it('says so and leaves the page usable', async () => {
    fireEvent.click(screen.getByRole('button', { name: translate(messages, 'en', 'workshopheader.settings') }));

    expect((await screen.findAllByText(translate(messages, 'en', 'workshopheader.accountSettingsUnavailable'))).length)
      .toBeGreaterThan(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });
});
