// @vitest-environment node

import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it, vi } from 'vitest';

import { createObservedTimers } from './__fixtures__/observed-timers';
import { createSillyTavernEmitter } from './__fixtures__/silly-tavern-emitter';
import { createNativeWorldbookSave, NATIVE_WORLDBOOK_SAVE_DELAY_MS } from './__fixtures__/silly-tavern-world-info';
import { HOST_READ_TIMEOUT_MS } from './errors';
import { createHostOperationScope, type HostOperationScope } from './scope';
import { connectTavernFrame } from './tavern-frame';
import { observeNativeSaves } from './worldbook-persistence';

const target = { entries: { '3': { uid: 3 } } };
const baseline = { entries: {} };
const localEdit = { entries: { '3': { uid: 3, content: 'edited in Tavern' } } };
const book = 'Managed';
const updated = 'worldinfo_updated';

/** The preflight document the cache must hold, and the document Workshop writes. */
type Documents = Readonly<{ preflight?: unknown; written?: Readonly<Record<string, unknown>> }>;

function page(nativeModule: Record<string, unknown> = {}, { preflight = baseline, written = target }: Documents = {}) {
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
  const checkCached = (raw: unknown) => (
    isDeepStrictEqual(raw, preflight)
      ? undefined
      : {
          status: 'recorded' as const,
          differences: [{ scope: 'entry' as const, change: 'changed' as const, uid: 3, field: 'content' }],
          truncated: false,
        }
  );
  const save = (scope?: HostOperationScope) => frame.saveWorldbook(book, written, {
    checkCached, onSubmissionStarted: submitted, scope,
  });
  const check = (signal?: AbortSignal) => frame.checkWorldbookCache(book, checkCached, signal);
  return { cache, disk, eventSource, fetch, saveWorldInfo, submitted, save, check };
}

/** A SillyTavern page whose own saves go through its shared native debounce, on a virtual clock. */
function sillyTavernPage(documents?: Documents) {
  const host = page({}, documents);
  const timers = createObservedTimers();
  const nativeSave = createNativeWorldbookSave({
    cache: host.cache, fetch: host.fetch, emit: host.eventSource.emit, timers: timers.port,
  });
  /** Runs SillyTavern's queued debounced save to completion. */
  const runDebounce = async () => {
    timers.advance(NATIVE_WORLDBOOK_SAVE_DELAY_MS);
    await nativeSave.debounced();
  };
  /** Waits until the page has received `count` requests. */
  const requested = (count: number) => vi.waitFor(() => { expect(host.fetch).toHaveBeenCalledTimes(count); });
  return { ...host, nativeSave, timers, runDebounce, requested };
}

// Native flushes retry dirty books in order. A failed edit stays dirty for the next flush.
function tauriPage() {
  const dirtyWorldInfos = new Map<string, unknown>();
  const flushWorldInfoSaves = vi.fn(async (_reason?: string, names: readonly string[] = [...dirtyWorldInfos.keys()]) => {
    for (const name of names) {
      if (!dirtyWorldInfos.has(name)) continue;
      const data = dirtyWorldInfos.get(name);
      const response = await host.fetch('/api/worldinfo/edit', { body: JSON.stringify({ name, data }) });
      if (!response.ok) throw new Error('Native Worldbook save failed');
      dirtyWorldInfos.delete(name);
    }
  });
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

  it.each([400, 403, 413])('keeps the old document and sends no notification after the host refuses the edit with %i', async (status) => {
    const { save, fetch, cache, eventSource, submitted } = page();
    cache.set(book, structuredClone(baseline));
    fetch.mockResolvedValue(new Response(null, { status }));
    const notified = vi.fn();
    eventSource.on(updated, notified);

    await expect(save()).rejects.toMatchObject({ reason: 'host-http-error' });
    expect(submitted).toHaveBeenCalledOnce();
    expect(cache.get(book)).toEqual(baseline);
    expect(notified).not.toHaveBeenCalled();
  });

  it.each([
    { outcome: 'a server error', reason: 'host-http-error', answer: async () => new Response(null, { status: 502 }) },
    { outcome: 'an unconfirmed answer', reason: 'host-response-invalid', answer: async () => Response.json({ ok: false }) },
    { outcome: 'a lost response', reason: 'host-request-failed', answer: async () => { throw new TypeError('Failed to fetch'); } },
  ])('keeps the Workshop document without a notification after $outcome', async ({ reason, answer }) => {
    const { save, fetch, cache, eventSource } = page();
    cache.set(book, structuredClone(baseline));
    fetch.mockImplementation(answer);
    const notified = vi.fn();
    eventSource.on(updated, notified);

    await expect(save()).rejects.toMatchObject({ reason });
    expect(cache.get(book)).toEqual(target);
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

    await expect(save()).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
      conflict: 'cache-diverged',
      cacheConflict: {
        status: 'recorded',
        differences: [{ scope: 'entry', change: 'changed', uid: 3, field: 'content' }],
        truncated: false,
      },
    });
    expect(submitted).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('checks the active cache read-only without flushing or writing', async () => {
    const { check, cache, fetch, saveWorldInfo } = tauriPage();
    await saveWorldInfo('Other', baseline);
    await expect(check()).resolves.toBeUndefined();
    cache.set(book, structuredClone(baseline));
    await expect(check()).resolves.toBeUndefined();
    cache.set(book, localEdit);

    await expect(check()).rejects.toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
      conflict: 'cache-diverged',
      cacheConflict: {
        status: 'recorded',
        differences: [{ scope: 'entry', change: 'changed', uid: 3, field: 'content' }],
        truncated: false,
      },
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('skips the cache read when its caller aborts during the module load', async () => {
    const { cache, check } = page();
    cache.set(book, localEdit);
    const read = vi.spyOn(cache, 'get');
    const wait = new AbortController();
    const pending = check(wait.signal);
    const reason = new Error('Read ended');
    wait.abort(reason);

    await expect(pending).rejects.toBe(reason);
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    { change: 'new local edit', warm: true, duringWrite: localEdit, expected: localEdit },
    { change: 'a cold read caching the absent-file placeholder', warm: false, duringWrite: baseline, expected: target },
    { change: 'eviction', warm: true, duringWrite: undefined, expected: undefined },
  ])('reconciles the cache after $change during the HTTP write', async ({ warm, duringWrite, expected }) => {
    const { save, cache, fetch, eventSource } = page();
    if (warm) cache.set(book, structuredClone(baseline));
    const notified = vi.fn();
    eventSource.on(updated, notified);
    let respond!: (response: Response) => void;
    fetch.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const saving = save();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(cache.get(book)).toEqual(warm ? baseline : undefined);
    expect(notified).not.toHaveBeenCalled();

    if (duringWrite === undefined) cache.delete(book);
    else cache.set(book, structuredClone(duringWrite));
    respond(Response.json({ ok: true }));
    await saving;
    expect(cache.get(book)).toEqual(expected);
  });

  it('leaves a debounced SillyTavern edit to another book intact', async () => {
    const host = sillyTavernPage();
    await host.nativeSave('Other', localEdit);
    await host.save();
    await host.runDebounce();

    expect(host.disk).toEqual(new Map([[book, target], ['Other', localEdit]]));
  });

  it('hands a queued SillyTavern save of the book the acknowledged edit', async () => {
    const host = sillyTavernPage();
    // The editor saved its unchanged working copy; the save still waits in the debounce.
    await host.nativeSave(book, structuredClone(baseline));
    await host.save();
    expect(host.disk.get(book)).toEqual(target);
    await host.runDebounce();

    expect(host.fetch).toHaveBeenCalledTimes(2);
    expect(host.disk.get(book)).toEqual(target);
    expect(host.cache.get(book)).toEqual(target);
  });

  it('gives a SillyTavern save that starts during the HTTP write the Workshop edit', async () => {
    const host = sillyTavernPage();
    await host.nativeSave(book, structuredClone(baseline));
    let respond!: () => void;
    // The server commits the Workshop edit, then answers only after the native save.
    host.fetch.mockImplementationOnce(async (_path, init) => {
      const { name, data } = JSON.parse(String(init.body)) as { name: string; data: unknown };
      host.disk.set(name, data);
      await new Promise<void>((resolve) => { respond = resolve; });
      return Response.json({ ok: true });
    });
    const saving = host.save();
    await host.requested(1);
    host.timers.advance(NATIVE_WORLDBOOK_SAVE_DELAY_MS);
    expect(host.fetch).toHaveBeenCalledTimes(2);
    respond();
    await saving;

    expect(host.disk.get(book)).toEqual(target);
    expect(host.cache.get(book)).toEqual(target);
  });

  it('leaves a queued SillyTavern save of the book with the old document after a refused edit', async () => {
    const host = sillyTavernPage();
    await host.nativeSave(book, structuredClone(baseline));
    host.fetch.mockResolvedValueOnce(new Response(null, { status: 400 }));
    await expect(host.save()).rejects.toMatchObject({ reason: 'host-http-error' });
    await host.runDebounce();

    expect(host.disk.get(book)).toEqual(baseline);
    expect(host.cache.get(book)).toEqual(baseline);
  });

  it('keeps a change the editor saved on top of the Workshop document during a refused edit', async () => {
    const host = sillyTavernPage();
    const working = structuredClone(baseline) as { entries: Record<string, unknown> };
    await host.nativeSave(book, working);
    let respond!: (response: Response) => void;
    host.fetch.mockImplementationOnce(() => new Promise((resolve) => { respond = resolve; }));
    const saving = host.save().catch((error: unknown) => error);
    await host.requested(1);
    // The editor's next change goes through the working copy it holds.
    working.entries['4'] = { uid: 4 };
    await host.nativeSave(book, working);
    respond(new Response(null, { status: 400 }));
    expect(await saving).toMatchObject({ reason: 'host-http-error' });
    await host.runDebounce();

    expect(host.disk.get(book)).toEqual({ entries: { ...target.entries, '4': { uid: 4 } } });
  });

  it('keeps the Workshop document a native save posted during an edit whose response is lost', async () => {
    const host = sillyTavernPage();
    const working = structuredClone(baseline);
    await host.nativeSave(book, working);
    let lose!: () => void;
    // The server commits the Workshop edit, but its response never arrives.
    host.fetch.mockImplementationOnce(async (_path, init) => {
      const { name, data } = JSON.parse(String(init.body)) as { name: string; data: unknown };
      host.disk.set(name, data);
      await new Promise<void>((resolve) => { lose = resolve; });
      throw new TypeError('Failed to fetch');
    });
    const saving = host.save().catch((error: unknown) => error);
    await host.requested(1);
    await host.runDebounce();
    lose();
    expect(await saving).toMatchObject({ reason: 'host-request-failed' });
    // The editor saves its working copy again.
    await host.nativeSave(book, working);
    await host.runDebounce();

    expect(host.disk.get(book)).toEqual(target);
    expect(host.cache.get(book)).toEqual(target);
  });

  it('restores the old document when the host refuses the edit and the native save that carried it', async () => {
    const host = sillyTavernPage();
    const working = structuredClone(baseline);
    await host.nativeSave(book, working);
    let refuse!: () => void;
    host.fetch.mockImplementationOnce(() => new Promise((resolve) => {
      refuse = () => resolve(new Response(null, { status: 413 }));
    }));
    // The same body meets the same refusal when the native save posts it.
    host.fetch.mockResolvedValueOnce(new Response(null, { status: 413 }));
    const saving = host.save().catch((error: unknown) => error);
    await host.requested(1);
    await host.runDebounce();
    expect(host.fetch).toHaveBeenCalledTimes(2);
    refuse();
    expect(await saving).toMatchObject({ reason: 'host-http-error' });

    expect(host.disk.has(book)).toBe(false);
    expect(working).toEqual(baseline);
    expect(host.cache.get(book)).toEqual(baseline);
  });

  describe('with the editor holding entries of its working copy', () => {
    const preflight = { entries: { '3': { uid: 3, content: 'old' }, '5': { uid: 5, content: 'removed' } } };
    const written = { entries: { '3': { uid: 3, content: 'new' }, '6': { uid: 6, content: 'added' } } };

    /** The editor's working copy, cached by its own unchanged save, and the request held open. */
    async function editorDuringEdit(status: number) {
      const host = sillyTavernPage({ preflight, written });
      const working = structuredClone(preflight) as { entries: Record<string, Record<string, unknown>> };
      await host.nativeSave(book, working);
      let respond!: () => void;
      host.fetch.mockImplementationOnce(() => new Promise((resolve) => {
        respond = () => resolve(status === 200 ? Response.json({ ok: true }) : new Response(null, { status }));
      }));
      const kept = working.entries['3']!;
      const orphan = working.entries['5']!;
      const saving = host.save().catch((error: unknown) => error);
      await host.requested(1);
      return { host, working, kept, orphan, saving, respond };
    }

    it('keeps a surviving entry attached to the working copy with the Workshop fields', async () => {
      const { host, working, kept, saving, respond } = await editorDuringEdit(200);

      expect(working.entries['3']).toBe(kept);
      expect(working).toEqual(written);
      kept.content = 'edited in Tavern';
      expect(host.cache.get(book)).toEqual(preflight);
      respond();
      await saving;
      expect(host.cache.get(book)).toMatchObject({ entries: { '3': { content: 'edited in Tavern' } } });
    });

    it('restores the old document unaffected by changes to an entry the Workshop document removed', async () => {
      const { host, working, orphan, saving, respond } = await editorDuringEdit(400);
      orphan.content = 'edited in Tavern';
      expect(host.cache.get(book)).toEqual(preflight);
      respond();
      expect(await saving).toMatchObject({ reason: 'host-http-error' });

      expect(working).toEqual(preflight);
      expect(host.cache.get(book)).toEqual(preflight);
    });
  });

  it('flushes only the target and leaves other TauriTavern books queued', async () => {
    const host = tauriPage();
    await host.saveWorldInfo('Other', localEdit);
    await host.save();

    expect(host.flushWorldInfoSaves).toHaveBeenCalledWith('workshop', [book]);
    expect([...host.disk]).toEqual([[book, target]]);
    expect(host.dirtyWorldInfos.get('Other')).toEqual(localEdit);
  });

  it('posts a queued TauriTavern save of the book before the Workshop edit and leaves its object alone', async () => {
    const host = tauriPage();
    const working = structuredClone(baseline);
    await host.saveWorldInfo(book, working);
    await host.save();
    await host.flushWorldInfoSaves();

    expect(host.fetch).toHaveBeenCalledTimes(2);
    expect(host.disk.get(book)).toEqual(target);
    expect(working).toEqual(baseline);
    expect(host.cache.get(book)).toEqual(target);
  });

  it('leaves no rejected Workshop revision for a later native flush to persist', async () => {
    const host = tauriPage();
    host.fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(host.save()).rejects.toMatchObject({ reason: 'host-http-error' });
    expect(host.dirtyWorldInfos.has(book)).toBe(false);
    await host.flushWorldInfoSaves();

    expect(host.disk.has(book)).toBe(false);
  });

  it('does not submit or stage the Workshop edit if its pending native save fails', async () => {
    const host = tauriPage();
    await host.saveWorldInfo(book, baseline);
    host.fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(host.save()).rejects.toThrow();

    expect(host.submitted).not.toHaveBeenCalled();
    expect([...host.dirtyWorldInfos]).toEqual([[book, baseline]]);
    expect(host.fetch).toHaveBeenCalledTimes(1);
    expect(host.disk.has(book)).toBe(false);
  });

  it('times out a stalled TauriTavern pre-flush before submitting the Workshop edit', async () => {
    const timers = createObservedTimers();
    let releaseFlush!: () => void;
    let flushed: Promise<void> | undefined;
    const host = page({
      flushWorldInfoSaves: () => (flushed = new Promise<void>((resolve) => { releaseFlush = resolve; })),
    });
    const scope = createHostOperationScope({ operation: 'worldbook write', timers: timers.port });
    try {
      const flushArmed = timers.armed();
      const outcome = host.save(scope).catch((error: unknown) => error);
      await flushArmed;
      timers.advance(HOST_READ_TIMEOUT_MS);

      expect(await outcome).toMatchObject({ reason: 'host-operation-timeout', hostOperation: 'flushWorldInfoSaves' });
      expect(host.submitted).not.toHaveBeenCalled();
      releaseFlush();
      await flushed;
      expect(host.fetch).not.toHaveBeenCalled();
    } finally {
      releaseFlush?.();
      scope.end();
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

describe('native save fences', () => {
  const privateName = 'Private Character';
  const characterForm = () => {
    const form = new FormData();
    form.set('avatar_url', `${privateName}.png`);
    form.set('extensions', '{}');
    return form;
  };
  const fences = [
    {
      subject: 'settings',
      request: { url: '/api/settings/save', body: JSON.stringify({ name: privateName }) },
      check: (saves: ReturnType<typeof observeNativeSaves>) => saves.checkSettingsWrites(),
      checkpoint: 'settings-admission',
      conflict: 'target-changed',
    },
    {
      subject: 'worldbook',
      request: { url: '/api/worldinfo/edit', body: JSON.stringify({ name: privateName, data: {} }) },
      check: (saves: ReturnType<typeof observeNativeSaves>) => saves.assertWorldbookIdle(privateName),
      checkpoint: 'worldbook-save-fence',
      conflict: 'target-changed',
    },
    {
      subject: 'character',
      request: { url: '/api/characters/edit', body: characterForm() },
      check: (saves: ReturnType<typeof observeNativeSaves>) => saves.assertCharacterIdle!(`${privateName}.png`),
      checkpoint: 'character-save-fence',
      conflict: 'cache-diverged',
    },
  ];

  // A save still in flight ends with its response; one whose outcome is
  // unknown holds until Tavern reloads, so each names a different origin.
  it.each(fences)('names a pending $subject save apart from one whose outcome is unknown', async ({
    subject, request, check, checkpoint, conflict,
  }) => {
    let respond!: (outcome: Response | Error) => void;
    const fetch = vi.fn(() => new Promise<Response>((resolve, reject) => {
      respond = (outcome) => { if (outcome instanceof Error) reject(outcome); else resolve(outcome); };
    }));
    const owner = { fetch } as unknown as Window;
    const saves = observeNativeSaves(owner, {});
    const refusal = async () => {
      try {
        await check(saves);
      } catch (error) {
        return error;
      }
      throw new Error('Expected the save fence to refuse');
    };
    const saving = owner.fetch(request.url, { method: 'POST', body: request.body });

    const pending = await refusal();
    expect(pending).toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT', conflict,
      conflictOrigin: `${subject}-save-pending`, conflictCheckpoint: checkpoint,
    });
    respond(new TypeError('Connection lost'));
    await expect(saving).rejects.toThrow(TypeError);
    const indeterminate = await refusal();
    expect(indeterminate).toMatchObject({
      code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT', conflict,
      conflictOrigin: `${subject}-save-indeterminate`, conflictCheckpoint: checkpoint,
    });
    // The refusal names the guard, never the book, card or settings it protects.
    for (const error of [pending, indeterminate] as Error[]) {
      expect(JSON.stringify({ ...error, message: error.message })).not.toContain(privateName);
    }
  });
});
