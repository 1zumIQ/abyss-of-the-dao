/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { encodeDpopTokenExchangeError } from '@daoyuan/auth/contracts';
import {
  encodeOpeningDirectoryBridgeMessage,
  openingDirectoryBridgeMessageSchemaV1,
  openingDirectoryHttpErrorCodec,
  type OpeningDirectoryBridgeMessageV1,
  type OpeningDirectoryErrorCode,
} from '@daoyuan/domain/opening/bridge';
import { OPENING_DIRECTORY_MAX_BYTES } from '@daoyuan/domain/opening/directory';

import { fetchOpeningDirectory, installOpeningDirectoryBridge, OpeningDirectoryBridgeError } from './opening-directory-bridge';

const parentOrigin = 'https://tavern.example';
const directoryBytes = JSON.stringify({ schemaVersion: 1, data: { sources: [], presets: [], atoms: {} } });
const disposals: Array<() => void> = [];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function settle() { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }

function loadMessage() {
  return { type: 'load' as const, nonce: crypto.randomUUID(), requestId: crypto.randomUUID() };
}

function createHarness(load?: (signal: AbortSignal) => Promise<string>, accessError?: OpeningDirectoryErrorCode, observeNavigation = false) {
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const actual = iframe.contentWindow!;
  const messages: Array<{ data: OpeningDirectoryBridgeMessageV1['data']; origin: string }> = [];
  vi.spyOn(actual.parent, 'postMessage').mockImplementation((wire, origin) => {
    messages.push({ data: openingDirectoryBridgeMessageSchemaV1.parse(wire).data, origin: String(origin) });
  });
  const reload = vi.fn();
  // jsdom does not implement navigation and makes Location.reload non-configurable.
  // Keep real iframe events/source identities; adapt only that browser API.
  const frame = observeNavigation ? {
    parent: actual.parent,
    location: { reload },
    addEventListener: actual.addEventListener.bind(actual),
    removeEventListener: actual.removeEventListener.bind(actual),
  } as unknown as Window : actual;
  const dispose = installOpeningDirectoryBridge(frame, load, accessError, { runner: clock.runner });
  disposals.push(dispose);
  function send(data: OpeningDirectoryBridgeMessageV1['data'], origin = parentOrigin, source: MessageEventSource | null = actual.parent) {
    actual.dispatchEvent(new MessageEvent('message', { data: encodeOpeningDirectoryBridgeMessage(data), origin, source }));
  }
  return { iframe, frame, actual, messages, send, dispose, reload };
}

/** The virtual clock the bridge's read deadline runs on. */
let clock: TestRunner;

beforeEach(() => { clock = makeTestRunner(); });
afterEach(async () => {
  for (const dispose of disposals.splice(0)) dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await clock.dispose();
});

describe('Opening directory iframe bridge', () => {
  it('announces only readiness, then coalesces duplicate loads before and after completion', async () => {
    const response = deferred<string>();
    const load = vi.fn(() => response.promise);
    const harness = createHarness(load);
    expect(harness.messages).toEqual([{ data: { type: 'ready' }, origin: '*' }]);
    const request = loadMessage();
    harness.send(request); harness.send(request);
    expect(load).toHaveBeenCalledTimes(1);
    response.resolve(directoryBytes); await settle();
    expect(harness.messages.at(-1)).toEqual({ data: { ...request, type: 'result', directoryBytes }, origin: parentOrigin });
    harness.send(request); await settle();
    expect(load).toHaveBeenCalledTimes(1);
    expect(harness.messages).toHaveLength(2);
    expect(clock.pendingSleeps()).toBe(0);
  });

  it('binds the parent source and first accepted origin while preserving correlation in responses', async () => {
    const load = vi.fn(async () => directoryBytes);
    const harness = createHarness(load);
    const foreign = document.createElement('iframe'); document.body.append(foreign);
    harness.send(loadMessage(), parentOrigin, foreign.contentWindow);
    harness.send(loadMessage(), 'null');
    harness.send(loadMessage(), `${parentOrigin}/path`);
    expect(load).not.toHaveBeenCalled();
    const accepted = loadMessage();
    harness.send(accepted); await settle();
    harness.send(loadMessage(), 'https://elsewhere.example');
    harness.send({ type: 'ready' });
    expect(load).toHaveBeenCalledTimes(1);
    expect(harness.messages.at(-1)).toEqual({ data: { ...accepted, type: 'result', directoryBytes }, origin: parentOrigin });
  });

  it('cancels the old read when a new request arrives and never publishes its late response', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const signals: AbortSignal[] = [];
    const load = vi.fn((signal: AbortSignal) => { signals.push(signal); return signals.length === 1 ? first.promise : second.promise; });
    const harness = createHarness(load);
    const oldRequest = loadMessage();
    const newRequest = loadMessage();
    harness.send(oldRequest); harness.send(newRequest);
    expect(signals[0]?.aborted).toBe(true);
    first.resolve('stale'); await settle();
    expect(harness.messages).toHaveLength(1);
    second.resolve(directoryBytes); await settle();
    expect(harness.messages.at(-1)?.data).toEqual({ ...newRequest, type: 'result', directoryBytes });
    expect(clock.pendingSleeps()).toBe(0);
  });

  it('uses an existing gate to report access failure without fetching or repeatedly navigating', async () => {
    const load = vi.fn(async () => directoryBytes);
    const harness = createHarness(load, 'unauthenticated', true);
    const request = loadMessage();
    harness.send(request); harness.send(request); await settle();
    expect(load).not.toHaveBeenCalled();
    expect(harness.reload).not.toHaveBeenCalled();
    expect(harness.messages).toEqual([
      { data: { type: 'ready' }, origin: '*' },
      { data: { ...request, type: 'error', code: 'unauthenticated', reason: 'access-gate' }, origin: parentOrigin },
    ]);
    expect(clock.pendingSleeps()).toBe(0);
  });

  it('keeps the current login shell after access is lost and does not retry the same request', async () => {
    const fetcher = vi.fn(async () => Response.json(openingDirectoryHttpErrorCodec.encode({ code: 'unauthenticated' }), { status: 401 }));
    vi.stubGlobal('fetch', fetcher);
    const harness = createHarness(undefined, undefined, true);
    const request = loadMessage();
    harness.send(request);
    await vi.waitFor(() => expect(harness.messages.at(-1)?.data).toEqual({ ...request, type: 'error', code: 'unauthenticated', reason: 'http-status', httpStatus: 401 }));
    expect(harness.reload).not.toHaveBeenCalled();
    harness.send(request); await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(harness.reload).not.toHaveBeenCalled();
    harness.dispose();
    const gate = installOpeningDirectoryBridge(harness.frame, undefined, 'unauthenticated', { runner: clock.runner }); disposals.push(gate);
    harness.send(loadMessage()); await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(harness.reload).not.toHaveBeenCalled();
  });

  it('returns one timeout outcome, aborts the request and ignores a late resolution', async () => {
    const pending = deferred<string>();
    let signal: AbortSignal | undefined;
    const harness = createHarness((current) => { signal = current; return pending.promise; });
    const request = loadMessage(); harness.send(request);
    await clock.advance(34_999);
    expect(signal?.aborted).toBe(false);
    await clock.advance(1);
    expect(signal?.aborted).toBe(true);
    expect(harness.messages.at(-1)?.data).toEqual({
      ...request, type: 'error', code: 'unavailable', reason: 'timeout', failureId: expect.any(String),
    });
    pending.resolve(directoryBytes); await settle();
    expect(harness.messages).toHaveLength(2);
    expect(clock.pendingSleeps()).toBe(0);
  });

  it('aborts and removes the bridge listener on unmount without posting a stale result', async () => {
    const pending = deferred<string>();
    let signal: AbortSignal | undefined;
    const harness = createHarness((current) => { signal = current; return pending.promise; });
    harness.send(loadMessage()); harness.dispose();
    expect(signal?.aborted).toBe(true);
    pending.resolve(directoryBytes); await settle();
    harness.send(loadMessage());
    await clock.advance(35_000);
    expect(harness.messages).toHaveLength(1);
    expect(clock.pendingSleeps()).toBe(0);
  });
});

describe('Opening directory HTTP boundary', () => {
  it('accepts an exact 8 MiB JSON response and uses a private, abortable same-origin request', async () => {
    const text = `"${'x'.repeat(OPENING_DIRECTORY_MAX_BYTES - 2)}"`;
    const fetcher = vi.fn(async () => new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': String(OPENING_DIRECTORY_MAX_BYTES) } }));
    vi.stubGlobal('fetch', fetcher);
    const controller = new AbortController();
    await expect(fetchOpeningDirectory(controller.signal)).resolves.toBe(text);
    expect(fetcher).toHaveBeenCalledWith('/workshop/api/registry/opening-directory', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
  });

  it('decodes UTF-8 characters split between network chunks', async () => {
    const encoded = new TextEncoder().encode('"仙缘"');
    const response = new Response(new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(encoded.slice(0, 2)); controller.enqueue(encoded.slice(2, 5)); controller.enqueue(encoded.slice(5)); controller.close();
    } }), { headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn(async () => response));
    await expect(fetchOpeningDirectory(new AbortController().signal)).resolves.toBe('"仙缘"');
  });

  it.each(['-1', 'unknown', String(OPENING_DIRECTORY_MAX_BYTES + 1)])('rejects invalid declared content length %s and cancels its body', async (length) => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ cancel }), { headers: { 'Content-Type': 'application/json', 'Content-Length': length } });
    vi.stubGlobal('fetch', vi.fn(async () => response));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toMatchObject({ code: 'invalid-directory' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('counts actual streamed bytes when content length is absent and cancels an oversized body', async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(OPENING_DIRECTORY_MAX_BYTES + 1).fill(32)); }, cancel }), { headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn(async () => response));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toMatchObject({ code: 'invalid-directory' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it.each([
    { label: 'malformed', bytes: [0xc3, 0x28] },
    { label: 'truncated', bytes: [0xc3] },
  ])('reports $label UTF-8 as invalid directory content', async ({ bytes }) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'application/json' } })));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toMatchObject({ code: 'invalid-directory' });
  });

  it('rejects a successful non-JSON response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>proxy</html>', { headers: { 'Content-Type': 'text/html' } })));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toBeInstanceOf(OpeningDirectoryBridgeError);
  });

  it('uses the access status when a proxy sends an HTML error page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Sign in</html>', { status: 401, headers: { 'Content-Type': 'text/html' } })));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('accepts a supported error envelope at the exact 4 KiB error body boundary', async () => {
    const envelope = openingDirectoryHttpErrorCodec.encode({ code: 'forbidden' });
    const overhead = JSON.stringify({ ...envelope, padding: '' }).length;
    const body = JSON.stringify({ ...envelope, padding: 'x'.repeat(4096 - overhead) });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 503, headers: { 'Content-Type': 'application/json', 'Content-Length': '4096' } })));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('cancels an oversized declared error body and keeps the HTTP access error', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 401, headers: { 'Content-Length': '4097' } })));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  // Production serves this read publicly, so a 403 without a structured denial
  // came from a proxy or edge: switching accounts cannot recover it.
  it.each([
    { label: 'an HTML proxy page', response: () => new Response('<html>403 Forbidden</html>', { status: 403, headers: { 'Content-Type': 'text/html' } }) },
    { label: 'an empty body', response: () => new Response(null, { status: 403 }) },
    { label: 'an unsupported error envelope', response: () => Response.json({ schemaVersion: 1, data: { code: 'unknown' } }, { status: 403 }) },
    { label: 'another credential exchange error', response: () => Response.json(encodeDpopTokenExchangeError({ error: 'rate-limited' }), { status: 403 }) },
  ])('reports a 403 with $label as unavailable and keeps its HTTP status', async ({ response }) => {
    vi.stubGlobal('fetch', vi.fn(async () => response()));
    const harness = createHarness();
    const request = loadMessage(); harness.send(request);
    // The parent receives readiness, then this request's one answer.
    await vi.waitFor(() => expect(harness.messages).toHaveLength(2));
    expect(harness.messages.at(-1)?.data).toEqual({ ...request, type: 'error', code: 'unavailable', reason: 'http-status', httpStatus: 403 });
  });

  it.each([
    { label: 'Workshop access denial', body: openingDirectoryHttpErrorCodec.encode({ code: 'forbidden' }) },
    { label: 'Preview consumer credential denial', body: encodeDpopTokenExchangeError({ error: 'consumer-not-authorized' }) },
  ])('keeps access recovery for a structured $label', async ({ body }) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status: 403 })));
    const harness = createHarness();
    const request = loadMessage(); harness.send(request);
    // The parent receives readiness, then this request's one answer.
    await vi.waitFor(() => expect(harness.messages).toHaveLength(2));
    expect(harness.messages.at(-1)?.data).toEqual({ ...request, type: 'error', code: 'forbidden', reason: 'http-status', httpStatus: 403 });
  });

  it('limits streamed error bodies by UTF-8 bytes and discards an over-budget error code', async () => {
    const cancel = vi.fn();
    const envelope = { ...openingDirectoryHttpErrorCodec.encode({ code: 'forbidden' }), padding: '仙'.repeat(1400) };
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode(JSON.stringify(envelope))); }, cancel });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 503, headers: { 'Content-Type': 'application/json' } })));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toMatchObject({ code: 'unavailable' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('does not classify a stream network failure as malformed directory content', async () => {
    const disconnected = new TypeError('Network stream disconnected');
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.error(disconnected); } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { headers: { 'Content-Type': 'application/json' } })));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toBe(disconnected);
  });

  it('answers a body cut off before its declared length as a transport failure, not as invalid content', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"a":', { headers: { 'Content-Type': 'application/json', 'Content-Length': '64' } })));
    const harness = createHarness();
    const request = loadMessage(); harness.send(request);
    // The parent receives readiness, then this request's one answer.
    await vi.waitFor(() => expect(harness.messages).toHaveLength(2));
    expect(harness.messages.at(-1)?.data).toEqual({
      ...request, type: 'error', code: 'unavailable', reason: 'transport', failureId: expect.any(String),
    });
  });

  it.each([
    [503, openingDirectoryHttpErrorCodec.encode({ code: 'invalid-directory' }), 'invalid-directory'],
    [401, { schemaVersion: 2, data: { code: 'forbidden' } }, 'unauthenticated'],
    [409, { code: 'unavailable' }, 'incompatible'],
    [503, { schemaVersion: 1, data: { code: 'unavailable' } }, 'unavailable'],
  ] as const)('decodes only supported error envelopes for HTTP %s', async (status, body, code) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status })));
    await expect(fetchOpeningDirectory(new AbortController().signal)).rejects.toMatchObject({ code });
  });

  it('forwards the HTTP status, server failure ID and retry delay without the response body', async () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(openingDirectoryHttpErrorCodec.encode({ code: 'unavailable' }), {
      status: 503, headers: { 'X-Workshop-Failure-Id': failureId, 'Retry-After': '30' },
    })));
    const harness = createHarness();
    const request = loadMessage(); harness.send(request);
    // The parent receives readiness, then this request's one answer.
    await vi.waitFor(() => expect(harness.messages).toHaveLength(2));
    expect(harness.messages.at(-1)?.data).toEqual({
      ...request, type: 'error', code: 'unavailable', reason: 'http-status', httpStatus: 503, failureId, retryAfterSeconds: 30,
    });
  });

  it('distinguishes a transport failure from a rejected response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const harness = createHarness();
    const request = loadMessage(); harness.send(request);
    // The parent receives readiness, then this request's one answer.
    await vi.waitFor(() => expect(harness.messages).toHaveLength(2));
    expect(harness.messages.at(-1)?.data).toEqual({
      ...request, type: 'error', code: 'unavailable', reason: 'transport', failureId: expect.any(String),
    });
  });

  it('keeps v1 error replies from older and newer peers readable', () => {
    const request = loadMessage();
    expect(openingDirectoryBridgeMessageSchemaV1.parse({ schemaVersion: 1, data: { ...request, type: 'error', code: 'forbidden' } }).data)
      .toEqual({ ...request, type: 'error', code: 'forbidden' });
    expect(openingDirectoryBridgeMessageSchemaV1.parse({ schemaVersion: 1, data: { ...request, type: 'error', code: 'unavailable', reason: 'future-reason', httpStatus: 503 } }).data)
      .toEqual({ ...request, type: 'error', code: 'unavailable', httpStatus: 503 });
  });

  it('preserves request cancellation as cancellation', async () => {
    const controller = new AbortController();
    vi.stubGlobal('fetch', vi.fn((_url, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    })));
    const response = fetchOpeningDirectory(controller.signal);
    const rejected = expect(response).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort(); await rejected;
  });
});
