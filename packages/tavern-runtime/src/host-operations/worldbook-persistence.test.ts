// @vitest-environment node

import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it, vi } from 'vitest';

import { createSillyTavernEmitter } from './__fixtures__/silly-tavern-emitter';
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
  const fetch = vi.fn(async () => Response.json({ ok: true }));
  const owner = { SillyTavern: { getContext: () => context }, fetch } as unknown as Window;
  // The host's StructuredCloneMap returns independent working copies.
  const cache = new class extends Map<string, unknown> {
    override get(key: string): unknown { return structuredClone(super.get(key)); }
  }();
  const frame = connectTavernFrame(owner, async () => ({
    loadWorldInfo: context.loadWorldInfo, worldInfoCache: cache, ...nativeModule,
  }));
  const submitted = vi.fn();
  const save = () => frame.saveWorldbook(book, target, { matchesCached, onSubmissionStarted: submitted });
  return { cache, eventSource, fetch, saveWorldInfo, submitted, save };
}

describe('native Worldbook persistence', () => {
  it('publishes the acknowledged edit after updating the active cache', async () => {
    const { save, cache, eventSource, fetch, saveWorldInfo } = page();
    const observed = vi.fn();
    eventSource.on(updated, (name, document) => observed(name, document, cache.get(book)));

    await save();

    expect(fetch).toHaveBeenCalledWith('/api/worldinfo/edit', expect.objectContaining({
      method: 'POST', headers: { 'X-CSRF-Token': 'local' },
    }));
    expect(observed).toHaveBeenCalledWith(book, target, target);
    expect(saveWorldInfo).not.toHaveBeenCalled();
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

  it.each([
    { host: 'SillyTavern', nativeModule: {} },
    { host: 'TauriTavern', nativeModule: { flushWorldInfoSaves: () => {} } },
  ])('protects a working edit before submission on $host', async ({ nativeModule }) => {
    const { save, cache, fetch, saveWorldInfo, submitted } = page(nativeModule);
    cache.set(book, localEdit);

    await expect(save())
      .rejects.toMatchObject({ code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT' });
    expect(submitted).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(saveWorldInfo).not.toHaveBeenCalled();
  });

  it.each([
    { change: 'new local edit', warm: true, duringWrite: localEdit, expected: localEdit },
    { change: 'stale read completing', warm: false, duringWrite: baseline, expected: target },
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

  it('confirms a per-book native save ahead of an earlier pending extension listener', async () => {
    const { save, saveWorldInfo, eventSource } = page({
      flushWorldInfoSaves: () => {}, refreshWorldInfoAfterExternalWrite: () => {},
    });
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    eventSource.on(updated, () => pending);
    saveWorldInfo.mockImplementation((name, raw, immediately) => (
      immediately ? eventSource.emit(updated, name, raw) : Promise.resolve()
    ));

    try {
      await save();
      expect(eventSource.count(updated)).toBe(1);
    } finally {
      release();
    }
  });

  it.each(['per-book', 'queued'] as const)('propagates a %s save failure and removes its observer', async (mode) => {
    const error = new Error('local write failed');
    const { save, eventSource, saveWorldInfo } = page({
      flushWorldInfoSaves: async () => { throw error; },
      refreshWorldInfoAfterExternalWrite: mode === 'per-book' ? () => {} : undefined,
    });
    if (mode === 'per-book') saveWorldInfo.mockRejectedValueOnce(error);

    await expect(save()).rejects.toBe(error);
    expect(saveWorldInfo.mock.calls).toEqual([mode === 'per-book' ? [book, target, true] : [book, target]]);
    expect(eventSource.count(updated)).toBe(0);
  });

  it.each([
    { mismatch: 'book', name: 'Another', raw: target },
    { mismatch: 'revision', name: book, raw: structuredClone(target) },
  ])('rejects a native flush that acknowledged a different $mismatch', async ({ name, raw }) => {
    const { save, eventSource } = page({
      flushWorldInfoSaves: () => eventSource.emit(updated, name, raw),
    });

    await expect(save()).rejects.toMatchObject({ reason: 'host-response-invalid' });
    expect(eventSource.count(updated)).toBe(0);
  });
});
