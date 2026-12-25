import { StrictMode, useLayoutEffect } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as Clock from 'effect/Clock';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import type { TimerHandle, TimerPort } from '@daoyuan/effect-kit/timer-port';
import { runnerTimers } from '@daoyuan/effect-kit/timers';
import { ApplauseCoreBoundary } from '@daoyuan/applause/client/core-boundary';
import { ApplauseProvider, useApplauseStore } from '@daoyuan/applause/client/provider';
import { applausePostRequestCodec } from '@daoyuan/applause/protocol';
import { decodeApplauseEmbedMessage } from '@daoyuan/applause/protocol/embed-messages';
import {
  configureDaoyuanApplauseVersionPolicy, registerDaoyuanApplauseElement,
} from '@daoyuan/applause/widget';
import { DEFAULT_VERSION_KEY, normalizeVersionKey, PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { recordRegionalAvailability } from '@daoyuan/embed/host/regional-availability';
import { ApplauseEmbedClient } from './ApplauseEmbedClient';

const appOrigin = 'https://daoyuan.mayuworld.com';
const parentOrigin = 'https://tavern.example';
const parentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent')!;

/** One virtual clock per test moves the embed's store and the widget on the page alike. */
const clock = installEffectTestClock();
const wallNow = () => clock.runner().runSync(Clock.currentTimeMillis);

/**
 * The widget's surface runtime lives on the page window for the whole file, so
 * its timers follow whichever test is running; a timer keeps the clock it was
 * set on.
 */
type SurfaceTimer = Readonly<{ timers: TimerPort; handle: TimerHandle }>;
const surfaceTimers: TimerPort = {
  now: () => runnerTimers(clock.runner()).now(),
  setTimeout: (callback, delayMs): SurfaceTimer => {
    const timers = runnerTimers(clock.runner());
    return { timers, handle: timers.setTimeout(callback, delayMs) };
  },
  clearTimeout: (timer) => {
    const { timers, handle } = timer as SurfaceTimer;
    timers.clearTimeout(handle);
  },
};

beforeAll(() => {
  configureDaoyuanApplauseVersionPolicy({ defaultVersion: DEFAULT_VERSION_KEY, normalizeVersion: normalizeVersionKey });
  registerDaoyuanApplauseElement(window, surfaceTimers);
});

beforeEach(async () => {
  await clock.advance(Date.parse('2026-07-10T12:00:00Z'));
  Object.defineProperties(HTMLElement.prototype, {
    showPopover: { configurable: true, value: vi.fn() },
    hidePopover: { configurable: true, value: vi.fn() },
  });
  recordRegionalAvailability(window, appOrigin, 'available');
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  document.body.replaceChildren();
  window.location.hash = '';
  Object.defineProperty(window, 'parent', parentDescriptor);
  Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
  Reflect.deleteProperty(HTMLElement.prototype, 'hidePopover');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function SignedInEmbed({ coreEnabled }: { coreEnabled: boolean }) {
  const store = useApplauseStore();
  useLayoutEffect(() => store.bindAuthSession('test_auth_session_key_1234'), [store]);
  return (
    <ApplauseCoreBoundary enabled={coreEnabled}>
      <ApplauseEmbedClient publishedVersionKeys={PUBLISHED_VERSION_KEYS} />
    </ApplauseCoreBoundary>
  );
}

const embed = (coreEnabled: boolean) => (
  <StrictMode>
    <clock.Provider>
      <ApplauseProvider enableLifecycle={false}><SignedInEmbed coreEnabled={coreEnabled} /></ApplauseProvider>
    </clock.Provider>
  </StrictMode>
);

/** Both endpoints are real. The simulated transport lets the host delay its ready packet. */
async function connectWidget() {
  const element = document.createElement('daoyuan-applause');
  element.setAttribute('character-id', '2');
  document.body.append(element);
  const button = element.shadowRoot!.querySelector('button')!;
  const frame = await vi.waitFor(
    () => document.querySelector('[data-daoyuan-applause-runtime]')!.shadowRoot!.querySelector('iframe')!,
    { interval: 1 },
  );
  window.location.hash = new URL(frame.src).hash;
  const channelId = new URLSearchParams(window.location.hash.slice(1)).get('channel')!;
  const actions: Array<{ count: number; continuous: boolean }> = [];
  const writes: Array<{ characterId: number; delta: number }> = [];
  const ready: unknown[] = [];
  const sendToHost = (data: unknown) => window.dispatchEvent(new MessageEvent('message', {
    source: frame.contentWindow, origin: appOrigin, data,
  }));
  const parent = {
    document,
    postMessage(data: unknown) {
      const message = decodeApplauseEmbedMessage(data);
      if (message?.type === 'ready') ready.push(data);
      else sendToHost(data);
    },
  } as Window;
  Object.defineProperty(window, 'parent', { configurable: true, value: parent });
  const sendToEmbed = (data: unknown) => window.dispatchEvent(new MessageEvent('message', {
    source: parent, origin: parentOrigin, data,
  }));
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: { postMessage: sendToEmbed } });
  element.addEventListener('daoyuan-applause-action', (event) => actions.push((event as CustomEvent).detail));

  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith('/api/v1/characters/applause/quota')) return Promise.resolve(new Response(null, {
      status: 204,
      headers: { Date: new Date(wallNow()).toUTCString(), RateLimit: '"applause-day";r=15;t=14400, "applause-character-day";id=2;r=15;t=14400' },
    }));
    if (init?.method === 'POST') {
      writes.push(...applausePostRequestCodec.decode(JSON.parse(String(init.body))).data.increments);
    }
    return new Promise<Response>(() => {});
  });
  const releaseReady = () => {
    expect(ready.length).toBeGreaterThan(0);
    for (const packet of ready.splice(0)) sendToHost(packet);
  };
  return { actions, button, channelId, ready, releaseReady, sendToEmbed, writes };
}

const pointer = { button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true };

it.each([50, 500])('replays only the first completed press (%i ms) after a 630 ms handshake', async (duration) => {
  const { button, ready, releaseReady, actions, writes } = await connectWidget();
  const view = render(embed(false));
  expect(ready).toHaveLength(0);
  fireEvent.pointerDown(button, pointer);
  fireEvent.pointerMove(button, { ...pointer, clientX: 1 });
  await clock.advance(duration);
  fireEvent.pointerUp(button, pointer);
  fireEvent.pointerDown(button, pointer);
  fireEvent.pointerUp(button, pointer);
  await clock.advance(630 - duration);
  await act(async () => {
    view.rerender(embed(true));
  });
  await act(async () => { await vi.dynamicImportSettled(); });
  await act(async () => releaseReady());
  await clock.advance(1200);
  expect(actions).toMatchObject([{ count: 1, continuous: false }]);
  expect(writes).toEqual([{ characterId: 2, delta: 1 }]);
});

it.each(['pointer', 'key'])('starts a still-held %s at the first live tick without network catch-up', async (kind) => {
  const { button, releaseReady, actions, writes } = await connectWidget();
  render(embed(true));
  await act(async () => { await vi.dynamicImportSettled(); });
  if (kind === 'pointer') fireEvent.pointerDown(button, pointer);
  else fireEvent.keyDown(button, { key: 'Enter' });
  await clock.advance(630);
  expect(actions).toEqual([]);
  await act(async () => releaseReady());
  expect(actions).toMatchObject([{ count: 1, continuous: true }]);
  await clock.advance(40);
  if (kind === 'pointer') fireEvent.pointerUp(button, pointer);
  else fireEvent.keyUp(button, { key: 'Enter' });
  await clock.advance(1200);
  expect(actions).toMatchObject([{ count: 1, continuous: true }, { count: 1, continuous: true }]);
  expect(writes.reduce((sum, write) => sum + write.delta, 0)).toBe(2);
});

it('accepts a released v2 sender gesture once after the core installs', async () => {
  const { ready, channelId, sendToEmbed, writes } = await connectWidget();
  const view = render(embed(false));
  // A shipped flat v2 sender can send before our ready or include network time in a finished start.
  const host = { channelId, ownerId: 'old-sender-123456', revision: 1, version: 2, source: 'daoyuan-applause-host', type: 'gesture' };
  const anchor = { top: 0, left: 0, width: 32, height: 32 };
  const start = { ...host, payload: { anchor, intent: { kind: 'key-start', key: 'Enter', elapsedMs: 630 }, target: { characterId: 2, label: 'Applaud', version: 'v52' } } };
  const end = { ...host, payload: { anchor, intent: { kind: 'key-end', key: 'Enter' } } };
  act(() => { sendToEmbed(start); sendToEmbed(end); sendToEmbed(start); });
  await clock.advance(1200);
  expect(ready).toHaveLength(0);
  expect(writes).toEqual([]);
  view.rerender(embed(true));
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(ready).toHaveLength(1);
  await clock.advance(1200);
  expect(writes).toEqual([{ characterId: 2, delta: 1 }]);
});
