/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/catalog/embed/protocol/messages';

import { WorkshopEmbedAccessGate } from './WorkshopEmbedAccessGate';

vi.mock('@/modules/shell/ui/useWorkshopBrowserAuth', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/shell/ui/useWorkshopBrowserAuth')>(),
  WorkshopBrowserAuthProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@/modules/access/ui', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/access/ui')>(),
  WorkshopAccessGateRefreshBridge: () => null,
}));

vi.mock('@/modules/shell/ui/WorkshopLoginAction', () => ({
  WorkshopLoginAction: ({ children }: { children: ReactNode }) => (
    <button type="button">{children}</button>
  ),
}));

const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

describe('Workshop embedded access gate', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
  });

  it('completes the shared modal handshake before offering embedded login', () => {
    const postMessage = vi.fn();
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage } as unknown as Window,
    });
    const returnTo = '/workshop/embed/packages/example/releases/1.0.0/entries/example?theme=dark';

    render(
      <WorkshopEmbedAccessGate
        state="unauthenticated"
        returnTo={returnTo}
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

  it('offers account switching without trusting an external return URL', () => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage: vi.fn() } as unknown as Window,
    });

    render(
      <WorkshopEmbedAccessGate
        state="denied"
        returnTo="https://evil.example/workshop/embed"
      />,
    );

    expect(screen.getByRole('heading', { name: "This account does not have Workshop access" }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Switch Discord account" }))
      .toBeInTheDocument();
  });

  it('presents opening login as a page without a nested modal close control', () => {
    render(<WorkshopEmbedAccessGate state="unauthenticated" returnTo="/workshop/embed/opening-presets" />);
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
      <WorkshopEmbedAccessGate
        state="unavailable"
        returnTo={returnTo}
      />,
    );

    expect(screen.getByRole('heading', {
      name: "Workshop access could not be confirmed",
    })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Try again" }))
      .toHaveAttribute('href', returnTo);
    expect(screen.queryByRole('button', { name: /Discord/u }))
      .not.toBeInTheDocument();
  });
});
