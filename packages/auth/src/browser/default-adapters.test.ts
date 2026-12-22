import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_FAILURE_ID_HEADER,
  DAOYUAN_WIKI_LEGAL_VERSION,
  EMBED_COOKIE_PROBE_SCHEMA_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeAuthSessionResponse,
  encodeDiscordAuthStartRequest,
  encodeDpopTokenExchangeError,
  encodeEmbedCookieProbeRequest,
  encodeEmbedCookieProbeResponse,
  type DiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultBrowserAuthPorts, type DefaultBrowserAuthPortsOptions } from './default-adapters';
import type { StorageAccessResult } from './ports';
import type { AuthAdapterFailure } from './types';

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

async function probeWithResponses(...responses: Array<Response | Error>) {
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  for (const response of responses) {
    if (response instanceof Error) fetchMock.mockRejectedValueOnce(response);
    else fetchMock.mockResolvedValueOnce(response);
  }
  return createDefaultBrowserAuthPorts().http.probeEmbedCookie(
    new AbortController().signal,
  );
}

/** Reads the session to its outcome, letting each retry delay pass as soon as it starts. */
async function readSession(signal?: AbortSignal, options: DefaultBrowserAuthPortsOptions = {}) {
  const test = makeTestRunner();
  const read = createDefaultBrowserAuthPorts({ ...options, runner: test.runner }).http.readSession(signal);
  let settled = false;
  const settle = () => { settled = true; };
  void read.then(settle, settle);
  while (!settled) {
    await vi.waitFor(() => expect(settled || test.pendingSleeps() > 0).toBe(true), { interval: 1 });
    await test.advance('1 minute');
  }
  await test.dispose();
  return read;
}

describe('default embed Cookie probe HTTP adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['session', 'logout'] as const)('releases rejected %s responses without waiting for cancellation', async (operation) => {
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(new ReadableStream({ cancel }), { status: 503 }));
    const signal = new AbortController().signal;
    await expect(operation === 'session' ? readSession(signal) : createDefaultBrowserAuthPorts().http.logout(signal))
      .resolves.toMatchObject({ kind: 'failure', failure: { reason: 'server-unavailable' } });
    expect(cancel).toHaveBeenCalledTimes(fetchMock.mock.calls.length);
  });

  it('performs one issue/confirm round trip and returns only capability evidence', async () => {
    const challenge = 'a'.repeat(43);
    const result = await probeWithResponses(
      jsonResponse(encodeEmbedCookieProbeResponse({
        operation: 'issued',
        challenge,
      })),
      jsonResponse(encodeEmbedCookieProbeResponse({
        operation: 'confirmed',
        cookieRoundTrip: 'available',
      })),
    );

    expect(result).toEqual({ kind: 'success', value: 'available' });
    for (const request of [{ operation: 'issue' }, { operation: 'confirm', challenge }] as const) {
      expect(fetch).toHaveBeenCalledWith('/api/auth/embed/cookie-probe', expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify(encodeEmbedCookieProbeRequest(request)),
        signal: expect.any(AbortSignal),
      }));
    }
  });

  it('returns capability-unavailable only for a valid explicit missed round trip', async () => {
    const challenge = 'a'.repeat(43);
    const result = await probeWithResponses(
      jsonResponse(encodeEmbedCookieProbeResponse({
        operation: 'issued',
        challenge,
      })),
      jsonResponse(encodeEmbedCookieProbeResponse({
        operation: 'confirmed',
        cookieRoundTrip: 'unavailable',
      })),
    );

    expect(result).toEqual({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
  });

  it.each<readonly [string, Response | Error, AuthAdapterFailure]>([
    [
      'network rejection',
      new TypeError('offline'),
      { kind: 'retryable', stage: 'capability-probe', reason: 'network' },
    ],
    [
      'server unavailability',
      new Response(null, { status: 503 }),
      { kind: 'retryable', stage: 'capability-probe', reason: 'server-unavailable' },
    ],
    [
      'non-JSON success',
      new Response('<html>', { status: 200 }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'response-not-json' },
    ],
    [
      'invalid current schema',
      jsonResponse({
        schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION,
        data: { operation: 'issued', challenge: 'short' },
      }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'invalid-schema' },
    ],
    [
      'JSON with an overflowing number in a required field',
      new Response(`{"schemaVersion":${EMBED_COOKIE_PROBE_SCHEMA_VERSION},"data":{"operation":"issued","challenge":1e400}}`),
      { kind: 'terminal', stage: 'capability-probe', reason: 'invalid-schema' },
    ],
    [
      'unknown future schema',
      jsonResponse({
        schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION + 1,
        data: { operation: 'issued', challenge: 'a'.repeat(43) },
      }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'unsupported-schema' },
    ],
    [
      'invalid request',
      new Response(null, { status: 400 }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'invalid-request' },
    ],
    [
      'unauthorized request',
      new Response(null, { status: 401 }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'unauthorized' },
    ],
    [
      'forbidden request',
      new Response(null, { status: 403 }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'forbidden' },
    ],
    [
      'unexpected status',
      new Response(null, { status: 418 }),
      {
        kind: 'terminal',
        stage: 'capability-probe',
        reason: 'unexpected-http-status',
        status: 418,
      },
    ],
  ])('preserves %s without converting it to capability-unavailable', async (
    _label,
    response,
    failure,
  ) => {
    const result = await probeWithResponses(response);

    expect(result).toMatchObject({ kind: 'failure', failure });
    if (result.kind !== 'failure') throw new Error('Expected an adapter failure');
    if (['invalid-request', 'unauthorized', 'forbidden'].includes(failure.reason)) {
      expect(result.failure.diagnostics).toBeUndefined();
    } else {
      expect(result.failure.diagnostics?.error).toBeInstanceOf(Error);
      if (response instanceof Error) expect(result.failure.diagnostics?.error).toBe(response);
    }
  });
});

function exchangeDpopToken(signal?: AbortSignal) {
  return createDefaultBrowserAuthPorts().http.exchangeDpopToken({
    consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    grant: 'grant.payload.signature',
  }, 'proof.payload.signature', signal);
}

describe.each([
  { stage: 'session-confirmation', request: (signal?: AbortSignal) => readSession(signal) },
  { stage: 'grant-exchange', request: exchangeDpopToken },
])('$stage response body', ({ stage, request }) => {
  afterEach(() => vi.restoreAllMocks());

  it('tells an interrupted body transfer from a request without a response', async () => {
    const error = new TypeError('Failed to fetch');
    const failureId = 'd98249f0-385e-4242-a3b9-1a1f9f143c8a';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new ReadableStream({
      pull(controller) { controller.error(error); },
    }, { highWaterMark: 0 }), {
      status: 200, headers: { [AUTH_FAILURE_ID_HEADER]: failureId },
    }));

    const result = await request();
    expect(result).toMatchObject({
      kind: 'failure',
      failure: { kind: 'retryable', stage, reason: 'response-interrupted', diagnostics: { status: 200, failureId } },
    });
    expect(result.kind === 'failure' && result.failure.diagnostics?.error).toBe(error);
  });

  it('propagates caller cancellation during the body read', async () => {
    const caller = new AbortController();
    const reason = new DOMException('Cancelled', 'AbortError');
    const stream = new ReadableStream({
      pull(controller) {
        caller.abort(reason);
        controller.error(caller.signal.reason);
      },
    }, { highWaterMark: 0 });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(stream));

    await expect(request(caller.signal)).rejects.toBe(reason);
  });

  it('returns a terminal syntax error for a complete malformed JSON body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"authenticated":'));

    await expect(request()).resolves.toMatchObject({
      kind: 'failure',
      failure: {
        kind: 'terminal', stage, reason: 'response-not-json',
        diagnostics: { status: 200, error: expect.any(SyntaxError) },
      },
    });
  });
});

describe('default DPoP token exchange HTTP adapter', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reads the OAuth rate-limit error and retry delay from an HTTP 429 response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(
      encodeDpopTokenExchangeError({ error: 'rate-limited' }),
      { status: 429, headers: { 'Retry-After': '12' } },
    ));

    await expect(exchangeDpopToken()).resolves.toEqual({
      kind: 'error', error: 'rate-limited', retryAfterSeconds: 12,
    });
  });

  it('does not trust an exchange error under another status than its own', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(
      encodeDpopTokenExchangeError({ error: 'reauth-required' }), { status: 403 },
    ));

    await expect(exchangeDpopToken()).resolves.toMatchObject({
      kind: 'failure',
      failure: { kind: 'terminal', stage: 'grant-exchange', reason: 'unexpected-http-status', status: 403 },
    });
  });
});

describe('default session HTTP adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const authenticatedSession = encodeAuthSessionResponse({
    authenticated: true,
    profile: {
      username: 'developer',
      displayName: 'Developer',
      avatarUrl: null,
    },
    sessionKey: 'abcdefghijklmnop',
    expiresAt: '2026-09-01T00:00:00.000Z',
  });

  it('uses the opt-in fallback only when the default session endpoint is missing', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(jsonResponse(authenticatedSession));

    const result = await createDefaultBrowserAuthPorts({
      sessionFallbackPath: '/workshop/api/auth/session',
    }).http.readSession();

    expect(result).toEqual({ kind: 'success', value: authenticatedSession.data });
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/auth/session', expect.any(Object));
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/workshop/api/auth/session',
      expect.any(Object),
    );
  });

  describe('retries (#1411)', () => {
    let test: TestRunner;
    beforeEach(() => { test = makeTestRunner(); });
    afterEach(() => test.dispose());

    const startRead = (signal?: AbortSignal) => (
      createDefaultBrowserAuthPorts({ runner: test.runner }).http.readSession(signal)
    );

    it('answers with the session when the connection returns between attempts', async () => {
      const fetchMock = vi.spyOn(globalThis, 'fetch')
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(jsonResponse(authenticatedSession));

      const read = startRead();
      for (let retry = 0; retry < 2; retry += 1) await test.advance(await test.nextWakeUp());

      await expect(read).resolves.toEqual({ kind: 'success', value: authenticatedSession.data });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('fails with the last rejection after three retries that each wait longer', async () => {
      const last = new TypeError('Failed to fetch');
      const fetchMock = vi.spyOn(globalThis, 'fetch')
        .mockRejectedValueOnce(new TypeError('first'))
        .mockRejectedValueOnce(new TypeError('second'))
        .mockRejectedValueOnce(new TypeError('third'))
        .mockRejectedValueOnce(last);

      const read = startRead();
      const delays: number[] = [];
      for (let retry = 0; retry < 3; retry += 1) {
        const delay = await test.nextWakeUp();
        delays.push(delay);
        await test.advance(delay);
      }

      const result = await read;
      expect(result.kind === 'failure' && result.failure.diagnostics?.error).toBe(last);
      expect(result).toMatchObject({ failure: { reason: 'network', diagnostics: { attempts: 4 } } });
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(delays[1]).toBeGreaterThan(delays[0]!);
      expect(delays[2]).toBeGreaterThan(delays[1]!);
      // Every retry must end inside the ten seconds a sign-in waits for its session.
      expect(delays.reduce((total, delay) => total + delay, 0)).toBeLessThan(5_000);
    });

    it('does not repeat a read the server refused', async () => {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }));

      await expect(startRead()).resolves.toMatchObject({ kind: 'failure', failure: { reason: 'unauthorized' } });

      expect(fetchMock).toHaveBeenCalledOnce();
      expect(test.pendingSleeps()).toBe(0);
    });

    it('stops retrying when the caller cancels during a delay', async () => {
      const caller = new AbortController();
      const reason = new DOMException('Session refresh replaced', 'AbortError');
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

      const cancelled = expect(startRead(caller.signal)).rejects.toBe(reason);
      await test.nextWakeUp();
      caller.abort(reason);

      await cancelled;
      expect(test.pendingSleeps()).toBe(0);
      expect(fetchMock).toHaveBeenCalledOnce();
    });
  });

  it('correlates a rejected session read with its endpoint and page lifecycle', async () => {
    const page = new EventTarget();
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
    const rejection = new TypeError('Failed to fetch');
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    for (const pageHidden of [false, true]) {
      fetchMock.mockImplementation(async () => {
        if (pageHidden) page.dispatchEvent(new Event('pagehide'));
        throw rejection;
      });
      const result = await readSession();
      expect(result).toEqual({
        kind: 'failure',
        failure: {
          kind: 'retryable',
          stage: 'session-confirmation',
          reason: 'network',
          diagnostics: {
            error: rejection,
            request: { endpoint: '/session', elapsedMs: expect.any(Number), pageHidden },
            attempts: expect.any(Number),
          },
        },
      });
    }
  });

  it('records only the pathname of a rejected fallback read', async () => {
    const rejection = new TypeError('Failed to fetch');
    vi.spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        if (input === '/api/auth/session') return new Response(null, { status: 404 });
        throw rejection;
      });

    const result = await readSession(undefined, {
      sessionFallbackPath: '/workshop/api/auth/session?token=auth-fallback-test-sentinel#fragment',
    });

    expect(result).toMatchObject({
      kind: 'failure',
      failure: { diagnostics: { error: rejection, request: { endpoint: '/workshop/session' } } },
    });
    expect(JSON.stringify(result)).not.toContain('auth-fallback-test-sentinel');
  });

  it.each([
    ['a successful default read', () => jsonResponse(authenticatedSession)],
    ['a 401 response', () => new Response(null, { status: 401 })],
    ['a 403 response', () => new Response(null, { status: 403 })],
    ['a 503 response', () => new Response(null, { status: 503 })],
    ['an invalid successful response', () => jsonResponse({
      schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
      data: { authenticated: 'invalid' },
    })],
  ])('keeps the default endpoint for %s instead of falling back', async (_label, response) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response());

    await readSession(undefined, { sessionFallbackPath: '/workshop/api/auth/session' });

    expect(new Set(fetchMock.mock.calls.map(([input]) => input))).toEqual(new Set(['/api/auth/session']));
  });

  it.each([
    { id: 'd98249f0-385e-4242-a3b9-1a1f9f143c8a', url: '', accepted: true },
    { id: 'd98249f0-385e-4242-a3b9-1a1f9f143c8a', url: 'https://wiki.example/api/auth/session', accepted: true },
    { id: 'invalid-id', url: '', accepted: false },
    { id: '00000000-0000-4000-8000-000000000000', url: '', accepted: false },
    { id: 'd98249f0-385e-4242-a3b9-1a1f9f143c8a', url: 'https://other.example/api/auth/session', accepted: false },
  ])('accepts only a validated same-origin diagnostic ID: $id $url', async ({ id, url, accepted }) => {
    vi.stubGlobal('location', new URL('https://wiki.example/'));
    const response = new Response(null, { status: 503, headers: { [AUTH_FAILURE_ID_HEADER]: id } });
    Object.defineProperty(response, 'url', { value: url });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);

    const result = await readSession();

    expect(result).toMatchObject({ kind: 'failure', failure: { reason: 'server-unavailable' } });
    if (result.kind !== 'failure') throw new Error('Expected an HTTP failure');
    expect(result.failure.diagnostics?.failureId).toBe(accepted ? id : undefined);
  });

  it.each([
    'https://workshop.example.com/workshop/api/auth/session',
    '//workshop.example.com/workshop/api/auth/session',
    'workshop/api/auth/session',
  ])('rejects a non-same-origin fallback path: %s', (sessionFallbackPath) => {
    expect(() => createDefaultBrowserAuthPorts({ sessionFallbackPath })).toThrow(
      'sessionFallbackPath must be a same-origin absolute path',
    );
  });
});

describe('default native login navigation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const popupRequest: DiscordAuthStartRequest = {
    surface: 'embed',
    mode: 'popup',
    returnTo: '/wiki?query=角色&from=登录#详情',
    requestId: 'a'.repeat(32),
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
  };

  function formFixture(submitFailure?: Error) {
    // The stubbed window's timer task queue: the adapter defers detaching the element to one.
    const tasks: Array<() => void> = [];
    const fields: Array<{ name: string; value: string }> = [];
    const submissions: Array<{
      action: string;
      method: string;
      enctype: string;
      target: string;
      rel: string;
      fields: Array<[string, string]>;
    }> = [];
    const navigations: Array<{ href: string; target: string; rel: string }> = [];
    let connected = false;
    const form = {
      action: '', method: '', enctype: '', target: '', rel: '', hidden: false,
      appendChild(input: { name: string; value: string }) { fields.push(input); },
      remove() { connected = false; },
      submit() {
        if (submitFailure) throw submitFailure;
        if (!connected) throw new Error('Form is not connected');
        submissions.push({
          action: form.action,
          method: form.method,
          enctype: form.enctype,
          target: form.target,
          rel: form.rel,
          fields: fields.map((field) => [field.name, field.value]),
        });
      },
    };
    const link = {
      href: '', target: '', rel: '', hidden: false,
      remove() { connected = false; },
      click() {
        if (submitFailure) throw submitFailure;
        if (!connected) throw new Error('Link is not connected');
        navigations.push({ href: link.href, target: link.target, rel: link.rel });
      },
    };
    vi.stubGlobal('document', {
      createElement: (name: string) => name === 'form' ? form : name === 'a' ? link : {},
      body: { appendChild() { connected = true; } },
    });
    vi.stubGlobal('window', {
      location: { origin: 'https://wiki.example' },
      setTimeout: (task: () => void) => { tasks.push(task); },
      open: vi.fn(() => null),
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    return {
      navigation: createDefaultBrowserAuthPorts().navigation,
      submissions,
      navigations,
      isConnected: () => connected,
      fetchMock,
      runDeferredTasks() {
        for (const task of tasks.splice(0)) task();
      },
    };
  }

  it.each([
    ['popup', popupRequest, '_blank', 'opener'],
    ['redirect', { ...popupRequest, surface: 'settings', mode: 'redirect' }, '_self', ''],
  ] as const)('dispatches a native %s POST with only the current request envelope', (
    _label, request, target, rel,
  ) => {
    const fixture = formFixture();

    expect(fixture.navigation.submitLoginForm(request)).toBe(true);

    expect(fixture.submissions).toEqual([{
      action: 'https://wiki.example/api/auth/discord/start',
      method: 'post',
      enctype: 'application/x-www-form-urlencoded',
      target,
      rel,
      fields: [['request', JSON.stringify(encodeDiscordAuthStartRequest(request))]],
    }]);
    expect(fixture.fetchMock).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
    expect(fixture.isConnected()).toBe(true);
    fixture.runDeferredTasks();
    expect(fixture.isConnected()).toBe(false);
  });

  it.each(['dpop', 'external'])('dispatches a bound %s attempt as native GET navigation without an iframe request', (mode) => {
    const fixture = formFixture();
    const query = new URLSearchParams({ mode, attemptId: 'a'.repeat(32) });
    if (mode === 'external') {
      query.set('surface', 'embed');
      query.set('returnTo', '/workshop');
    }
    const href = `https://wiki.example/api/auth/discord/start?${query}`;
    expect(fixture.navigation.submitAuthAttempt(href)).toBe(true);
    expect(fixture.navigations).toEqual([{ href, target: '_blank', rel: 'noopener noreferrer' }]);
    expect(fixture.submissions).toEqual([]);
    expect(fixture.fetchMock).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
    fixture.runDeferredTasks();
    expect(fixture.isConnected()).toBe(false);
  });

  it('reports a failed attempt navigation without leaving its link attached', () => {
    const fixture = formFixture(new Error('Navigation is unavailable'));
    expect(fixture.navigation.submitAuthAttempt('https://wiki.example/api/auth/discord/start?mode=dpop')).toBe(false);
    expect(fixture.navigations).toEqual([]);
    expect(fixture.isConnected()).toBe(false);
  });

  it('reports a dispatch failure without leaving the attempted form attached', () => {
    const fixture = formFixture(new Error('Navigation is unavailable'));

    expect(fixture.navigation.submitLoginForm(popupRequest)).toBe(false);
    expect(fixture.submissions).toEqual([]);
    expect(fixture.isConnected()).toBe(false);
  });

  it('accepts another Window source without reading cross-origin location or using its realm', () => {
    const source = {
      get window() { return this; },
      get location(): never { throw new DOMException('Cross-origin', 'SecurityError'); },
      postMessage: vi.fn(),
    };
    vi.stubGlobal('window', { parent: {} });

    expect(createDefaultBrowserAuthPorts().navigation.popupSource(source)).toBe(source);
  });

  it('rejects absent, self, parent, non-Window, and inaccessible message sources', () => {
    const parent = { get window() { return this; }, postMessage: vi.fn() };
    const self = { get window() { return this; }, postMessage: vi.fn(), parent };
    vi.stubGlobal('window', self);
    const { port1, port2 } = new MessageChannel();
    const navigation = createDefaultBrowserAuthPorts().navigation;
    try {
      for (const source of [
        null, undefined, self, parent, {}, { postMessage: vi.fn() }, port1,
        { get window(): never { throw new DOMException('Detached', 'SecurityError'); } },
      ]) {
        expect(navigation.popupSource(source)).toBeNull();
      }
    } finally {
      port1.close();
      port2.close();
    }
  });
});

describe('default Storage Access adapter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('runs the continuation inside native Storage Access fulfillment before the returned promise', async () => {
    let grant: (() => void) | undefined;
    const nativeRequest = new Promise<void>((resolve) => { grant = resolve; });
    let nativeGestureActive = false;
    vi.stubGlobal('document', {
      requestStorageAccess: () => ({
        then(
          fulfilled: () => StorageAccessResult,
          rejected: (error: unknown) => StorageAccessResult,
        ) {
          return nativeRequest.then(() => {
            nativeGestureActive = true;
            try {
              return fulfilled();
            } finally {
              nativeGestureActive = false;
            }
          }, rejected);
        },
      }),
    });
    const observed: Array<{ stage: string; nativeGestureActive: boolean; result: StorageAccessResult }> = [];
    const storage = createDefaultBrowserAuthPorts().storageAccess;

    const request = storage.request((result) => {
      observed.push({ stage: 'continuation', nativeGestureActive, result });
    }).then((result) => {
      observed.push({ stage: 'returned-promise', nativeGestureActive, result });
    });
    grant?.();
    await request;

    expect(observed).toEqual([
      {
        stage: 'continuation',
        nativeGestureActive: true,
        result: { attempted: true, granted: true },
      },
      {
        stage: 'returned-promise',
        nativeGestureActive: false,
        result: { attempted: true, granted: true },
      },
    ]);
  });

  it('requests access synchronously before the returned promise can settle', async () => {
    let grant: (() => void) | undefined;
    const requestStorageAccess = vi.fn(() => new Promise<void>((resolve) => { grant = resolve; }));
    vi.stubGlobal('document', { requestStorageAccess });
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const storage = createDefaultBrowserAuthPorts().storageAccess;

    const result = storage.request();

    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    grant?.();
    await expect(result).resolves.toEqual({ attempted: true, granted: true });
    const onGranted = vi.fn();
    const existingGrant = storage.request(onGranted);
    expect(onGranted).toHaveBeenCalledWith({ attempted: false, granted: true });
    await expect(existingGrant).resolves.toEqual({ attempted: false, granted: true });
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
  });

  it('does not cache a denial, so a later explicit gesture can request access again', async () => {
    const requestStorageAccess = vi.fn()
      .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal('document', { requestStorageAccess });
    const storage = createDefaultBrowserAuthPorts().storageAccess;
    const onResult = vi.fn();

    await expect(storage.request(onResult)).resolves.toEqual({ attempted: true, granted: false });
    expect(onResult).toHaveBeenLastCalledWith({ attempted: true, granted: false });
    await expect(storage.request(onResult)).resolves.toEqual({ attempted: true, granted: true });
    expect(onResult).toHaveBeenLastCalledWith({ attempted: true, granted: true });
    expect(requestStorageAccess).toHaveBeenCalledTimes(2);
  });

  it('allows an unsupported browser to continue without a storage request', async () => {
    vi.stubGlobal('document', {});
    const onResult = vi.fn();

    const request = createDefaultBrowserAuthPorts().storageAccess.request(onResult);

    expect(onResult).toHaveBeenCalledWith({ attempted: false, granted: false });
    await expect(request).resolves.toEqual({
      attempted: false,
      granted: false,
    });
  });
});
