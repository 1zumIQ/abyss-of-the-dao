import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeOpeningDirectoryBridgeMessage, type OpeningDirectoryBridgeMessageV1 } from '@daoyuan/domain/opening/bridge';
import { decodeExternalAuthHostCapability, encodeExternalAuthOpenRequest, EXTERNAL_AUTH_FRAME_SOURCE } from '@daoyuan/auth/contracts';
import type { OpeningDirectoryV1 } from '@daoyuan/domain/opening/directory';

import { ccText, type CreatorMessageKey } from '../i18n';
import { createOpeningDirectoryClient, type OpeningDirectoryClient } from './client';

/** A directory failure is identified by its catalog key; `evidence` is the copyable fact its diagnostic message must carry. */
const directoryFailure = (key: CreatorMessageKey, evidence?: string) => (
  evidence === undefined ? { key } : { key, message: expect.stringContaining(evidence) });
const UNAVAILABLE: CreatorMessageKey = 'The preset directory is temporarily unavailable. Try again later.';
const CLOSED = directoryFailure('The preset directory reader is closed.');

const workshopOrigin = 'https://workshop.example';
const clients: OpeningDirectoryClient[] = [];

function directory(displayName = '青丘来客'): OpeningDirectoryV1 {
  return { schemaVersion: 1, data: {
    sources: [{ packageId: `mod:pub_v1_${'a'.repeat(32)}.openings`, version: '1.0.0', displayName: '仙缘合集' }],
    presets: [{ entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ac0', displayName, source: 0, scope: 'partial', values: { protagonist: { race: '狐族' } } }],
    atoms: { protagonist: [0], 'protagonist.race': [0] },
  } };
}

function createHarness() {
  const container = document.createElement('section');
  document.body.append(container);
  const client = createOpeningDirectoryClient({ workshopOrigin, frameWindow: window });
  clients.push(client);
  const unmount = client.mountAccess(container);
  const iframe = container.querySelector('iframe')!;
  const sent: Array<{ message: OpeningDirectoryBridgeMessageV1; origin: string }> = [];
  const observed = new WeakSet<Window>();

  function observe() {
    const target = iframe.contentWindow!;
    if (observed.has(target)) return;
    observed.add(target);
    vi.spyOn(target, 'postMessage').mockImplementation((message, origin) => {
      sent.push({ message: message as OpeningDirectoryBridgeMessageV1, origin: String(origin) });
    });
  }

  function message(data: OpeningDirectoryBridgeMessageV1['data'], origin = workshopOrigin, source: MessageEventSource | null = iframe.contentWindow) {
    window.dispatchEvent(new MessageEvent('message', { data: encodeOpeningDirectoryBridgeMessage(data), origin, source }));
  }

  function ready() { observe(); message({ type: 'ready' }); }
  function latestLoad() {
    const data = sent.at(-1)?.message.data;
    if (!data || data.type !== 'load') throw new Error('Expected a load request');
    return data;
  }
  function result(value: OpeningDirectoryV1, correlation = latestLoad()) {
    message({ type: 'result', nonce: correlation.nonce, requestId: correlation.requestId, directoryBytes: JSON.stringify(value) });
  }

  return { client, iframe, container, unmount, sent, message, ready, latestLoad, result };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
});
afterEach(() => {
  for (const client of clients.splice(0)) client.dispose();
  document.body.replaceChildren();
  Reflect.deleteProperty(window, '__TAURITAVERN__');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Opening directory client', () => {
  it('announces host navigation only after trusted directory readiness and revokes it on unmount/dispose', () => {
    Object.defineProperty(window, '__TAURITAVERN__', {
      configurable: true, value: { abiVersion: 1, invoke: { safeInvoke: vi.fn() } },
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const harness = createHarness();
    const post = vi.spyOn(harness.iframe.contentWindow!, 'postMessage');
    harness.message({ type: 'ready' }, 'https://untrusted.example');
    harness.message({ type: 'ready' }, workshopOrigin, window);
    expect(post).not.toHaveBeenCalled();
    harness.ready();
    const capability = decodeExternalAuthHostCapability(post.mock.calls[0]?.[0]);
    expect(capability).not.toBeNull();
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
    harness.ready();
    const replacement = harness.sent.map(({ message }) => decodeExternalAuthHostCapability(message)).filter(Boolean).at(-1)!;
    expect(replacement.bridgeId).not.toBe(capability!.bridgeId);
    harness.client.dispose();
    window.dispatchEvent(new MessageEvent('message', {
      source: harness.iframe.contentWindow, origin: workshopOrigin,
      data: { ...data, data: { ...data.data, bridgeId: replacement.bridgeId } },
    }));
    expect(open).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps one mounted bridge, merges concurrent loads and reuses an already loaded directory', async () => {
    const harness = createHarness();
    const first = harness.client.load();
    const second = harness.client.load();
    const refreshWhileLoading = harness.client.refresh();
    expect(harness.sent).toHaveLength(0);
    expect(harness.iframe.title).toBe(ccText('Workshop preset access'));
    expect(harness.iframe.hidden).toBe(true);
    harness.ready();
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
    harness.ready();
    const request = harness.latestLoad();
    const response = { type: 'result' as const, nonce: request.nonce, requestId: request.requestId, directoryBytes: JSON.stringify(directory('伪造目录')) };
    const otherFrame = document.createElement('iframe');
    document.body.append(otherFrame);
    harness.message(response, 'https://elsewhere.example');
    harness.message(response, workshopOrigin, otherFrame.contentWindow);
    harness.message({ ...response, nonce: '00000000-0000-4000-8000-000000000001' });
    harness.message({ ...response, requestId: '00000000-0000-4000-8000-000000000002' });
    window.dispatchEvent(new MessageEvent('message', { data: { schemaVersion: 2, data: response }, origin: workshopOrigin, source: harness.iframe.contentWindow }));
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'loading', directory: null });
    harness.result(directory());
    await expect(pending).resolves.toEqual(directory());
    harness.message(response);
    expect(harness.client.getSnapshot().directory).toEqual(directory());
  });

  it.each(['json', 'reference'] as const)('retains the loaded directory when refreshed %s data fails verification', async (kind) => {
    const harness = createHarness();
    const initial = harness.client.load();
    harness.ready(); harness.result(directory()); await initial;
    const refresh = harness.client.refresh();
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
    harness.ready(); harness.result(directory()); await initial;
    const refreshed = harness.client.refresh();
    expect(harness.sent).toHaveLength(2);
    harness.result(directory('更新后的开局'));
    await expect(refreshed).resolves.toEqual(directory('更新后的开局'));
    const failed = harness.client.refresh();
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
    harness.ready();
    const beforeLogin = harness.latestLoad();
    harness.message({ ...beforeLogin, type: 'error', code: 'unauthenticated' });
    await rejected;
    expect(harness.client.getSnapshot().status).toBe('access-required');
    expect(harness.iframe.hidden).toBe(false);
    expect(harness.iframe).toBe(harness.container.querySelector('iframe'));
    harness.ready();
    const afterLogin = harness.latestLoad();
    expect(afterLogin.nonce).not.toBe(beforeLogin.nonce);
    expect(afterLogin.requestId).not.toBe(beforeLogin.requestId);
    harness.result(directory('旧响应'), beforeLogin);
    expect(harness.client.getSnapshot().status).toBe('loading');
    harness.result(directory());
    await Promise.resolve();
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'ready', directory: directory() });
    expect(harness.iframe.hidden).toBe(true);
  });

  it('navigates the gate again on explicit refresh after an unavailable response', async () => {
    const harness = createHarness();
    const initial = harness.client.load();
    const rejected = expect(initial).rejects.toMatchObject(directoryFailure(UNAVAILABLE));
    harness.ready();
    harness.message({ ...harness.latestLoad(), type: 'error', code: 'unavailable' });
    await rejected;
    const navigate = vi.spyOn(harness.iframe, 'src', 'set');
    const refreshed = harness.client.refresh();
    expect(navigate).toHaveBeenCalledWith(`${workshopOrigin}/workshop/embed/opening-presets`);
    expect(harness.sent).toHaveLength(1);
    harness.ready(); harness.result(directory());
    await expect(refreshed).resolves.toEqual(directory());
    expect(harness.sent).toHaveLength(2);
  });

  it('keeps the bridge failure ID and HTTP status as copyable evidence', async () => {
    const harness = createHarness();
    harness.ready();
    const loading = harness.client.load();
    const rejected = expect(loading).rejects.toMatchObject(directoryFailure(UNAVAILABLE, 'Workshop failure ID 0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10'));
    const { nonce, requestId } = harness.latestLoad();
    harness.message({ type: 'error', nonce, requestId, code: 'unavailable', reason: 'http-status', httpStatus: 503, failureId: '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10' });
    await rejected;
    const { error } = harness.client.getSnapshot();
    expect(error).toMatchObject({ code: 'unavailable', failure: { operation: 'load-directory', outcome: 'draft-unchanged' } });
    expect(error?.failure?.diagnostic).toMatch(/HTTP 503.*Workshop failure ID 0b6f1f8e/u);
  });

  it('separates a bridge that never became ready from an unanswered request', async () => {
    const harness = createHarness();
    const loading = harness.client.load();
    const rejected = expect(loading).rejects.toMatchObject(directoryFailure(UNAVAILABLE, 'handshake not-ready'));
    await vi.advanceTimersByTimeAsync(45_000);
    await rejected;
  });

  it('keeps an older bridge reply readable with its evidence unavailable', async () => {
    const harness = createHarness();
    harness.ready();
    const loading = harness.client.load();
    const rejected = expect(loading).rejects.toMatchObject(directoryFailure(UNAVAILABLE, 'bridge reason unavailable'));
    const { nonce, requestId } = harness.latestLoad();
    harness.message({ type: 'error', nonce, requestId, code: 'unavailable' });
    await rejected;
  });

  it('keeps access prompts free of failure diagnostics', async () => {
    const harness = createHarness();
    harness.ready();
    const loading = harness.client.load().catch(() => undefined);
    const { nonce, requestId } = harness.latestLoad();
    harness.message({ type: 'error', nonce, requestId, code: 'unauthenticated', reason: 'http-status', httpStatus: 401 });
    await loading;
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'access-required', error: { code: 'unauthenticated' } });
    expect(harness.client.getSnapshot().error?.failure).toBeUndefined();
  });

  it('times out an unanswered request and releases its timer', async () => {
    const harness = createHarness();
    const request = harness.client.load();
    const rejected = expect(request).rejects.toMatchObject(directoryFailure(UNAVAILABLE));
    await vi.advanceTimersByTimeAsync(45_000);
    await rejected;
    expect(harness.client.getSnapshot()).toMatchObject({ status: 'error', error: { code: 'unavailable' } });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('unmounts and disposes without accepting later messages or leaving pending work', async () => {
    const harness = createHarness();
    const updates = vi.fn();
    const unsubscribe = harness.client.subscribe(updates);
    const request = harness.client.load();
    const rejected = expect(request).rejects.toMatchObject(CLOSED);
    harness.ready();
    const correlation = harness.latestLoad();
    const source = harness.iframe.contentWindow;
    unsubscribe();
    harness.unmount();
    harness.client.dispose();
    await rejected;
    expect(harness.container.querySelector('iframe')).toBeNull();
    const count = updates.mock.calls.length;
    harness.message({ ...correlation, type: 'result', directoryBytes: JSON.stringify(directory()) }, workshopOrigin, source);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(updates.mock.calls).toHaveLength(count);
    expect(harness.client.getSnapshot().directory).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    await expect(harness.client.load()).rejects.toMatchObject(CLOSED);
  });
});
