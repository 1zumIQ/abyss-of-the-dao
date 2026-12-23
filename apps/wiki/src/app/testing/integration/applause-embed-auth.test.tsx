import { applauseNoticeText } from '@daoyuan/applause/client/provider';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { translate } from '@daoyuan/i18n/core';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { IDBFactory } from 'fake-indexeddb';
import { StrictMode } from 'react';
import {
  createApplauseHostMessage,
  decodeApplauseEmbedMessage,
  encodeApplauseHostMessage,
  type ApplauseEmbedMessage,
  type ApplauseHostMessage,
} from '@daoyuan/applause/protocol';
import {
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_QUOTA_POLICY,
  getApplausePeriodEndMs,
} from '@daoyuan/applause/domain';
import { ApplauseProvider } from '@daoyuan/applause/client/provider';
import { ApplauseStore } from '@daoyuan/applause/client/store';
import { AuthClientComposition } from '@/app/composition/AuthClientComposition';
import { ApplauseEmbedClient } from '@daoyuan/applause/embed';
import { ToastProvider } from '@daoyuan/ui/toast';
import {
  encodeAuthSessionResponse,
} from '@daoyuan/auth/contracts';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { authPromptMessages } from '@/app/composition/auth-prompt-messages';
import { chromeMessages } from '@/app/composition/chrome-messages';

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  __esModule: true,
  usePathname: () => '/embed/applause',
}); });

const clock = installEffectTestClock();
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

const signInToApplaud = translate(chromeMessages, 'en', 'signInToApplaud');
const POPOVER_OPEN = '[data-applause-count-popover-open="true"]';
const ANCHOR = { height: 32, left: 40, top: 80, width: 32 };
const TARGET = { characterId: 2, label: '林若悠', version: 'v52' as const };

type FetchMock = Mock<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>;

/**
 * Mounts the applause embed under a fixture host window, with the store and the
 * page's own requests answered by `fetchMock`, and waits for the ready message.
 */
async function renderEmbed(fetchMock: FetchMock, { strict = false }: { strict?: boolean } = {}) {
  const postMessage = vi.fn();
  const parent = { postMessage } as unknown as Window;
  Object.defineProperty(window, 'parent', { configurable: true, value: parent });
  vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as unknown as typeof fetch);
  const store = new ApplauseStore({
    fetch: fetchMock as unknown as typeof fetch,
    wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
    runner: clock.runner(),
  });
  const tree = (
    <clock.Provider>
      <ToastProvider>
        <ApplauseProvider store={store} enableLifecycle={false}>
          <AuthClientComposition>
            <ApplauseEmbedClient publishedVersionKeys={PUBLISHED_VERSION_KEYS} />
          </AuthClientComposition>
        </ApplauseProvider>
      </ToastProvider>
    </clock.Provider>
  );
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  await waitFor(() => {
    expect(postedEmbedMessages(postMessage).some((message) => message.type === 'ready')).toBe(true);
  });
  return { parent, postMessage };
}

/** Answers the session and quota reads as a signed-in account; other requests stay pending. */
function signedInFetch(post?: (init?: RequestInit) => Promise<Response> | undefined): FetchMock {
  return vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/auth/session') return Promise.resolve(authenticatedSessionResponse());
    if (url === '/api/v1/characters/applause/quota') return Promise.resolve(quotaResponse());
    if (url === '/api/v1/characters/applause' && init?.method === 'POST') {
      const response = post?.(init);
      if (response) return response;
    }
    return new Promise<Response>(() => undefined);
  });
}

function hostGestureStart(
  source: MessageEventSource,
  revision: number,
  pointerType: 'mouse' | 'touch',
): void {
  dispatchHostMessage(createApplauseHostMessage(owner(revision), {
    type: 'gesture',
    payload: {
      anchor: ANCHOR,
      intent: { kind: 'pointer-start', clientX: 56, clientY: 96, elapsedMs: 0, pointerId: revision, pointerType },
      target: TARGET,
    },
  }), source);
}

function hostGestureEnd(source: MessageEventSource, revision: number): void {
  dispatchHostMessage(createApplauseHostMessage(owner(revision), {
    type: 'gesture',
    payload: { anchor: ANCHOR, intent: { kind: 'pointer-end', pointerId: revision } },
  }), source);
}

/** A complete host press: start and end of one pointer gesture. */
function hostPress(source: MessageEventSource, revision: number, pointerType: 'mouse' | 'touch' = 'mouse'): void {
  act(() => {
    hostGestureStart(source, revision, pointerType);
    hostGestureEnd(source, revision);
  });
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

function postedOfType<Type extends ApplauseEmbedMessage['type']>(postMessage: Mock, type: Type) {
  return postedEmbedMessages(postMessage)
    .filter((message): message is Extract<ApplauseEmbedMessage, { type: Type }> => message.type === type);
}

function postedSurface(postMessage: Mock, surface: string): boolean {
  return postedOfType(postMessage, 'surface').some((message) => message.payload.surface === surface);
}

function pointer(pointerId: number) {
  return { button: 0, clientX: 56, clientY: 96, isPrimary: true, pointerId, pointerType: 'mouse' };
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

  describe('after an accepted iframe gesture', () => {
    async function openFeedback() {
      const embed = await renderEmbed(signedInFetch(), { strict: true });
      embed.postMessage.mockClear();
      hostPress(embed.parent, 1);
      await waitFor(() => {
        expect(document.querySelector(POPOVER_OPEN)).toBeInTheDocument();
        expect(postedSurface(embed.postMessage, 'feedback')).toBe(true);
      });
      const continuationTrigger = document.querySelector('[data-daoyuan-applause-continuation-trigger]');
      expect(continuationTrigger).toBeInTheDocument();
      return { ...embed, continuationTrigger: continuationTrigger! };
    }

    it('publishes one action and the feedback surface', async () => {
      const { postMessage, continuationTrigger } = await openFeedback();

      expect(postedOfType(postMessage, 'action')).toHaveLength(1);
      expect(postedOfType(postMessage, 'surface').map((message) => message.payload.surface)).toEqual(['feedback']);
      expect(continuationTrigger).not.toBeDisabled();
    });

    it('applauds again from the popover trigger without closing the surface', async () => {
      const { postMessage, continuationTrigger } = await openFeedback();
      postMessage.mockClear();

      fireEvent.pointerDown(continuationTrigger, pointer(2));
      fireEvent.pointerUp(continuationTrigger, pointer(2));

      await waitFor(() => {
        expect(postedOfType(postMessage, 'action')).toHaveLength(1);
      });
      expect(document.querySelector(POPOVER_OPEN)).toBeInTheDocument();
      expect(postedSurface(postMessage, 'closed')).toBe(false);
    });

    it('starts continuous applause from a held popover trigger without closing the surface', async () => {
      const { postMessage, continuationTrigger } = await openFeedback();
      postMessage.mockClear();

      fireEvent.pointerDown(continuationTrigger, pointer(3));
      // The hold arms after 400 ms; the first continuous tick follows 40 ms later.
      await clock.advance(450);
      await waitFor(() => {
        expect(postedOfType(postMessage, 'action').some((message) => message.payload.continuous)).toBe(true);
      });
      fireEvent.pointerUp(continuationTrigger, pointer(3));

      expect(document.querySelector(POPOVER_OPEN)).toBeInTheDocument();
      expect(postedSurface(postMessage, 'closed')).toBe(false);
    });

    it('closes the popover on a backdrop pointerdown but not on its trailing click', async () => {
      const { postMessage } = await openFeedback();
      postMessage.mockClear();
      const backdrop = document.querySelector('[data-daoyuan-applause-backdrop]');
      expect(backdrop).toBeInTheDocument();

      fireEvent.click(backdrop!);
      expect(document.querySelector(POPOVER_OPEN)).toBeInTheDocument();
      expect(postedSurface(postMessage, 'closed')).toBe(false);

      fireEvent.pointerDown(backdrop!, { button: 0, pointerId: 2 });
      await waitFor(() => {
        expect(document.querySelector(POPOVER_OPEN)).not.toBeInTheDocument();
        expect(postedSurface(postMessage, 'closed')).toBe(true);
      });
    });
  });

  it('tells the host that applause whose response was lost may already be counted', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { parent, postMessage } = await renderEmbed(
      signedInFetch(() => Promise.reject(new TypeError('Failed to fetch'))),
    );

    hostPress(parent, 1);
    await waitFor(() => {
      expect(postedOfType(postMessage, 'action').length).toBeGreaterThan(0);
    });
    // The host releases the interaction before the write settles; its result still names it.
    act(() => {
      dispatchHostMessage(createApplauseHostMessage(owner(1), { type: 'release' }), parent);
    });
    // The store sends buffered applause once it has been idle for a second.
    await clock.advance(1_000);

    await waitFor(() => {
      expect(postedOfType(postMessage, 'error')).toEqual([
        expect.objectContaining({
          ...owner(1),
          payload: {
            code: 'applause-unconfirmed',
            message: applauseNoticeText({ messageKey: 'applauseUnconfirmed' }).en,
            retryable: false,
          },
        }),
      ]);
    });
  });

  it('sends a lost write\'s error to its own interaction, not a later one for the same character', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let failFirstPost: (() => void) | undefined;
    let posts = 0;
    const { parent, postMessage } = await renderEmbed(signedInFetch(() => {
      posts += 1;
      if (posts !== 1) return undefined;
      return new Promise<Response>((_resolve, reject) => {
        failFirstPost = () => reject(new TypeError('Failed to fetch'));
      });
    }));

    hostPress(parent, 1);
    await waitFor(() => {
      expect(postedOfType(postMessage, 'action')).toHaveLength(1);
    });
    // The store sends buffered applause once it has been idle for a second.
    await clock.advance(1_000);
    await waitFor(() => expect(failFirstPost).toBeDefined());
    // A second interaction applauds the same character while the first write is outstanding.
    hostPress(parent, 2);
    await waitFor(() => {
      expect(postedOfType(postMessage, 'action')).toHaveLength(2);
    });
    act(() => failFirstPost!());

    await waitFor(() => {
      expect(postedOfType(postMessage, 'error')).toEqual([
        expect.objectContaining({ ...owner(1), payload: expect.objectContaining({ code: 'applause-unconfirmed' }) }),
      ]);
    });
  });

  it('uses an existing primary session for applause in a Safari third-party embed', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: new IDBFactory(),
    });
    let storageAccessGranted = false;
    const requestStorageAccess = vi.fn().mockImplementation(async () => {
      storageAccessGranted = true;
    });
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    let fallbackSynchronized = false;
    const fetchMock: FetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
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
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => undefined);
    const { parent, postMessage } = await renderEmbed(fetchMock);
    postMessage.mockClear();

    act(() => hostGestureStart(parent, 1, 'touch'));
    const login = await screen.findByRole('button', { name: translate(authPromptMessages, 'en', 'loginDiscord') });
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
    fireEvent.click(login);
    // The embed polls for the session the sign-in left behind, first after 500 ms.
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    await clock.advance(500);
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: signInToApplaud })).not.toBeInTheDocument();
    });
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/fallback', expect.objectContaining({
      method: 'PUT',
      credentials: 'include',
    }));

    postMessage.mockClear();
    hostPress(parent, 2, 'touch');

    await waitFor(() => {
      expect(postedOfType(postMessage, 'action')).toHaveLength(1);
    });
  });

  it('closes the shared surface when the auth prompt backdrop is touched', async () => {
    const { parent, postMessage } = await renderEmbed(vi.fn((input: RequestInfo | URL) => (
      String(input) === '/api/auth/session'
        ? Promise.resolve(Response.json({ authenticated: false }))
        : new Promise<Response>(() => undefined)
    )));
    postMessage.mockClear();

    act(() => hostGestureStart(parent, 1, 'touch'));

    expect(await screen.findByRole('heading', { name: signInToApplaud })).toBeInTheDocument();
    const overlay = document.querySelector('.c-dialog__overlay');
    fireEvent.pointerDown(overlay as Element);

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: signInToApplaud })).not.toBeInTheDocument();
      expect(postedSurface(postMessage, 'closed')).toBe(true);
    });
  });
});
