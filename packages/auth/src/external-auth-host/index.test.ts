// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVirtualTimers, type VirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  EXTERNAL_AUTH_FRAME_SOURCE,
  decodeExternalAuthHostCapability,
  decodeExternalAuthOpenFailure,
  encodeExternalAuthOpenRequest,
  workshopAuthRecoveryCodec,
} from '@daoyuan/auth/contracts';
import {
  createExternalAuthHostBridge,
  isAllowedExternalAuthStartUrl,
  isTauriTavernHost,
} from './index';

const APP_ORIGIN = 'https://daoyuan.example';
const ATTEMPT_ID = 'a'.repeat(32);
const CAPABILITY_REQUEST = {
  schemaVersion: 2,
  data: {
    source: EXTERNAL_AUTH_FRAME_SOURCE,
    type: 'request-external-auth-capability',
  },
};


/**
 * The page's window with its timers on a virtual clock: the bridge schedules
 * on the surface window it is given, so the test owns that clock.
 */
function surfaceWithVirtualTimers(): Readonly<{ surface: Window; timers: VirtualTimers }> {
  const timers = createVirtualTimers();
  const surface = new Proxy(window, {
    get(target, key) {
      if (key === 'setTimeout') return timers.port.setTimeout;
      if (key === 'clearTimeout') return timers.port.clearTimeout;
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
  return { surface, timers };
}

function startUrl(overrides?: Record<string, string>): string {
  const url = new URL('/api/auth/discord/start', APP_ORIGIN);
  const params = {
    surface: 'embed',
    mode: 'external',
    returnTo: '/embed/v52/characters/example',
    attemptId: ATTEMPT_ID,
    ...overrides,
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

function dpopStartUrl(overrides?: Record<string, string>): string {
  const url = new URL('/api/auth/discord/start', APP_ORIGIN);
  const params = {
    mode: 'dpop',
    attemptId: ATTEMPT_ID,
    ...overrides,
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

function installTauriHost(host: Window = window): void {
  Object.defineProperty(host, '__TAURITAVERN__', {
    configurable: true,
    value: { abiVersion: 1, invoke: { safeInvoke: vi.fn() } },
  });
}

function dispatchFrameMessage(frameWindow: Window, data: unknown, origin = APP_ORIGIN): void {
  window.dispatchEvent(new MessageEvent('message', {
    data,
    origin,
    source: frameWindow,
  }));
}

afterEach(() => {
  Reflect.deleteProperty(window, '__TAURITAVERN__');
  vi.restoreAllMocks();
});

describe('external Auth host bridge', () => {
  it('waits for the owning frame handshake before responding to discovery', () => {
    installTauriHost();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: window, frameWindow, appOrigin: APP_ORIGIN,
    })!;
    try {
      dispatchFrameMessage(frameWindow, CAPABILITY_REQUEST);
      expect(frameWindow.postMessage).not.toHaveBeenCalled();
      bridge.announce();
      expect(frameWindow.postMessage).toHaveBeenCalledWith(expect.anything(), APP_ORIGIN);
    } finally {
      bridge.dispose();
    }
  });

  it('reannounces its existing capability to a late frame after ready announcements finish', () => {
    installTauriHost();
    const { surface, timers } = surfaceWithVirtualTimers();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: surface,
      frameWindow,
      appOrigin: APP_ORIGIN,
    })!;
    try {
      bridge.announce();
      timers.advance(0);
      const postMessage = vi.mocked(frameWindow.postMessage);
      const originalCapability = decodeExternalAuthHostCapability(postMessage.mock.calls[0]?.[0]);
      expect(originalCapability).not.toBeNull();
      postMessage.mockClear();

      dispatchFrameMessage(frameWindow, CAPABILITY_REQUEST);

      expect(postMessage.mock.calls.map(([message]) => decodeExternalAuthHostCapability(message)))
        .toContainEqual(originalCapability);
      expect(postMessage).toHaveBeenCalledWith(expect.anything(), APP_ORIGIN);
    } finally {
      bridge.dispose();
    }
  });

  it('ignores capability requests from spoofed frames, origins, and after disposal', () => {
    installTauriHost();
    const { surface, timers } = surfaceWithVirtualTimers();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: surface,
      frameWindow,
      appOrigin: APP_ORIGIN,
    })!;
    bridge.announce();
    timers.advance(0);
    vi.mocked(frameWindow.postMessage).mockClear();

    dispatchFrameMessage({} as Window, CAPABILITY_REQUEST);
    dispatchFrameMessage(frameWindow, CAPABILITY_REQUEST, 'https://untrusted.example');
    bridge.dispose();
    dispatchFrameMessage(frameWindow, CAPABILITY_REQUEST);

    expect(frameWindow.postMessage).not.toHaveBeenCalled();
  });

  it('opens a Workshop recovery URL through the host and revokes it on disposal', () => {
    installTauriHost();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow,
      appOrigin: APP_ORIGIN,
    })!;
    bridge.announce();
    const capability = vi.mocked(frameWindow.postMessage).mock.calls
      .map(([message]) => workshopAuthRecoveryCodec.safeDecode(message))
      .find((decoded) => decoded.success);
    if (!capability?.success) throw new Error('Expected recovery capability');
    const request = workshopAuthRecoveryCodec.encode({
      source: EXTERNAL_AUTH_FRAME_SOURCE,
      type: 'open-workshop',
      bridgeId: capability.data.data.bridgeId,
      returnTo: '/workshop/configurations?tab=mine#current',
    });

    dispatchFrameMessage(frameWindow, request);
    expect(open).toHaveBeenCalledWith(
      `${APP_ORIGIN}/workshop/configurations?tab=mine#current`, '_blank',
    );
    expect(open.mock.calls[0]).toHaveLength(2);

    open.mockClear();
    dispatchFrameMessage({} as Window, request);
    dispatchFrameMessage(frameWindow, request, 'https://untrusted.example');
    dispatchFrameMessage(frameWindow, {
      ...request, data: { ...request.data, bridgeId: 'z'.repeat(32) },
    });
    for (const returnTo of [
      '//untrusted.example/workshop', '/workshop/../../api/auth/logout',
      '/workshops', '/workshop/api/auth/session', '/embed/applause',
      '/workshop/%61pi/auth/session', '/workshop/foo%2f..%2fapi/auth/session',
      'https://untrusted.example/workshop',
    ]) {
      dispatchFrameMessage(frameWindow, {
        ...request, data: { ...request.data, returnTo },
      });
    }
    dispatchFrameMessage(frameWindow, { ...request, schemaVersion: 2 });
    bridge.dispose();
    dispatchFrameMessage(frameWindow, request);
    expect(open).not.toHaveBeenCalled();
  });

  it('advertises only through the stable TauriTavern host ABI', () => {
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    expect(isTauriTavernHost(window)).toBe(false);
    expect(createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow,
      appOrigin: APP_ORIGIN,
    })).toBeUndefined();

    installTauriHost();
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow,
      appOrigin: APP_ORIGIN,
    });
    bridge?.announce();

    expect(frameWindow.postMessage).toHaveBeenCalledWith(expect.anything(), APP_ORIGIN);
    const capability = decodeExternalAuthHostCapability(
      vi.mocked(frameWindow.postMessage).mock.calls[0]?.[0],
    );
    expect(capability?.bridgeId).toMatch(/^[a-f0-9]{32}$/u);
    bridge?.dispose();
  });

  it('uses an accessible ancestor host for navigation while trusting only the direct frame channel', () => {
    const creator = document.createElement('iframe');
    document.body.append(creator);
    const surfaceWindow = creator.contentWindow!;
    const hostWindow = surfaceWindow.parent;
    installTauriHost(hostWindow);
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const hostOpen = vi.spyOn(hostWindow, 'open').mockReturnValue(null);
    const localOpen = vi.spyOn(surfaceWindow, 'open').mockReturnValue(null);
    const bridge = createExternalAuthHostBridge({ surfaceWindow, frameWindow, appOrigin: APP_ORIGIN });
    try {
      expect(bridge).toBeDefined();
      bridge!.announce();
      const capability = decodeExternalAuthHostCapability(vi.mocked(frameWindow.postMessage).mock.calls[0]?.[0])!;
      const href = dpopStartUrl();
      const data = encodeExternalAuthOpenRequest({
        source: EXTERNAL_AUTH_FRAME_SOURCE, type: 'open-external-auth', bridgeId: capability.bridgeId, href,
      });
      const send = (target: Window, source: Window, origin = APP_ORIGIN) => {
        target.dispatchEvent(new MessageEvent('message', { source, origin, data }));
      };
      send(window, frameWindow);
      send(surfaceWindow, window);
      send(surfaceWindow, frameWindow, 'https://untrusted.example');
      expect(hostOpen).not.toHaveBeenCalled();
      send(surfaceWindow, frameWindow);
      expect(hostOpen).toHaveBeenCalledExactlyOnceWith(href, '_blank');
      expect(localOpen).not.toHaveBeenCalled();
      bridge!.dispose();
      send(surfaceWindow, frameWindow);
      expect(hostOpen).toHaveBeenCalledTimes(1);
    } finally {
      bridge?.dispose();
      Reflect.deleteProperty(hostWindow, '__TAURITAVERN__');
      creator.remove();
    }
  });

  it('does not advertise when the ancestor host cannot be accessed', () => {
    const creator = document.createElement('iframe');
    document.body.append(creator);
    const surfaceWindow = creator.contentWindow!;
    const hostWindow = surfaceWindow.parent;
    installTauriHost(hostWindow);
    Object.defineProperty(surfaceWindow, 'parent', { get() { throw new DOMException('Cross-origin', 'SecurityError'); } });
    try {
      expect(createExternalAuthHostBridge({
        surfaceWindow, frameWindow: {} as Window, appOrigin: APP_ORIGIN,
      })).toBeUndefined();
    } finally {
      Reflect.deleteProperty(hostWindow, '__TAURITAVERN__');
      creator.remove();
    }
  });

  it('opens a valid server URL with a two-argument blank target call', () => {
    installTauriHost();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow,
      appOrigin: APP_ORIGIN,
    })!;
    bridge.announce();
    const capability = decodeExternalAuthHostCapability(
      vi.mocked(frameWindow.postMessage).mock.calls[0]?.[0],
    )!;
    const href = startUrl();

    dispatchFrameMessage(frameWindow, encodeExternalAuthOpenRequest({
      source: EXTERNAL_AUTH_FRAME_SOURCE,
      type: 'open-external-auth',
      bridgeId: capability.bridgeId,
      href,
    }));

    expect(open).toHaveBeenCalledWith(href, '_blank');
    expect(open.mock.calls[0]).toHaveLength(2);
    bridge.dispose();
  });

  it('keeps a host opener failure in the local console without throwing into the message loop', () => {
    installTauriHost();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const denied = new DOMException('Popup blocked', 'NotAllowedError');
    vi.spyOn(window, 'open').mockImplementation(() => { throw denied; });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow,
      appOrigin: APP_ORIGIN,
    })!;
    bridge.announce();
    const capability = decodeExternalAuthHostCapability(
      vi.mocked(frameWindow.postMessage).mock.calls[0]?.[0],
    )!;

    expect(() => dispatchFrameMessage(frameWindow, encodeExternalAuthOpenRequest({
      source: EXTERNAL_AUTH_FRAME_SOURCE,
      type: 'open-external-auth',
      bridgeId: capability.bridgeId,
      href: startUrl(),
    }))).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('external Auth URL'), denied);
    // The frame learns only that the opener failed, not the host's reason.
    const reply = vi.mocked(frameWindow.postMessage).mock.calls.at(-1);
    expect(reply?.[1]).toBe(APP_ORIGIN);
    expect(decodeExternalAuthOpenFailure(reply?.[0])).toEqual({
      source: 'daoyuan-auth-host',
      type: 'external-auth-open-failed',
      bridgeId: capability.bridgeId,
    });
    expect(JSON.stringify(reply?.[0])).not.toContain('Popup blocked');
    bridge.dispose();
  });

  it('sends no failure when the opener returns, even without a window', () => {
    installTauriHost();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    // TauriTavern hands the URL to the system browser and may return null.
    vi.spyOn(window, 'open').mockReturnValue(null);
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow,
      appOrigin: APP_ORIGIN,
    })!;
    bridge.announce();
    const capability = decodeExternalAuthHostCapability(
      vi.mocked(frameWindow.postMessage).mock.calls[0]?.[0],
    )!;
    const before = vi.mocked(frameWindow.postMessage).mock.calls.length;

    dispatchFrameMessage(frameWindow, encodeExternalAuthOpenRequest({
      source: EXTERNAL_AUTH_FRAME_SOURCE,
      type: 'open-external-auth',
      bridgeId: capability.bridgeId,
      href: startUrl(),
    }));

    expect(vi.mocked(frameWindow.postMessage).mock.calls.slice(before)
      .some(([message]) => decodeExternalAuthOpenFailure(message) !== null)).toBe(false);
    bridge.dispose();
  });

  it('rejects spoofed frames, origins, bridge IDs, and broadened URLs', () => {
    installTauriHost();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const navigator = { openExternalAuth: vi.fn() };
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow,
      appOrigin: APP_ORIGIN,
      navigator,
    })!;
    bridge.announce();
    const capability = decodeExternalAuthHostCapability(
      vi.mocked(frameWindow.postMessage).mock.calls[0]?.[0],
    )!;
    const message = (href: string, bridgeId = capability.bridgeId) => (
      encodeExternalAuthOpenRequest({
        source: EXTERNAL_AUTH_FRAME_SOURCE,
        type: 'open-external-auth',
        bridgeId,
        href,
      })
    );

    dispatchFrameMessage({} as Window, message(startUrl()));
    dispatchFrameMessage(frameWindow, message(startUrl()), 'https://evil.example');
    dispatchFrameMessage(frameWindow, message(startUrl(), 'b'.repeat(32)));
    dispatchFrameMessage(frameWindow, message(startUrl().replace(APP_ORIGIN, 'https://evil.example')));
    dispatchFrameMessage(frameWindow, message(`${startUrl()}&extra=1`));
    dispatchFrameMessage(frameWindow, message(startUrl({ mode: 'popup' })));
    dispatchFrameMessage(frameWindow, message(startUrl({ returnTo: '/v52' })));

    expect(navigator.openExternalAuth).not.toHaveBeenCalled();

    const href = startUrl();
    dispatchFrameMessage(frameWindow, message(href));
    expect(navigator.openExternalAuth).toHaveBeenCalledExactlyOnceWith(href);
    bridge.dispose();
  });
});

describe('external Auth start URL policy', () => {
  it('accepts only one exact external embed query', () => {
    expect(isAllowedExternalAuthStartUrl(startUrl(), APP_ORIGIN)).toBe(true);
    expect(isAllowedExternalAuthStartUrl(`${startUrl()}#fragment`, APP_ORIGIN)).toBe(false);
    expect(isAllowedExternalAuthStartUrl(startUrl({ attemptId: 'short' }), APP_ORIGIN)).toBe(false);
    const duplicated = new URL(startUrl());
    duplicated.searchParams.append('attemptId', ATTEMPT_ID);
    expect(isAllowedExternalAuthStartUrl(duplicated.toString(), APP_ORIGIN)).toBe(false);
    expect(isAllowedExternalAuthStartUrl(
      `${startUrl()}&legalVersion=${DAOYUAN_WIKI_LEGAL_VERSION}`,
      APP_ORIGIN,
    )).toBe(false);
  });

  it('accepts only the bound DPoP attempt locator without client policy fields', () => {
    expect(isAllowedExternalAuthStartUrl(dpopStartUrl(), APP_ORIGIN)).toBe(true);
    expect(isAllowedExternalAuthStartUrl(
      `${dpopStartUrl()}&consumerPolicyId=wiki.applause.v1`,
      APP_ORIGIN,
    )).toBe(false);
    expect(isAllowedExternalAuthStartUrl(
      `${dpopStartUrl()}&scope=applause%3Awrite`,
      APP_ORIGIN,
    )).toBe(false);
    expect(isAllowedExternalAuthStartUrl(dpopStartUrl({ attemptId: 'short' }), APP_ORIGIN))
      .toBe(false);
    expect(isAllowedExternalAuthStartUrl(`${dpopStartUrl()}#fragment`, APP_ORIGIN))
      .toBe(false);
    expect(isAllowedExternalAuthStartUrl(
      `${dpopStartUrl()}&legalVersion=${DAOYUAN_WIKI_LEGAL_VERSION}`,
      APP_ORIGIN,
    )).toBe(false);
  });
});
