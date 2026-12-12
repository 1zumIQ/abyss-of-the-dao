/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/embed/protocol/messages';

import { translate } from '@daoyuan/i18n/core';
import { modalMessages } from '@daoyuan/modal/messages';
import { workshopAccessMessages } from '@daoyuan/workshop-client/access-gate';

import { EmbedAccessGate } from './EmbedAccessGate';
import WorkshopEmbedAccessGatePage from '../[state]/page';

vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth')>(),
  WorkshopBrowserAuthProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@daoyuan/workshop-client/access-gate', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-client/access-gate')>(),
  AccessGateRefreshBridge: () => null,
}));

vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: ({ children }: { children: ReactNode }) => (
    <button type="button">{children}</button>
  ),
}));

const t = (key: keyof typeof workshopAccessMessages.en) => translate(workshopAccessMessages, 'en', key);
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

/** Frames the gate inside a host page that receives its messages. */
function embedInHost(postMessage = vi.fn()) {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: { postMessage } as unknown as Window,
  });
  return postMessage;
}

describe('Workshop embedded access gate', () => {
  const homeOrigin = 'https://daoyuan.example';

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
  });

  it.each([
    { environment: 'preview', switchable: true },
    { environment: 'production', switchable: false },
  ])('preserves Preview account switching in the denied embed ($environment)', async ({ environment, switchable }) => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', environment);
    vi.stubEnv('PUBLIC_SITE_ORIGIN', homeOrigin);
    const returnTo = '/workshop/embed/opening-presets';
    render(await WorkshopEmbedAccessGatePage({
      params: Promise.resolve({ state: 'denied' }), searchParams: Promise.resolve({ returnTo }),
    }));
    expect(screen.queryByRole('button', { name: t('switchAccount') }) !== null).toBe(switchable);
    expect(screen.getByRole('link', { name: t('retry') })).toHaveAttribute('href', returnTo);
    expect(screen.getByRole('link', { name: t('home') }))
      .toHaveAttribute('href', `${homeOrigin}/`);
  });

  it('completes the shared modal handshake before offering embedded login', () => {
    const postMessage = embedInHost();
    const returnTo = '/workshop/embed/packages/example/releases/1.0.0/entries/example?theme=dark';

    render(
      <EmbedAccessGate
        state="unauthenticated"
        returnTo={returnTo}
        homeOrigin={homeOrigin}
      />,
    );

    expect(screen.getByRole('heading', { name: t('entrySignInTitle') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('signIn') })).toBeInTheDocument();
    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      encodeDaoyuanEmbedMessage(createEmbedReadyMessage()),
      '*',
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      encodeDaoyuanEmbedMessage(createEmbedRouteChangeMessage(
        '/workshop/embed/packages/example/releases/1.0.0/entries/example',
      )),
      '*',
    );
  });

  it('offers retry without suggesting account switching or trusting an external return URL', () => {
    embedInHost();

    render(
      <EmbedAccessGate
        state="denied"
        returnTo="https://evil.example/workshop/embed"
        homeOrigin={homeOrigin}
      />,
    );

    expect(screen.getByRole('heading', { name: t('deniedTitle') })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('retry') })).toHaveAttribute('href', '/workshop');
    expect(screen.queryByRole('button', { name: t('signIn') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('switchAccount') })).not.toBeInTheDocument();
  });

  it('presents opening login as a page without a nested modal close control', () => {
    render(<EmbedAccessGate
      state="unauthenticated"
      returnTo="/workshop/embed/opening-presets"
      homeOrigin={homeOrigin}
    />);
    expect(screen.getByRole('main', { name: t('openingSignInTitle') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('signIn') })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: translate(modalMessages, 'en', 'closeDetails') })).not.toBeInTheDocument();
  });

  it('offers an honest retry when access providers are unavailable', () => {
    embedInHost();
    const returnTo =
      '/workshop/embed/packages/example/releases/1.0.0/entries/example?theme=dark';

    render(
      <EmbedAccessGate
        state="unavailable"
        returnTo={returnTo}
        homeOrigin={homeOrigin}
      />,
    );

    expect(screen.getByRole('heading', { name: t('unavailableTitle') })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('retry') })).toHaveAttribute('href', returnTo);
    expect(screen.queryByRole('button', { name: t('signIn') })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('home') }))
      .toHaveAttribute('href', `${homeOrigin}/`);
  });
});
