import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { StrictMode } from 'react';
import {
  createApplauseHostMessage,
  decodeApplauseEmbedMessage,
  encodeApplauseHostMessage,
  type ApplauseEmbedMessage,
  type ApplauseHostMessage,
} from '@daoyuan/catalog/applause/protocol';
import {
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_QUOTA_POLICY,
  getApplausePeriodEndMs,
} from '@daoyuan/catalog/applause/domain';
import { ApplauseProvider } from '@/modules/catalog/applause/client/ApplauseProvider';
import { ApplauseStore } from '@/modules/catalog/applause/client/client-store';
import { AuthClientComposition } from '@/app/composition/AuthClientComposition';
import { ApplauseEmbedClient } from '@/modules/catalog/applause/embed';
import { ToastProvider } from '@daoyuan/ui/toast';
import {
  encodeAuthSessionResponse,
} from '@daoyuan/auth/contracts';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  __esModule: true,
  usePathname: () => '/embed/applause',
}); });

const CHANNEL_ID = 'fixture-channel-1234';
const OWNER_ID = 'fixture-owner-1234';
const owner = (revision: number) => ({ channelId: CHANNEL_ID, ownerId: OWNER_ID, revision });
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');
const originalRequestStorageAccessDescriptor = Object.getOwnPropertyDescriptor(
  document,
  'requestStorageAccess',
);
const originalIndexedDbDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'indexedDB',
);

function authenticatedSessionResponse(): Response {
  return Response.json(encodeAuthSessionResponse({
    authenticated: true,
    profile: {
      username: 'fixture',
      displayName: 'Fixture',
      avatarUrl: null,
    },
    sessionKey: 'fixture_session_key_1234',
    expiresAt: '2026-08-12T08:00:00.000Z',
  }));
}

const QUOTA_HEADER_DATE_MS = Date.parse('Fri, 10 Jul 2026 12:00:00 GMT');
const QUOTA_DAY_PERIOD_ID = '2026-07-10';
const QUOTA_RESET_SECONDS = Math.min(
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  Math.max(
    1,
    Math.ceil((getApplausePeriodEndMs('day', QUOTA_DAY_PERIOD_ID)! - QUOTA_HEADER_DATE_MS) / 1000),
  ),
);

function quotaResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      Date: 'Fri, 10 Jul 2026 12:00:00 GMT',
      RateLimit: `"${APPLAUSE_QUOTA_POLICY}";r=${APPLAUSE_DAILY_QUOTA_THRESHOLD};t=${QUOTA_RESET_SECONDS}`,
    },
  });
}

function installParent(postMessage: Mock): MessageEventSource {
  const parent = { postMessage } as unknown as Window;
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: parent,
  });
  return parent;
}

function dispatchHostMessage(data: ApplauseHostMessage, source: MessageEventSource): void {
  window.dispatchEvent(new MessageEvent('message', {
    data: encodeApplauseHostMessage(data),
    origin: 'https://fixture.example',
    source,
  }));
}

function postedEmbedMessages(postMessage: Mock): ApplauseEmbedMessage[] {
  return postMessage.mock.calls.flatMap(([value]) => {
    const decoded = decodeApplauseEmbedMessage(value);
    return decoded ? [decoded] : [];
  });
}

describe('ApplauseEmbedClient', () => {
  beforeEach(() => {
    window.location.hash = `channel=${CHANNEL_ID}`;
  });

  afterEach(() => {
    // Unmount before touching the URL: the channel subscription is a live
    // useSyncExternalStore over the hash, so clearing it while the embed is
    // still mounted would re-render the client outside act.
    cleanup();
    window.location.hash = '';
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    if (originalRequestStorageAccessDescriptor) {
      Object.defineProperty(
        document,
        'requestStorageAccess',
        originalRequestStorageAccessDescriptor,
      );
    } else {
      Reflect.deleteProperty(document, 'requestStorageAccess');
    }
    if (originalIndexedDbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', originalIndexedDbDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
    vi.restoreAllMocks();
  });

  it('publishes feedback and renders the popover after an accepted iframe gesture', async () => {
    const postMessage = vi.fn();
    const parent = installParent(postMessage);
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/session') return Promise.resolve(authenticatedSessionResponse());
      if (url === '/api/v1/characters/applause/quota') return Promise.resolve(quotaResponse());
      return new Promise<Response>(() => undefined);
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as unknown as typeof fetch);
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
      expect(postedEmbedMessages(postMessage).some((message) => message.type === 'ready'))
        .toBe(true);
    });
    postMessage.mockClear();

    const anchor = { height: 32, left: 40, top: 80, width: 32 };
    const target = { characterId: 2, label: '林若悠', version: 'v52' as const };
    act(() => {
      dispatchHostMessage(createApplauseHostMessage(owner(1), {
        type: 'gesture',
        payload: {
          anchor,
          intent: {
            kind: 'pointer-start',
            clientX: 56,
            clientY: 96,
            elapsedMs: 0,
            pointerId: 1,
            pointerType: 'mouse',
          },
          target,
        },
      }), parent);
      dispatchHostMessage(createApplauseHostMessage(owner(1), {
        type: 'gesture',
        payload: {
          anchor,
          intent: { kind: 'pointer-end', pointerId: 1 },
        },
      }), parent);
    });

    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .toBeInTheDocument();
      expect(postedEmbedMessages(postMessage).some((message) => (
        message.type === 'surface' && message.payload.surface === 'feedback'
      ))).toBe(true);
    });
    expect(postedEmbedMessages(postMessage).filter((message) => message.type === 'action'))
      .toHaveLength(1);
    expect(postedEmbedMessages(postMessage)
      .filter((message): message is Extract<ApplauseEmbedMessage, { type: 'surface' }> => (
        message.type === 'surface'
      ))
      .map((message) => message.payload.surface)).toEqual(['feedback']);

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
      expect(postedEmbedMessages(postMessage).filter((message) => message.type === 'action'))
        .toHaveLength(1);
    });
    expect(document.querySelector('[data-applause-count-popover-open="true"]'))
      .toBeInTheDocument();
    expect(postedEmbedMessages(postMessage).some((message) => (
      message.type === 'surface' && message.payload.surface === 'closed'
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
      expect(postedEmbedMessages(postMessage).some((message) => (
        message.type === 'action' && message.payload.continuous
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
    expect(postedEmbedMessages(postMessage).some((message) => (
      message.type === 'surface' && message.payload.surface === 'closed'
    ))).toBe(false);

    postMessage.mockClear();
    const backdrop = document.querySelector('[data-daoyuan-applause-backdrop]');
    expect(backdrop).toBeInTheDocument();

    fireEvent.click(backdrop as Element);
    expect(document.querySelector('[data-applause-count-popover-open="true"]'))
      .toBeInTheDocument();
    expect(postedEmbedMessages(postMessage).some((message) => (
      message.type === 'surface' && message.payload.surface === 'closed'
    ))).toBe(false);

    fireEvent.pointerDown(backdrop as Element, { button: 0, pointerId: 2 });
    await waitFor(() => {
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .not.toBeInTheDocument();
      expect(postedEmbedMessages(postMessage).some((message) => (
        message.type === 'surface' && message.payload.surface === 'closed'
      ))).toBe(true);
    });
  });

  it('tells the host that applause whose response was lost may already be counted', async () => {
    const postMessage = vi.fn();
    const parent = installParent(postMessage);
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/session') return Promise.resolve(authenticatedSessionResponse());
      if (url === '/api/v1/characters/applause/quota') return Promise.resolve(quotaResponse());
      if (url === '/api/v1/characters/applause' && init?.method === 'POST') {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return new Promise<Response>(() => undefined);
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as unknown as typeof fetch);
    const store = new ApplauseStore({
      fetch: fetchMock as unknown as typeof fetch,
      wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
      monoNow: () => performance.now(),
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
      expect(postedEmbedMessages(postMessage).some((message) => message.type === 'ready')).toBe(true);
    });

    const anchor = { height: 32, left: 40, top: 80, width: 32 };
    act(() => {
      dispatchHostMessage(createApplauseHostMessage(owner(1), {
        type: 'gesture',
        payload: {
          anchor,
          intent: { kind: 'pointer-start', clientX: 56, clientY: 96, elapsedMs: 0, pointerId: 1, pointerType: 'mouse' },
          target: { characterId: 2, label: '林若悠', version: 'v52' },
        },
      }), parent);
      dispatchHostMessage(createApplauseHostMessage(owner(1), {
        type: 'gesture',
        payload: { anchor, intent: { kind: 'pointer-end', pointerId: 1 } },
      }), parent);
    });

    await waitFor(() => {
      expect(postedEmbedMessages(postMessage).some((message) => message.type === 'action')).toBe(true);
    });
    // The host releases the interaction before the write settles; its result still names it.
    act(() => {
      dispatchHostMessage(createApplauseHostMessage(owner(1), { type: 'release' }), parent);
    });

    await waitFor(() => {
      expect(postedEmbedMessages(postMessage).filter((message) => message.type === 'error')).toEqual([
        expect.objectContaining({
          ...owner(1),
          payload: {
            code: 'applause-unconfirmed',
            message: 'Applause could not be confirmed and may not have been counted',
            retryable: false,
          },
        }),
      ]);
    }, { timeout: 4_000 });
  });

  it('sends a lost write\'s error to its own interaction, not a later one for the same character', async () => {
    const postMessage = vi.fn();
    const parent = installParent(postMessage);
    let failFirstPost: (() => void) | undefined;
    let posts = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/session') return Promise.resolve(authenticatedSessionResponse());
      if (url === '/api/v1/characters/applause/quota') return Promise.resolve(quotaResponse());
      if (url === '/api/v1/characters/applause' && init?.method === 'POST') {
        posts += 1;
        if (posts === 1) {
          return new Promise<Response>((_resolve, reject) => {
            failFirstPost = () => reject(new TypeError('Failed to fetch'));
          });
        }
      }
      return new Promise<Response>(() => undefined);
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as unknown as typeof fetch);
    const store = new ApplauseStore({
      fetch: fetchMock as unknown as typeof fetch,
      wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
      monoNow: () => performance.now(),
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
      expect(postedEmbedMessages(postMessage).some((message) => message.type === 'ready')).toBe(true);
    });
    const anchor = { height: 32, left: 40, top: 80, width: 32 };
    const press = (revision: number) => act(() => {
      dispatchHostMessage(createApplauseHostMessage(owner(revision), {
        type: 'gesture',
        payload: {
          anchor,
          intent: { kind: 'pointer-start', clientX: 56, clientY: 96, elapsedMs: 0, pointerId: revision, pointerType: 'mouse' },
          target: { characterId: 2, label: '林若悠', version: 'v52' },
        },
      }), parent);
      dispatchHostMessage(createApplauseHostMessage(owner(revision), {
        type: 'gesture',
        payload: { anchor, intent: { kind: 'pointer-end', pointerId: revision } },
      }), parent);
    });

    press(1);
    await waitFor(() => expect(failFirstPost).toBeDefined(), { timeout: 4_000 });
    // A second interaction applauds the same character while the first write is outstanding.
    press(2);
    await waitFor(() => {
      expect(postedEmbedMessages(postMessage).filter((message) => message.type === 'action')).toHaveLength(2);
    });
    act(() => failFirstPost!());

    await waitFor(() => {
      expect(postedEmbedMessages(postMessage).filter((message) => message.type === 'error')).toEqual([
        expect.objectContaining({ ...owner(1), payload: expect.objectContaining({ code: 'applause-unconfirmed' }) }),
      ]);
    });
  });

  it('uses an existing primary session for applause in a Safari third-party embed', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: new IDBFactory(),
    });
    const postMessage = vi.fn();
    const parent = installParent(postMessage);
    let storageAccessGranted = false;
    const requestStorageAccess = vi.fn().mockImplementation(async () => {
      storageAccessGranted = true;
    });
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    let fallbackSynchronized = false;
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        return Promise.resolve(
          storageAccessGranted || fallbackSynchronized
            ? authenticatedSessionResponse()
            : Response.json({ authenticated: false }),
        );
      }
      if (url === '/api/auth/embed/fallback' && init?.method === 'PUT') {
        fallbackSynchronized = true;
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (url === '/api/v1/characters/applause/quota') {
        return Promise.resolve(quotaResponse());
      }
      return new Promise<Response>(() => undefined);
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as unknown as typeof fetch);
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => undefined);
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
      expect(postedEmbedMessages(postMessage).some((message) => message.type === 'ready'))
        .toBe(true);
    });
    postMessage.mockClear();

    const anchor = { height: 32, left: 40, top: 80, width: 32 };
    const target = { characterId: 2, label: '林若悠', version: 'v52' as const };
    act(() => {
      dispatchHostMessage(createApplauseHostMessage(owner(1), {
        type: 'gesture',
        payload: {
          anchor,
          intent: {
            kind: 'pointer-start',
            clientX: 56,
            clientY: 96,
            elapsedMs: 0,
            pointerId: 1,
            pointerType: 'touch',
          },
          target,
        },
      }), parent);
    });

    const login = await screen.findByRole('button', { name: /Sign in with Discord/u });
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
    fireEvent.click(login);
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: "Sign in to applaud" })).not.toBeInTheDocument();
    });
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/fallback', expect.objectContaining({
      method: 'PUT',
      credentials: 'include',
    }));

    postMessage.mockClear();
    act(() => {
      dispatchHostMessage(createApplauseHostMessage(owner(2), {
        type: 'gesture',
        payload: {
          anchor,
          intent: {
            kind: 'pointer-start',
            clientX: 56,
            clientY: 96,
            elapsedMs: 0,
            pointerId: 2,
            pointerType: 'touch',
          },
          target,
        },
      }), parent);
      dispatchHostMessage(createApplauseHostMessage(owner(2), {
        type: 'gesture',
        payload: {
          anchor,
          intent: { kind: 'pointer-end', pointerId: 2 },
        },
      }), parent);
    });

    await waitFor(() => {
      expect(postedEmbedMessages(postMessage).filter((message) => message.type === 'action'))
        .toHaveLength(1);
    });
  });

  it('closes the shared surface when the auth prompt backdrop is touched', async () => {
    const postMessage = vi.fn();
    const parent = installParent(postMessage);
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/session') {
        return Promise.resolve(Response.json({ authenticated: false }));
      }
      return new Promise<Response>(() => undefined);
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as unknown as typeof fetch);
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
      expect(postedEmbedMessages(postMessage).some((message) => message.type === 'ready'))
        .toBe(true);
    });
    postMessage.mockClear();

    const target = { characterId: 2, label: '林若悠', version: 'v52' as const };
    act(() => {
      dispatchHostMessage(createApplauseHostMessage(owner(1), {
        type: 'gesture',
        payload: {
          anchor: { height: 32, left: 40, top: 80, width: 32 },
          intent: {
            kind: 'pointer-start',
            clientX: 56,
            clientY: 96,
            elapsedMs: 0,
            pointerId: 1,
            pointerType: 'touch',
          },
          target,
        },
      }), parent);
    });

    expect(await screen.findByRole('heading', { name: "Sign in to applaud" })).toBeInTheDocument();
    const overlay = document.querySelector('.c-dialog__overlay');
    fireEvent.pointerDown(overlay as Element);

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: "Sign in to applaud" })).not.toBeInTheDocument();
      expect(postedEmbedMessages(postMessage).some((message) => (
        message.type === 'surface' && message.payload.surface === 'closed'
      ))).toBe(true);
    });
  });
});
