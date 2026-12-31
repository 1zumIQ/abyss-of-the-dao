import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { encodeOpeningDirectoryBridgeMessage, type OpeningDirectoryBridgeMessageV1 } from '@daoyuan/domain/opening/bridge';
import { decodeExternalAuthHostCapability, encodeExternalAuthOpenRequest, EXTERNAL_AUTH_FRAME_SOURCE } from '@daoyuan/auth/contracts';
import {
  DEFAULT_REGIONAL_PROBE_TIMEOUT_MS, invalidateRegionalAvailability, readCachedRegionalAvailability,
} from '@daoyuan/embed/host/regional-availability';
import { REGIONAL_AVAILABILITY_HEADER } from '@daoyuan/embed/protocol/regional-availability';
import type { OpeningDirectoryV1 } from '@daoyuan/domain/opening/directory';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';

import { ccText, type CreatorMessageKey } from '../i18n';
import { createOpeningDirectoryClient, type OpeningDirectoryClient } from './client';

/** A directory failure is identified by its catalog key; `evidence` is the copyable fact its diagnostic message must carry. */
const directoryFailure = (key: CreatorMessageKey, evidence?: string) => (
  evidence === undefined ? { key } : { key, message: expect.stringContaining(evidence) });
const UNAVAILABLE: CreatorMessageKey = 'The preset directory is temporarily unavailable. Try again later.';
const CLOSED = directoryFailure('The preset directory reader is closed.');

const workshopOrigin = 'https://workshop.example';
const mainOrigin = 'https://daoyuan.mayuworld.com';
const clients: OpeningDirectoryClient[] = [];

const markerResponse = (state: 'available' | 'restricted') => new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: state } });
const openingDenial = {
  schemaVersion: 1,
  data: { source: 'daoyuan-embed-unavailable', type: 'region-unavailable', route: 'opening-presets' },
};

function directory(displayName = '青丘来客'): OpeningDirectoryV1 {
  return { schemaVersion: 1, data: {
    sources: [{ packageId: `mod:pub_v1_${'a'.repeat(32)}.openings`, version: '1.0.0', displayName: '仙缘合集' }],
    presets: [{ entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ac0', displayName, source: 0, scope: 'partial', values: { protagonist: { race: '狐族' } } }],
    atoms: { protagonist: [0], 'protagonist.race': [0] },
  } };
}

function createHarness(appOrigin = workshopOrigin) {
  const container = document.createElement('section');
  document.body.append(container);
  const timers = createVirtualTimers();
  const client = createOpeningDirectoryClient({ workshopOrigin: appOrigin, frameWindow: window, timers: timers.port });
  clients.push(client);
  const unmount = client.mountAccess(container);
  function currentFrame() {
    const frame = container.querySelector('iframe');
    if (!frame) throw new Error('Expected a preset access iframe');
    return frame;
  }
  const sent: Array<{ message: OpeningDirectoryBridgeMessageV1; origin: string }> = [];
  const observed = new WeakSet<Window>();

  function observe() {
    const target = currentFrame().contentWindow!;
    if (observed.has(target)) return;
    observed.add(target);
    vi.spyOn(target, 'postMessage').mockImplementation((message, origin) => {
      sent.push({ message: message as OpeningDirectoryBridgeMessageV1, origin: String(origin) });
    });
  }

  function post(data: unknown, origin = appOrigin, source: MessageEventSource | null = currentFrame().contentWindow) {
    window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
  }
  function message(data: OpeningDirectoryBridgeMessageV1['data'], origin?: string, source?: MessageEventSource | null) {
    post(encodeOpeningDirectoryBridgeMessage(data), origin, source);
  }
  /** Resolves once the regional probe has settled and the client has created its document. */
  async function frameReady() {
    if (container.querySelector('iframe')) return;
    await new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        if (!container.querySelector('iframe')) return;
        observer.disconnect();
        resolve();
      });
      observer.observe(container, { childList: true });
    });
  }
  /** Resolves once the client has sent its `count`th load request. */
  async function loadSent(count: number) {
    await vi.waitFor(() => { expect(sent.filter(({ message }) => message.data?.type === 'load')).toHaveLength(count); }, { interval: 1 });
  }
  async function ready() {
    await frameReady();
    observe();
    message({ type: 'ready' });
  }
  function latestLoad() {
    const data = sent.at(-1)?.message.data;
    if (!data || data.type !== 'load') throw new Error('Expected a load request');
    return data;
  }
  function result(value: OpeningDirectoryV1, correlation = latestLoad()) {
    message({ type: 'result', nonce: correlation.nonce, requestId: correlation.requestId, directoryBytes: JSON.stringify(value) });
  }

  return { client, timers, get iframe() { return currentFrame(); }, container, unmount, sent, post, message, frameReady, loadSent, ready, latestLoad, result };
}

beforeEach(() => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
});
afterEach(() => {
  for (const client of clients.splice(0)) client.dispose();
  invalidateRegionalAvailability(window);
  document.body.replaceChildren();
  Reflect.deleteProperty(window, '__TAURITAVERN__');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Opening directory client', () => {
  /** Every failure but an access prompt or a denied region prints its traced report line. */
  let reported: MockInstance<typeof console.error>;
  beforeEach(() => { reported = vi.spyOn(console, 'error').mockImplementation(() => undefined); });

  it('announces host navigation only after trusted directory readiness and revokes it on unmount/dispose', async () => {
    Object.defineProperty(window, '__TAURITAVERN__', {
      configurable: true, value: { abiVersion: 1, invoke: { safeInvoke: vi.fn() } },
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const harness = createHarness();
    const load = harness.client.load();
    await harness.frameReady();
    const post = vi.spyOn(harness.iframe.contentWindow!, 'postMessage');
    harness.message({ type: 'ready' }, 'https://untrusted.example');
    harness.message({ type: 'ready' }, workshopOrigin, window);
    expect(post).not.toHaveBeenCalled();
    await harness.ready();
    harness.result(directory());
    await load;
    const capability = decodeExternalAuthHostCapability(post.mock.calls[0]?.[0]);
    const data = encodeExternalAuthOpenRequest({
      source: EXTERNAL_AUTH_FRAME_SOURCE, type: 'open-external-auth',
      bridgeId: capability!.bridgeId,
      href: `${workshopOrigin}/api/auth/discord/start?mode=dpop&attemptId=${'a'.repeat(32)}`,
    });
    const source = harness.iframe.contentWindow;
    const send = () => window.dispatchEvent(new MessageEvent('message', { source, origin: workshopOrigin, data }));
    send();
    expect(open).toHaveBeenCalledExactlyOnceWith(data.data.href, '_blank');
    harness.unmount();
    send();
    expect(open).toHaveBeenCalledTimes(1);
    harness.client.mountAccess(harness.container);
    const nextLoad = harness.client.load();
    await harness.ready();
    harness.result(directory()); await nextLoad;
    const nextSource = harness.iframe.contentWindow;
    const replacement = harness.sent.map(({ message }) => decodeExternalAuthHostCapability(message)).filter(Boolean).at(-1)!;
    expect(replacement.bridgeId).not.toBe(capability!.bridgeId);
    harness.client.dispose();
    window.dispatchEvent(new MessageEvent('message', {
      source: nextSource, origin: workshopOrigin,
      data: { ...data, data: { ...data.data, bridgeId: replacement.bridgeId } },
    }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(harness.timers.pending()).toBe(0);
  });

  it('keeps one mounted bridge, merges concurrent loads and reuses an already loaded directory', async () => {
    const harness = createHarness();
    const first = harness.client.load();
    const second = harness.client.load();
    const refreshWhileLoading = harness.client.refresh();
    expect(harness.sent).toHaveLength(0);
    await harness.frameReady();
    expect(harness.iframe.title).toBe(ccText('Workshop preset access'));
    expect(harness.iframe.hidden).toBe(true);
    await harness.ready();
    expect(harness.sent).toHaveLength(1);
    expect(harness.sent[0]?.origin).toBe(workshopOrigin);
    harness.result(directory());
    await expect(first).resolves.toEqual(directory());
    await expect(second).resolves.toEqual(directory());
    await expect(refreshWhileLoading).resolves.toEqual(directory());
    await expect(harness.client.load()).resolves.toEqual(directory());
    expect(harness.sent).toHaveLength(1);
    expect(harness.container.querySelectorAll('iframe')).toHaveLength(1);
    expect(harness.client.getSnapshot().status).toBe('ready');
  });

  it('rejects forged origin, source, nonce and request identity without settling the live request', async () => {
    const harness = createHarness();
    const pending = harness.client.load();
    await harness.ready();
    const request = harness.latestLoad();
    const response = { type: 'result' as const, nonce: request.nonce, requestId: request.requestId, directoryBytes: JSON.stringify(directory('伪造目录')) };
    const otherFrame = document.createElement('iframe');
    document.body.append(otherFrame);
    harness.message(response, 'https://elsewhere.example');
    harness.message(response, workshopOrigin, otherFrame.contentWindow);
    harness.message({ ...response, nonce: '00000000-0000-4000-8000-000000000001' });
    harness.message({ ...response, requestId: '00000000-0000-4000-8000-000000000002' });
    harness.post({ schemaVersion: 2, data: { ...response, requestId: '00000000-0000-4000-8000-000000000002' } });
    harness.post({ schemaVersion: 2, data: { type: 'authentication' } });
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'loading', directory: null });
    harness.result(directory());
    await expect(pending).resolves.toEqual(directory());
    harness.message(response);
    expect(harness.client.getSnapshot().directory).toEqual(directory());
  });

  it('fails at once on an answer to its request that it cannot read', async () => {
    const harness = createHarness();
    const rejected = expect(harness.client.load()).rejects.toMatchObject({ reason: 'directory.incompatible', cause: expect.any(Error) as unknown });
    await harness.ready();
    const { nonce, requestId } = harness.latestLoad();
    harness.post({ schemaVersion: 2, data: { type: 'result', nonce, requestId, directory: {} } });
    await rejected;
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'error', error: { code: 'incompatible' } });
  });

  it.each(['json', 'reference'] as const)('retains the loaded directory when refreshed %s data fails verification', async (kind) => {
    const harness = createHarness();
    const initial = harness.client.load();
    await harness.ready(); harness.result(directory()); await initial;
    const refresh = harness.client.refresh();
    await harness.loadSent(2);
    const rejection = expect(refresh).rejects.toMatchObject(directoryFailure('Preset directory validation failed. Current content is unchanged.'));
    const request = harness.latestLoad();
    const invalid = directory('损坏目录');
    invalid.data.atoms.protagonist = [99];
    harness.message({ type: 'result', nonce: request.nonce, requestId: request.requestId, directoryBytes: kind === 'json' ? '{broken' : JSON.stringify(invalid) });
    await rejection;
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'error', directory: directory(), error: { code: 'invalid-directory' } });
    await expect(harness.client.load()).resolves.toEqual(directory());
    expect(harness.sent).toHaveLength(2);
  });

  it('uses explicit refresh to replace the directory and preserves it after a later read failure', async () => {
    const harness = createHarness();
    const initial = harness.client.load();
    await harness.ready(); harness.result(directory()); await initial;
    const refreshed = harness.client.refresh();
    await harness.loadSent(2);
    harness.result(directory('更新后的开局'));
    await expect(refreshed).resolves.toEqual(directory('更新后的开局'));
    const failed = harness.client.refresh();
    await harness.loadSent(3);
    const rejection = expect(failed).rejects.toMatchObject(directoryFailure(UNAVAILABLE));
    harness.message({ ...harness.latestLoad(), type: 'error', code: 'unavailable' });
    await rejection;
    expect(harness.client.getSnapshot().directory).toEqual(directory('更新后的开局'));
    expect(harness.sent).toHaveLength(3);
  });

  it('reveals the existing gate frame and resumes with a new nonce after login readiness', async () => {
    const harness = createHarness();
    const initial = harness.client.load();
    const rejected = expect(initial).rejects.toMatchObject(directoryFailure('Sign in to Workshop to browse presets. Current content is preserved.'));
    await harness.ready();
    const beforeLogin = harness.latestLoad();
    harness.message({ ...beforeLogin, type: 'error', code: 'unauthenticated' });
    await rejected;
    expect(harness.client.getSnapshot().status).toBe('access-required');
    expect(harness.iframe.hidden).toBe(false);
    const gate = harness.iframe;
    await harness.ready();
    expect(harness.iframe).toBe(gate);
    const afterLogin = harness.latestLoad();
    expect(afterLogin.nonce).not.toBe(beforeLogin.nonce);
    expect(afterLogin.requestId).not.toBe(beforeLogin.requestId);
    harness.result(directory('旧响应'), beforeLogin);
    expect(harness.client.getSnapshot().status).toBe('loading');
    harness.result(directory());
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'ready', directory: directory() });
    expect(harness.iframe.hidden).toBe(true);
  });

  it.each(['unavailable', 'forbidden'] as const)('reopens a fresh document after a %s reply', async (code) => {
    const harness = createHarness();
    const initial = harness.client.load().catch(() => undefined);
    await harness.ready();
    const oldFrame = harness.iframe;
    harness.message({ ...harness.latestLoad(), type: 'error', code });
    await initial;
    const reopened = harness.client.load();
    await harness.ready();
    expect(oldFrame.isConnected).toBe(false);
    expect(harness.iframe.src).toBe(`${workshopOrigin}/workshop/embed/opening-presets`);
    harness.result(directory());
    await expect(reopened).resolves.toEqual(directory());
  });

  it('reports a failed read once, under the failure ID Workshop recorded', async () => {
    const harness = createHarness();
    const loading = harness.client.load();
    await harness.ready();
    const rejected = expect(loading).rejects.toMatchObject(directoryFailure(UNAVAILABLE, 'Workshop failure ID 0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10'));
    const { nonce, requestId } = harness.latestLoad();
    harness.message({ type: 'error', nonce, requestId, code: 'unavailable', reason: 'http-status', httpStatus: 503, failureId: '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10' });
    await rejected;
    const { error } = harness.client.getSnapshot();
    expect(error).toMatchObject({ code: 'unavailable', failure: { operation: 'load-directory', outcome: 'draft-unchanged' } });
    expect(error?.failure?.diagnostic).toMatch(/HTTP 503.*Workshop failure ID 0b6f1f8e/u);
    expect(error?.failure).toMatchObject({ reason: 'directory.unavailable', failureId: '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10' });
    expect(reported).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('trace=0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10'), expect.objectContaining({ reason: 'directory.unavailable' }));
  });

  it.each([mainOrigin, workshopOrigin])('accepts only a trusted opening denial and recovers on explicit retry at %s', async (origin) => {
    const check = vi.fn(async () => markerResponse('available'));
    vi.stubGlobal('fetch', check);
    const harness = createHarness(origin);
    const denied = expect(harness.client.load()).rejects.toMatchObject({
      message: expect.stringContaining('regional denial from iframe'),
    });
    await harness.frameReady();
    const denial = openingDenial;
    harness.post(denial, 'https://elsewhere.example');
    harness.post(denial, origin, window);
    harness.post({ ...denial, data: { ...denial.data, route: 'workshop-configurations' } });
    expect(harness.client.getSnapshot().status).toBe('loading');
    const oldFrame = harness.iframe;
    harness.post(denial);
    await denied;
    expect(reported).not.toHaveBeenCalled();
    expect(oldFrame.isConnected).toBe(false);
    expect(readCachedRegionalAvailability(window, origin)).toMatchObject({ state: 'restricted', source: 'embed-denial' });
    const retry = harness.client.refresh();
    await harness.ready();
    harness.result(directory());
    await expect(retry).resolves.toEqual(directory());
    if (origin === mainOrigin) expect(check).toHaveBeenCalledTimes(2);
  });

  // The CDN marker sees the CDN request's egress; Workshop may see another one.
  it('opens the preset document when only the CDN marker is restricted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => markerResponse('restricted')));
    const harness = createHarness(mainOrigin);
    const loading = harness.client.load();
    await harness.ready();
    expect(harness.iframe.src).toBe(`${mainOrigin}/workshop/embed/opening-presets`);
    harness.result(directory());
    await expect(loading).resolves.toEqual(directory());
  });

  it('keeps a trusted denial for later loads without a document until an explicit refresh', async () => {
    const check = vi.fn(async () => markerResponse('available'));
    vi.stubGlobal('fetch', check);
    const harness = createHarness(mainOrigin);
    const denied = harness.client.load().catch(() => undefined);
    await harness.frameReady();
    harness.post(openingDenial);
    await denied;
    await expect(harness.client.load()).rejects.toMatchObject({ message: expect.stringContaining('regional denial from earlier iframe') });
    expect(harness.container.querySelector('iframe')).toBeNull();
    expect(check).toHaveBeenCalledTimes(1);
    const retry = harness.client.refresh();
    await harness.ready();
    harness.result(directory());
    await expect(retry).resolves.toEqual(directory());
  });

  it('discards a document that reports a load error before readiness', async () => {
    const harness = createHarness();
    const rejected = expect(harness.client.load()).rejects.toMatchObject(directoryFailure(UNAVAILABLE, 'bridge reason transport'));
    await harness.frameReady();
    harness.iframe.dispatchEvent(new Event('error'));
    await rejected;
    expect(harness.container.querySelector('iframe')).toBeNull();
  });

  it('keeps an older bridge reply readable with its evidence unavailable', async () => {
    const harness = createHarness();
    const loading = harness.client.load();
    await harness.ready();
    const rejected = expect(loading).rejects.toMatchObject(directoryFailure(UNAVAILABLE, 'bridge reason unavailable'));
    const { nonce, requestId } = harness.latestLoad();
    harness.message({ type: 'error', nonce, requestId, code: 'unavailable' });
    await rejected;
    // No ID came with it, so the report carries the Creator's own.
    expect(harness.client.getSnapshot().error?.failure?.failureId).toMatch(/^[a-f0-9]{32}$/u);
  });

  it.each([
    { code: 'unauthenticated', httpStatus: 401 },
    { code: 'forbidden', httpStatus: 403 },
  ] as const)('reveals the access gate without failure diagnostics for a structured $code reply', async ({ code, httpStatus }) => {
    const harness = createHarness();
    const loading = harness.client.load().catch(() => undefined);
    await harness.ready();
    const { nonce, requestId } = harness.latestLoad();
    harness.message({ type: 'error', nonce, requestId, code, reason: 'http-status', httpStatus });
    await loading;
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'access-required', error: { code } });
    expect(harness.client.getSnapshot().error?.failure).toBeUndefined();
    expect(reported).not.toHaveBeenCalled();
    expect(harness.iframe.hidden).toBe(false);
  });

  it('keeps the loaded directory and copyable HTTP 403 evidence when a proxy rejects a refresh', async () => {
    const harness = createHarness();
    const initial = harness.client.load();
    await harness.ready(); harness.result(directory()); await initial;
    const refresh = harness.client.refresh();
    await harness.loadSent(2);
    const rejected = expect(refresh).rejects.toMatchObject(directoryFailure(UNAVAILABLE, 'HTTP 403'));
    harness.message({ ...harness.latestLoad(), type: 'error', code: 'unavailable', reason: 'http-status', httpStatus: 403 });
    await rejected;
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'error', directory: directory(), error: { code: 'unavailable' } });
    expect(harness.client.getSnapshot().error?.failure?.diagnostic).toContain('HTTP 403');
  });

  it('times out an unanswered request and releases its timer', async () => {
    const harness = createHarness();
    const request = harness.client.load();
    const rejected = expect(request).rejects.toMatchObject(directoryFailure(UNAVAILABLE, 'handshake ready'));
    await harness.ready();
    harness.timers.advance(12_000);
    expect(harness.client.getSnapshot().status).toBe('loading');
    harness.timers.advance(32_999);
    expect(harness.client.getSnapshot().status).toBe('loading');
    harness.timers.advance(1);
    await rejected;
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'error', error: { code: 'unavailable' } });
    expect(harness.timers.pending()).toBe(0);
  });

  it('opens the preset document once an unanswered marker request reaches its deadline on the chosen timers', async () => {
    const marker = vi.fn<typeof fetch>(() => new Promise(() => {}));
    vi.stubGlobal('fetch', marker);
    const harness = createHarness(mainOrigin);
    const loading = harness.client.load();
    expect(marker).toHaveBeenCalledOnce();
    const signal = marker.mock.calls[0]![1]!.signal!;
    harness.timers.advance(DEFAULT_REGIONAL_PROBE_TIMEOUT_MS - 1);
    expect(signal.aborted).toBe(false);
    expect(harness.container.querySelector('iframe')).toBeNull();
    harness.timers.advance(1);
    expect(signal.aborted).toBe(true);
    await harness.ready();
    harness.result(directory());
    await expect(loading).resolves.toEqual(directory());
  });

  it('aborts the last marker request on unmount before it can navigate', async () => {
    const marker = vi.fn<typeof fetch>(() => new Promise(() => {}));
    vi.stubGlobal('fetch', marker);
    const harness = createHarness(mainOrigin);
    const rejected = expect(harness.client.load()).rejects.toMatchObject(CLOSED);
    const signal = marker.mock.calls[0]![1]!.signal!;
    harness.unmount();
    await rejected;
    expect(signal.aborted).toBe(true);
    // A creator opened afterwards probes again and navigates; by the time its
    // frame appears, the unmounted creator has handled its aborted probe.
    vi.stubGlobal('fetch', vi.fn(async () => markerResponse('available')));
    const next = createHarness(mainOrigin);
    void next.client.load().catch(() => undefined);
    await next.frameReady();
    expect(harness.container.querySelector('iframe')).toBeNull();
  });

  it('unmounts and disposes without accepting later messages or leaving pending work', async () => {
    const harness = createHarness();
    const updates = vi.fn();
    const unsubscribe = harness.client.subscribe(updates);
    const request = harness.client.load();
    const rejected = expect(request).rejects.toMatchObject(CLOSED);
    await harness.ready();
    const correlation = harness.latestLoad();
    const source = harness.iframe.contentWindow;
    unsubscribe();
    harness.unmount();
    harness.client.dispose();
    await rejected;
    expect(harness.container.querySelector('iframe')).toBeNull();
    const count = updates.mock.calls.length;
    harness.message({ ...correlation, type: 'result', directoryBytes: JSON.stringify(directory()) }, workshopOrigin, source);
    expect(updates.mock.calls).toHaveLength(count);
    expect(harness.client.getSnapshot().directory).toBeNull();
    expect(harness.timers.pending()).toBe(0);
    await expect(harness.client.load()).rejects.toMatchObject(CLOSED);
  });
});
