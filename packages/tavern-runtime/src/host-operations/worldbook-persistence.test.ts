// @vitest-environment node

import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it, vi } from 'vitest';

import { createSillyTavernEmitter } from './__fixtures__/silly-tavern-emitter';
import { HOST_READ_TIMEOUT_MS } from './errors';
import { createHostOperationScope, type HostOperationScope } from './scope';
import { connectTavernFrame } from './tavern-frame';

const target = { entries: { '3': { uid: 3 } } };
const baseline = { entries: {} };
const localEdit = { entries: { '3': { uid: 3, content: 'edited in Tavern' } } };
const book = 'Managed';
const updated = 'worldinfo_updated';
const matchesCached = (raw: unknown) => isDeepStrictEqual(raw, baseline);

function page(nativeModule: Record<string, unknown> = {}) {
  const eventSource = createSillyTavernEmitter();
  const saveWorldInfo = vi.fn<(_name: string, _raw: unknown, _immediately?: boolean) => Promise<void>>(async () => {});
  const context = {
    loadWorldInfo: () => {},
    getRequestHeaders: () => ({ 'X-CSRF-Token': 'local' }),
    saveWorldInfo, eventSource,
  };
  const disk = new Map<string, unknown>();
  const fetch = vi.fn(async (_path: string, init: RequestInit) => {
    const { name, data } = JSON.parse(String(init.body)) as { name: string; data: unknown };
    disk.set(name, data);
    return Response.json({ ok: true });
  });
  const owner = { SillyTavern: { getContext: () => context }, fetch } as unknown as Window;
  // The host's StructuredCloneMap returns independent working copies.
  const cache = new class extends Map<string, unknown> {
    override get(key: string): unknown { return structuredClone(super.get(key)); }
  }();
  const frame = connectTavernFrame(owner, async () => ({
    loadWorldInfo: context.loadWorldInfo, worldInfoCache: cache, ...nativeModule,
  }));
  const submitted = vi.fn();
  const save = (scope?: HostOperationScope) => frame.saveWorldbook(book, target, {
    matchesCached, onSubmissionStarted: submitted, scope,
  });
  return { cache, disk, eventSource, fetch, saveWorldInfo, submitted, save };
}

// Native flushes retry dirty books in order. A failed edit stays dirty for the next flush.
function tauriPage() {
  const dirtyWorldInfos = new Map<string, unknown>();
  const flushWorldInfoSaves = async () => {
    for (const [name, data] of dirtyWorldInfos) {
      const response = await host.fetch('/api/worldinfo/edit', { body: JSON.stringify({ name, data }) });
      if (!response.ok) throw new Error('Native Worldbook save failed');
      dirtyWorldInfos.delete(name);
    }
  };
  const host = page({ flushWorldInfoSaves });
  host.saveWorldInfo.mockImplementation(async (name, data) => {
    host.cache.set(name, data);
    dirtyWorldInfos.set(name, data);
  });
  return { ...host, dirtyWorldInfos, flushWorldInfoSaves };
}

describe('native Worldbook persistence', () => {
  it('publishes the acknowledged edit after updating the active cache', async () => {
    const { save, cache, eventSource, fetch } = page();
    const observed = vi.fn();
    eventSource.on(updated, (name, document) => observed(name, document, cache.get(book)));

    await save();

    expect(fetch).toHaveBeenCalledWith('/api/worldinfo/edit', expect.objectContaining({
      method: 'POST', headers: { 'X-CSRF-Token': 'local' },
    }));
    expect(observed).toHaveBeenCalledWith(book, target, target);
  });

  it.each([
    ['host-http-error', () => new Response(null, { status: 500 })],
    ['host-response-invalid', () => Response.json({ ok: false })],
  ] as const)('keeps the old document and sends no notification after %s', async (reason, response) => {
    const { save, fetch, cache, eventSource, submitted } = page();
    cache.set(book, baseline);
    fetch.mockResolvedValue(response());
    const notified = vi.fn();
    eventSource.on(updated, notified);

    await expect(save()).rejects.toMatchObject({ reason });
    expect(submitted).toHaveBeenCalledOnce();
    expect(cache.get(book)).toEqual(baseline);
    expect(notified).not.toHaveBeenCalled();
  });

  it('refuses a separately evaluated module before submitting', async () => {
    const { save, fetch, submitted } = page({ loadWorldInfo: () => {} });
    await expect(save())
      .rejects.toMatchObject({ reason: 'host-capability-unavailable' });
    expect(submitted).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a different local edit before flushing or submitting', async () => {
    const { save, cache, fetch, saveWorldInfo, submitted } = tauriPage();
    await saveWorldInfo('Other', baseline);
    cache.set(book, localEdit);

    await expect(save()).rejects.toMatchObject({ code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT' });
    expect(submitted).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { change: 'new local edit', warm: true, duringWrite: localEdit, expected: localEdit },
    { change: 'a cold read caching the absent-file placeholder', warm: false, duringWrite: baseline, expected: target },
    { change: 'eviction', warm: true, duringWrite: undefined, expected: undefined },
  ])('reconciles the cache after $change during the HTTP write', async ({ warm, duringWrite, expected }) => {
    const { save, cache, fetch, eventSource } = page();
    if (warm) cache.set(book, baseline);
    const notified = vi.fn();
    eventSource.on(updated, notified);
    let respond!: (response: Response) => void;
    fetch.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const saving = save();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(cache.get(book)).toEqual(warm ? baseline : undefined);
    expect(notified).not.toHaveBeenCalled();

    if (duringWrite === undefined) cache.delete(book);
    else cache.set(book, duringWrite);
    respond(Response.json({ ok: true }));
    await saving;
    expect(cache.get(book)).toEqual(expected);
  });

  it('leaves a debounced SillyTavern edit to another book intact', async () => {
    vi.useFakeTimers();
    try {
      const host = page();
      let timer: ReturnType<typeof setTimeout>;
      host.saveWorldInfo.mockImplementation(async (name, data, immediately) => {
        clearTimeout(timer);
        const persist = () => host.disk.set(name, data);
        if (immediately) persist();
        else timer = setTimeout(persist, 100);
      });
      await host.saveWorldInfo('Other', localEdit);
      await host.save();
      await vi.runAllTimersAsync();

      expect(host.disk).toEqual(new Map([[book, target], ['Other', localEdit]]));
    } finally {
      vi.useRealTimers();
    }
  });

  it('flushes a pending TauriTavern edit before posting the Workshop book', async () => {
    const host = tauriPage();
    await host.saveWorldInfo('Other', localEdit);
    await host.save();

    expect([...host.disk]).toEqual([['Other', localEdit], [book, target]]);
  });

  it('leaves no rejected Workshop revision for a later native flush to persist', async () => {
    const host = tauriPage();
    host.fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(host.save()).rejects.toMatchObject({ reason: 'host-http-error' });
    expect(host.dirtyWorldInfos.has(book)).toBe(false);
    await host.flushWorldInfoSaves();

    expect(host.disk.has(book)).toBe(false);
  });

  it('does not submit or stage the Workshop edit if a pending native save fails', async () => {
    const host = tauriPage();
    await host.saveWorldInfo('Other', localEdit);
    host.fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(host.save()).rejects.toThrow();

    expect(host.submitted).not.toHaveBeenCalled();
    expect([...host.dirtyWorldInfos.keys()]).toEqual(['Other']);
    expect(host.fetch).toHaveBeenCalledTimes(1);
    expect(host.disk.has(book)).toBe(false);
  });

  it('times out a stalled TauriTavern pre-flush before submitting the Workshop edit', async () => {
    vi.useFakeTimers();
    let releaseFlush!: () => void;
    const host = page({ flushWorldInfoSaves: () => new Promise<void>((resolve) => { releaseFlush = resolve; }) });
    const scope = createHostOperationScope({ operation: 'worldbook write' });
    try {
      const outcome = host.save(scope).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS);

      expect(await outcome).toMatchObject({ reason: 'host-operation-timeout', hostOperation: 'flushWorldInfoSaves' });
      expect(host.submitted).not.toHaveBeenCalled();
      releaseFlush();
      await vi.advanceTimersByTimeAsync(0);
      expect(host.fetch).not.toHaveBeenCalled();
    } finally {
      releaseFlush?.();
      scope.end();
      vi.useRealTimers();
    }
  });

  it('resolves a committed edit when a custom emitter throws synchronously', async () => {
    const host = page();
    host.eventSource.emit = () => { throw new Error('Extension error'); };
    await host.save();

    expect(host.disk.get(book)).toEqual(target);
    expect(host.cache.get(book)).toEqual(target);
  });
});
