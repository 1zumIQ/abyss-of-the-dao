/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/content/embed/protocol/messages';

import { EmbedAccessGate } from './EmbedAccessGate';
import WorkshopEmbedAccessGatePage from '../[state]/page';

vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth')>(),
  WorkshopBrowserAuthProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@daoyuan/workshop-governance/access/ui', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-governance/access/ui')>(),
  AccessGateRefreshBridge: () => null,
}));

vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: ({ children }: { children: ReactNode }) => (
    <button type="button">{children}</button>
  ),
}));

const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

describe('Workshop embedded access gate', () => {
  const homeOrigin = 'https://daoyuan.example';

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
  });

  it.each(['preview', 'production'])('preserves Preview account switching in the denied embed (%s)', async (environment) => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', environment);
    vi.stubEnv('PUBLIC_SITE_ORIGIN', homeOrigin);
    const returnTo = '/workshop/embed/opening-presets';
    render(await WorkshopEmbedAccessGatePage({
      params: Promise.resolve({ state: 'denied' }), searchParams: Promise.resolve({ returnTo }),
    }));
    expect(screen.queryByRole('button', { name: 'Switch Discord account' }) !== null)
      .toBe(environment === 'preview');
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', returnTo);
    expect(screen.getByRole('link', { name: 'Return to home' }))
      .toHaveAttribute('href', `${homeOrigin}/`);
  });

  it('completes the shared modal handshake before offering embedded login', () => {
    const postMessage = vi.fn();
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage } as unknown as Window,
    });
    const returnTo = '/workshop/embed/packages/example/releases/1.0.0/entries/example?theme=dark';

    render(
      <EmbedAccessGate
        state="unauthenticated"
        returnTo={returnTo}
        homeOrigin={homeOrigin}
      />,
    );

    expect(screen.getByRole('heading', { name: "Sign in to view Workshop entries" }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Sign in with Discord" }))
      .toBeInTheDocument();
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
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage: vi.fn() } as unknown as Window,
    });

    render(
      <EmbedAccessGate
        state="denied"
        returnTo="https://evil.example/workshop/embed"
        homeOrigin={homeOrigin}
      />,
    );

    expect(screen.getByRole('heading', { name: /temporarily unavailable to this account/u }))
      .toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/workshop');
    expect(screen.queryByRole('button', { name: /Discord/u })).not.toBeInTheDocument();
  });

  it('presents opening login as a page without a nested modal close control', () => {
    render(<EmbedAccessGate
      state="unauthenticated"
      returnTo="/workshop/embed/opening-presets"
      homeOrigin={homeOrigin}
    />);
    expect(screen.getByRole('main', { name: "Sign in to browse opening presets" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Close details" })).not.toBeInTheDocument();
  });

  it('offers an honest retry when access providers are unavailable', () => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage: vi.fn() } as unknown as Window,
    });
    const returnTo =
      '/workshop/embed/packages/example/releases/1.0.0/entries/example?theme=dark';

    render(
      <EmbedAccessGate
        state="unavailable"
        returnTo={returnTo}
        homeOrigin={homeOrigin}
      />,
    );

    expect(screen.getByRole('heading', {
      name: 'Workshop is temporarily unavailable',
    })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Try again" }))
      .toHaveAttribute('href', returnTo);
    expect(screen.queryByRole('button', { name: /Discord/u }))
      .not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Return to home' }))
      .toHaveAttribute('href', `${homeOrigin}/`);
  });
});
