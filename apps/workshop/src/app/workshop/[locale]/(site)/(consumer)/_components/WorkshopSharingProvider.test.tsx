/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { messages as sharingMessages } from '@daoyuan/sharing/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';

import { PackageShareButton } from './PackageShareButton';
import { WorkshopSharingProvider } from './WorkshopSharingProvider';

const auth = vi.hoisted(() => ({ status: 'authenticated' }));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ snapshot: auth }),
}));

const t = (key: keyof typeof sharingMessages.en) => translate(sharingMessages, 'en', key);
const packageId = 'dlc:daoyuan.snow';

function openShareDialog() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ToastProvider>
        <WorkshopSharingProvider>
          <PackageShareButton packageId={packageId} version="1.2.0" title="Snowfield v1.2.0" />
        </WorkshopSharingProvider>
      </ToastProvider>
    </SWRConfig>,
  );
  fireEvent.click(screen.getByRole('button', { name: t('share') }));
  return writeText;
}

describe('sharing a Workshop release', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => {
    cleanup();
    fetch.mockReset();
    vi.unstubAllGlobals();
  });

  it('creates a link that carries a signed-in visitor’s message', async () => {
    auth.status = 'authenticated';
    const url = 'https://daoyuan.example/workshop/share/abc_123';
    fetch.mockImplementation(async (path, init) => (
      path === '/api/v1/workshop-shares/visibility' && init?.method === 'HEAD'
        ? new Response(null, { status: 204 })
        : Response.json({ schemaVersion: 1, data: { url } }, { status: 201 })
    ));
    const writeText = openShareDialog();

    fireEvent.change(await screen.findByPlaceholderText(t('optionalShareMessage')), { target: { value: 'Try this' } });
    fireEvent.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    await waitFor(() => { expect(writeText).toHaveBeenCalledWith(expect.stringContaining(`](${url})`)); });
    const [, init] = fetch.mock.calls.find(([, options]) => options?.method === 'POST')!;
    expect(JSON.parse(init!.body as string)).toEqual({
      schemaVersion: 1,
      data: { kind: 'release', packageId, version: '1.2.0', message: 'Try this' },
    });
  });

  it.each([
    ['an anonymous visitor', 'unauthenticated', 204],
    ['a signed-in visitor while sharing is off', 'authenticated', 200],
  ] as const)('gives %s the release’s own address', async (_, status, visibility) => {
    auth.status = status;
    fetch.mockResolvedValue(new Response(null, { status: visibility }));
    const writeText = openShareDialog();

    expect(screen.queryByPlaceholderText(t('optionalShareMessage'))).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('shareToDiscord') }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/workshop/packages/dlc%3Adaoyuan.snow/releases/1.2.0)'));
    });
    expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(status === 'authenticated' ? ['HEAD'] : []);
  });
});
