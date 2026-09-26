import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  EXTERNAL_AUTH_FRAME_SOURCE,
  decodeExternalAuthHostCapability,
  encodeExternalAuthOpenRequest,
  workshopAuthRecoveryCodec,
} from '@daoyuan/auth/contracts';
import {
  createExternalAuthHostBridge,
  isAllowedExternalAuthStartUrl,
  isTauriTavernHost,
} from './external-auth-host';

const APP_ORIGIN = 'https://daoyuan.example';
const ATTEMPT_ID = 'a'.repeat(32);
const CAPABILITY_REQUEST = {
  schemaVersion: 2,
  data: {
    source: EXTERNAL_AUTH_FRAME_SOURCE,
    type: 'request-external-auth-capability',
  },
};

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

function installTauriHost(): void {
  Object.defineProperty(window, '__TAURITAVERN__', {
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
  vi.useRealTimers();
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
    vi.useFakeTimers();
    installTauriHost();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow,
      appOrigin: APP_ORIGIN,
    })!;
    try {
      bridge.announce();
      vi.runAllTimers();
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
    vi.useFakeTimers();
    installTauriHost();
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    const bridge = createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow,
      appOrigin: APP_ORIGIN,
    })!;
    bridge.announce();
    vi.runAllTimers();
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
    dispatchFrameMessage(frameWindow, message('https://evil.example/api/auth/discord/start'));
    dispatchFrameMessage(frameWindow, message(`${startUrl()}&extra=1`));
    dispatchFrameMessage(frameWindow, message(startUrl({ mode: 'popup' })));
    dispatchFrameMessage(frameWindow, message(startUrl({ returnTo: '/v52' })));

    expect(navigator.openExternalAuth).not.toHaveBeenCalled();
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
