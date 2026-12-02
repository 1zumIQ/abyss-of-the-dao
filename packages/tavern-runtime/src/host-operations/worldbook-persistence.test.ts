// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { connectTavernFrame } from './tavern-frame';

const data = { entries: { '3': { uid: 3 } } };
const book = 'Managed';
const updated = 'worldinfo_updated';

/** Real native contracts at the two boundaries: the page request and its event emitter. */
function page() {
  type Listener = (...args: unknown[]) => unknown;
  const listeners = new Set<Listener>();
  const eventSource = {
    emit: vi.fn(async (_event: string, name: string, raw: unknown) => {
      for (const listener of listeners) await listener(name, raw);
    }),
    makeFirst(_: string, listener: Listener) { listeners.add(listener); },
    removeListener(_: string, listener: Listener) { listeners.delete(listener); },
  };
  const context = {
    loadWorldInfo: vi.fn(),
    getRequestHeaders: () => ({ 'X-CSRF-Token': 'local' }),
    saveWorldInfo: vi.fn<(_name: string, _raw: unknown, _immediately?: boolean) => Promise<void>>(async () => undefined),
    eventSource,
  };
  const owner = {
    SillyTavern: { getContext: () => context },
    fetch: vi.fn(async () => Response.json({ ok: true })),
  };
  const window = owner as unknown as Window;
  // SillyTavern's StructuredCloneMap clones on get, so a working value
  // cannot be compared with the preflight document by reference.
  const cache = new class extends Map<string, unknown> {
    override get(key: string): unknown { return structuredClone(super.get(key)); }
  }();
  const worldInfoModule = { loadWorldInfo: context.loadWorldInfo, worldInfoCache: cache };
  return { cache, context, eventSource, listeners, owner, window, worldInfoModule };
}

describe('native Worldbook persistence', () => {
  it('waits for the actual edit receipt before publishing to the active cache and listeners', async () => {
    const { owner, window, cache, eventSource, worldInfoModule, context } = page();
    let respond!: (response: Response) => void;
    owner.fetch.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    eventSource.emit.mockImplementation(() => new Promise(() => {}));
    const frame = connectTavernFrame(window, async () => worldInfoModule);
    const saving = frame.saveWorldbook(book, data);
    await vi.waitFor(() => expect(owner.fetch).toHaveBeenCalledOnce());
    expect(cache.has(book)).toBe(false);
    expect(eventSource.emit).not.toHaveBeenCalled();
    respond(Response.json({ ok: true }));
    await saving;
    expect(owner.fetch).toHaveBeenCalledWith('/api/worldinfo/edit', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ name: book, data }), headers: { 'X-CSRF-Token': 'local' },
    }));
    expect(cache.get(book)).toEqual(data);
    expect(eventSource.emit).toHaveBeenCalledWith(updated, book, data);
    expect(context.saveWorldInfo).not.toHaveBeenCalled();
  });

  it.each([
    [() => new Response(null, { status: 500 }), 'host-http-error'],
    [() => Response.json({ ok: false }), 'host-response-invalid'],
  ])('retains the old cache and signals no save when the edit fails', async (response, reason) => {
    const { owner, window, cache, eventSource, worldInfoModule } = page();
    const before = { entries: {} };
    cache.set(book, before);
    owner.fetch.mockResolvedValue(response());
    const submitted = vi.fn();
    const frame = connectTavernFrame(window, async () => worldInfoModule);
    await expect(frame.saveWorldbook(book, data, { onSubmissionStarted: submitted })).rejects.toMatchObject({ reason });
    expect(submitted).toHaveBeenCalledOnce();
    expect(cache.get(book)).toEqual(before);
    expect(eventSource.emit).not.toHaveBeenCalled();
  });

  it('refuses a separately evaluated module before submitting', async () => {
    const { owner, window, worldInfoModule } = page();
    const frame = connectTavernFrame(window, async () => ({ ...worldInfoModule, loadWorldInfo: () => {} }));
    const submitted = vi.fn();
    await expect(frame.saveWorldbook(book, data, { onSubmissionStarted: submitted }))
      .rejects.toMatchObject({ reason: 'host-capability-unavailable' });
    expect(submitted).not.toHaveBeenCalled();
    expect(owner.fetch).not.toHaveBeenCalled();
  });

  it.each([false, true])('protects a working edit before submission (per-book queue %s)', async (queued) => {
    const { window, cache, owner, context, worldInfoModule } = page();
    const localEdit = { entries: { '3': { uid: 3, content: 'unsaved' } } };
    const conflict = new Error('edited in Tavern');
    cache.set(book, localEdit);
    const frame = connectTavernFrame(window, async () => (
      queued ? { ...worldInfoModule, flushWorldInfoSaves: () => {} } : worldInfoModule
    ));
    const submitted = vi.fn();
    await expect(frame.saveWorldbook(book, data, {
      checkCached(raw) { if (JSON.stringify(raw) !== '{"entries":{}}') throw conflict; },
      onSubmissionStarted: submitted,
    })).rejects.toBe(conflict);
    expect(submitted).not.toHaveBeenCalled();
    expect(owner.fetch).not.toHaveBeenCalled();
    expect(context.saveWorldInfo).not.toHaveBeenCalled();
  });

  it.each(['unsaved edit', 'late read'] as const)(
    'keeps a newer edit or replaces a stale read on receipt (%s)', async (duringWrite) => {
      const { window, cache, owner, worldInfoModule } = page();
      const oldContent = { entries: {} };
      const localEdit = { entries: { '3': { uid: 3, content: 'unsaved' } } };
      let respond!: (response: Response) => void;
      owner.fetch.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
      if (duringWrite === 'unsaved edit') cache.set(book, oldContent);
      const frame = connectTavernFrame(window, async () => worldInfoModule);
      const saving = frame.saveWorldbook(book, data, {
        checkCached(raw) { if (JSON.stringify(raw) !== JSON.stringify(oldContent)) throw new Error('edited in Tavern'); },
      });
      await vi.waitFor(() => expect(owner.fetch).toHaveBeenCalledOnce());
      cache.set(book, duringWrite === 'unsaved edit' ? localEdit : oldContent);
      respond(Response.json({ ok: true }));
      await saving;
      expect(cache.get(book)).toEqual(duringWrite === 'unsaved edit' ? localEdit : data);
    },
  );

  it('finishes a per-book native save at its own persisted event, ahead of slow extension work', async () => {
    const { owner, window, eventSource, listeners, worldInfoModule, context } = page();
    context.saveWorldInfo.mockImplementation(() => new Promise<void>(() => {}));
    const frame = connectTavernFrame(window, async () => ({
      ...worldInfoModule, flushWorldInfoSaves: () => {}, refreshWorldInfoAfterExternalWrite: () => {},
    }));
    const saving = frame.saveWorldbook(book, data);
    await vi.waitFor(() => expect(context.saveWorldInfo).toHaveBeenCalledWith(book, data, true));
    await eventSource.emit(updated, 'Another', data);
    await eventSource.emit(updated, book, { ...data });
    expect(listeners.size).toBe(1);
    await eventSource.emit(updated, book, data);
    await saving;
    expect(listeners.size).toBe(0);
    expect(owner.fetch).not.toHaveBeenCalled();
  });

  it('queues an edit alongside older hosts’ pending books and propagates their flush failure', async () => {
    const { window, listeners, worldInfoModule, context } = page();
    const error = new Error('local write failed');
    const frame = connectTavernFrame(window, async () => ({
      ...worldInfoModule, flushWorldInfoSaves: async () => { throw error; },
    }));
    await expect(frame.saveWorldbook(book, data)).rejects.toBe(error);
    expect(context.saveWorldInfo).toHaveBeenCalledWith(book, data);
    expect(listeners.size).toBe(0);
  });

  it('rejects a completed flush which saved a newer document for the same book', async () => {
    const { window, listeners, eventSource, worldInfoModule } = page();
    const frame = connectTavernFrame(window, async () => ({
      ...worldInfoModule, flushWorldInfoSaves: () => eventSource.emit(updated, book, { entries: {} }),
    }));
    await expect(frame.saveWorldbook(book, data)).rejects.toMatchObject({ reason: 'host-response-invalid' });
    expect(listeners.size).toBe(0);
  });
});
