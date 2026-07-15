import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { ApplauseStore } from '../client/client-store';
import {
  createApplauseHostGestureMessage,
  type ApplauseEmbedMessage,
} from '../protocol/applause-embed-messages';
import { ApplauseProvider } from '../client/ApplauseProvider';
import { AuthClientComposition } from '@/app/composition/AuthClientComposition';
import { ApplauseEmbedClient } from './ApplauseEmbedClient';
import { ToastProvider } from '@/components/ToastProvider';
import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';

jest.mock('next/navigation', () => ({
  __esModule: true,
  usePathname: () => '/embed/applause',
}));

const CHANNEL_ID = 'fixture-channel-1234';
const OWNER_ID = 'fixture-owner-1234';
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

function authenticatedSessionResponse(): Response {
  return Response.json({
    authenticated: true,
    profile: {
      username: 'fixture',
      displayName: 'Fixture',
      avatarUrl: null,
    },
    sessionKey: 'fixture_session_key_1234',
    expiresAt: '2026-08-12T08:00:00.000Z',
  });
}

function quotaResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      Date: 'Fri, 10 Jul 2026 12:00:00 GMT',
      RateLimit: '"applause-day";r=200;t=14400',
    },
  });
}

function installParent(postMessage: jest.Mock): MessageEventSource {
  const parent = { postMessage } as unknown as Window;
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: parent,
  });
  return parent;
}

function dispatchHostMessage(data: unknown, source: MessageEventSource): void {
  window.dispatchEvent(new MessageEvent('message', {
    data,
    origin: 'https://fixture.example',
    source,
  }));
}

describe('ApplauseEmbedClient', () => {
  beforeEach(() => {
    window.location.hash = `channel=${CHANNEL_ID}`;
  });

  afterEach(() => {
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    window.location.hash = '';
    jest.restoreAllMocks();
  });

  it('publishes feedback and renders the popover after an accepted iframe gesture', async () => {
    const postMessage = jest.fn();
    const parent = installParent(postMessage);
    const fetchMock = jest.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/session') return Promise.resolve(authenticatedSessionResponse());
      if (url === '/api/v1/characters/applause/quota') return Promise.resolve(quotaResponse());
      return new Promise<Response>(() => undefined);
    });
    jest.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as unknown as typeof fetch);
    const store = new ApplauseStore({
      fetch: fetchMock as unknown as typeof fetch,
      wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
      monoNow: () => 0,
      setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
      clearTimeout: (timer) => clearTimeout(timer),
    });

    render(
      <StrictMode>
        <ToastProvider>
          <ApplauseProvider store={store} enableLifecycle={false}>
            <AuthClientComposition>
              <ApplauseEmbedClient publishedVersionKeys={PUBLISHED_VERSION_KEYS} />
            </AuthClientComposition>
          </ApplauseProvider>
        </ToastProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(postMessage.mock.calls.some(([message]) => (
        (message as ApplauseEmbedMessage).type === 'ready'
      ))).toBe(true);
    });
    postMessage.mockClear();

    const anchor = { height: 32, left: 40, top: 80, width: 32 };
    const target = { characterId: 2, label: '林若悠', version: 'v52' as const };
    act(() => {
      dispatchHostMessage(createApplauseHostGestureMessage(
        CHANNEL_ID,
        OWNER_ID,
        1,
        anchor,
        {
          kind: 'pointer-start',
          clientX: 56,
          clientY: 96,
          elapsedMs: 0,
          pointerId: 1,
          pointerType: 'mouse',
        },
        target,
      ), parent);
      dispatchHostMessage(createApplauseHostGestureMessage(
        CHANNEL_ID,
        OWNER_ID,
        1,
        anchor,
        { kind: 'pointer-end', pointerId: 1 },
      ), parent);
    });

    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toBeInTheDocument();
      expect(postMessage.mock.calls.some(([message]) => (
        (message as ApplauseEmbedMessage).type === 'surface'
        && (message as Extract<ApplauseEmbedMessage, { type: 'surface' }>).payload.surface === 'feedback'
      ))).toBe(true);
    });
    expect(postMessage.mock.calls.filter(([message]) => (
      (message as ApplauseEmbedMessage).type === 'action'
    ))).toHaveLength(1);
    expect(postMessage.mock.calls.filter(([message]) => (
      (message as ApplauseEmbedMessage).type === 'surface'
    )).map(([message]) => (
      (message as Extract<ApplauseEmbedMessage, { type: 'surface' }>).payload.surface
    ))).toEqual(['feedback']);

    postMessage.mockClear();
    const continuationTrigger = document.querySelector(
      '[data-daoyuan-applause-continuation-trigger]',
    );
    expect(continuationTrigger).toBeInTheDocument();
    expect(continuationTrigger).not.toBeDisabled();

    fireEvent.pointerDown(continuationTrigger as Element, {
      button: 0,
      clientX: 56,
      clientY: 96,
      isPrimary: true,
      pointerId: 2,
      pointerType: 'mouse',
    });
    fireEvent.pointerUp(continuationTrigger as Element, {
      button: 0,
      clientX: 56,
      clientY: 96,
      isPrimary: true,
      pointerId: 2,
      pointerType: 'mouse',
    });

    await waitFor(() => {
      expect(postMessage.mock.calls.filter(([message]) => (
        (message as ApplauseEmbedMessage).type === 'action'
      ))).toHaveLength(1);
    });
    expect(document.querySelector('[data-applause-count-popover-open="true"]'))
      .toBeInTheDocument();
    expect(postMessage.mock.calls.some(([message]) => (
      (message as ApplauseEmbedMessage).type === 'surface'
      && (message as Extract<ApplauseEmbedMessage, { type: 'surface' }>).payload.surface === 'closed'
    ))).toBe(false);

    postMessage.mockClear();
    fireEvent.pointerDown(continuationTrigger as Element, {
      button: 0,
      clientX: 56,
      clientY: 96,
      isPrimary: true,
      pointerId: 3,
      pointerType: 'mouse',
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 450));
    });
    await waitFor(() => {
      expect(postMessage.mock.calls.some(([message]) => (
        (message as ApplauseEmbedMessage).type === 'action'
        && (message as Extract<ApplauseEmbedMessage, { type: 'action' }>).payload.continuous
      ))).toBe(true);
    });
    fireEvent.pointerUp(continuationTrigger as Element, {
      button: 0,
      clientX: 56,
      clientY: 96,
      isPrimary: true,
      pointerId: 3,
      pointerType: 'mouse',
    });
    expect(document.querySelector('[data-applause-count-popover-open="true"]'))
      .toBeInTheDocument();
    expect(postMessage.mock.calls.some(([message]) => (
      (message as ApplauseEmbedMessage).type === 'surface'
      && (message as Extract<ApplauseEmbedMessage, { type: 'surface' }>).payload.surface === 'closed'
    ))).toBe(false);

    postMessage.mockClear();
    const backdrop = document.querySelector('[data-daoyuan-applause-backdrop]');
    expect(backdrop).toBeInTheDocument();

    fireEvent.click(backdrop as Element);
    expect(document.querySelector('[data-applause-count-popover-open="true"]'))
      .toBeInTheDocument();
    expect(postMessage.mock.calls.some(([message]) => (
      (message as ApplauseEmbedMessage).type === 'surface'
      && (message as Extract<ApplauseEmbedMessage, { type: 'surface' }>).payload.surface === 'closed'
    ))).toBe(false);

    fireEvent.pointerDown(backdrop as Element, { button: 0, pointerId: 2 });
    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .not.toBeInTheDocument();
      expect(postMessage.mock.calls.some(([message]) => (
        (message as ApplauseEmbedMessage).type === 'surface'
        && (message as Extract<ApplauseEmbedMessage, { type: 'surface' }>).payload.surface === 'closed'
      ))).toBe(true);
    });
  });

  it('closes the shared surface when the auth prompt backdrop is touched', async () => {
    const postMessage = jest.fn();
    const parent = installParent(postMessage);
    const fetchMock = jest.fn((input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/session') {
        return Promise.resolve(Response.json({ authenticated: false }));
      }
      return new Promise<Response>(() => undefined);
    });
    jest.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as unknown as typeof fetch);
    const store = new ApplauseStore({
      fetch: fetchMock as unknown as typeof fetch,
      wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
      monoNow: () => 0,
      setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
      clearTimeout: (timer) => clearTimeout(timer),
    });

    render(
      <ToastProvider>
        <ApplauseProvider store={store} enableLifecycle={false}>
          <AuthClientComposition>
            <ApplauseEmbedClient publishedVersionKeys={PUBLISHED_VERSION_KEYS} />
          </AuthClientComposition>
        </ApplauseProvider>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(postMessage.mock.calls.some(([message]) => (
        (message as ApplauseEmbedMessage).type === 'ready'
      ))).toBe(true);
    });
    postMessage.mockClear();

    const target = { characterId: 2, label: '林若悠', version: 'v52' as const };
    act(() => {
      dispatchHostMessage(createApplauseHostGestureMessage(
        CHANNEL_ID,
        OWNER_ID,
        1,
        { height: 32, left: 40, top: 80, width: 32 },
        {
          kind: 'pointer-start',
          clientX: 56,
          clientY: 96,
          elapsedMs: 0,
          pointerId: 1,
          pointerType: 'touch',
        },
        target,
      ), parent);
    });

    expect(await screen.findByRole('heading', { name: '登录后点赞' })).toBeInTheDocument();
    const overlay = document.querySelector('.c-auth-dialog__overlay');
    expect(overlay).not.toBeNull();
    fireEvent.pointerDown(overlay as Element);

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
      expect(postMessage.mock.calls.some(([message]) => (
        (message as ApplauseEmbedMessage).type === 'surface'
        && (message as Extract<ApplauseEmbedMessage, { type: 'surface' }>).payload.surface === 'closed'
      ))).toBe(true);
    });
  });
});
