import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpeningDraft } from '@daoyuan/catalog/opening/rules';
import { createCharacterCreatorSession } from './character-creator-host';
import { createTavernOpeningAdapter, type OpeningWorldbook } from './tavern-adapter';
import { createUnstartedStatData } from './initial-state';
import { OPENING_OWNERSHIP_KEY } from '../persistence/contracts';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

async function hostFixture(version = '5.3.0') {
  const original = { mes: '[重塑仙缘]', is_user: false, swipe_id: 0, swipes: ['[重塑仙缘]'],
    variables: [{ stat_data: createUnstartedStatData(), engine_metadata: { revision: 2 } }],
    extra: { unrelated: { note: '保留' } }, send_date: '2026-09-06' };
  const context = {
    characterId: 0, groupId: null,
    characters: [{ name: `《道渊》v${version.slice(0, 3)}`, avatar: 'card.png', chat: 'chat-one',
      data: { name: `《道渊》v${version.slice(0, 3)}`, alternate_greetings: ['[重塑仙缘]'] } }],
    chat: [clone(original)], chatMetadata: { world_info: 'shared' },
    getCurrentChatId: () => context.characters[0]!.chat,
    getRequestHeaders: () => ({ 'Content-Type': 'application/json', 'X-CSRF-Token': 'test-token' }),
    eventSource: {
      on: (event: string, listener: () => void) => { const set = events.get(event) ?? new Set(); set.add(listener); events.set(event, set); },
      removeListener: (event: string, listener: () => void) => { events.get(event)?.delete(listener); },
    },
    saveWorldInfo: async (name: string, data: unknown) => {
      await window.fetch('/api/worldinfo/edit', { method: 'POST', headers: context.getRequestHeaders(), body: JSON.stringify({ name, data }) });
    },
    saveChat: async () => {
      if (state.dropSaves) return;
      server = [{ chat_metadata: clone(context.chatMetadata) }, ...clone(context.chat)];
      if (state.throwAfterSave) throw new Error('Result lost');
    },
  };
  let server: unknown[] = [{ chat_metadata: clone(context.chatMetadata) }, clone(original)];
  const shared: OpeningWorldbook = { customRoot: { keep: true }, entries: {
    '9': { uid: 9, comment: '共享设定', content: '保留原书全文', pluginSpecific: { untouched: true }, extra: { thirdParty: 5 } },
  } };
  const books = new Map<string, OpeningWorldbook>([['shared', clone(shared)]]);
  const events = new Map<string, Set<() => void>>();
  const state = { dropSaves: false, throwAfterSave: false, failWorldWrite: false, failGenerate: false, generated: 0, reloads: 0 };
  const exposed = {
    SillyTavern: { getContext: () => context }, getCurrentMessageId: () => 0,
    fetch: async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(init.headers).toHaveProperty('X-CSRF-Token', 'test-token');
      if (url === '/api/settings/get') return { ok: true, json: async () => ({ world_names: [...books.keys()] }) };
      if (url === '/api/worldinfo/get') return { ok: true, json: async () => clone(books.get(body.name)) };
      if (url === '/api/worldinfo/edit') {
        if (state.failWorldWrite) return { ok: false };
        books.set(body.name, clone(body.data)); return { ok: true };
      }
      if (url === '/api/chats/get') {
        expect(body).toEqual({ ch_name: context.characters[0]!.name, file_name: 'chat-one', avatar_url: 'card.png' });
        return { ok: true, json: async () => clone(server) };
      }
      throw new Error(`Unexpected endpoint ${url}`);
    },
    createWorldbook: async (name: string) => { if (books.has(name)) return false; books.set(name, { entries: {} }); return true; },
    rebindChatWorldbook: async (_current: string, name: string) => { context.chatMetadata.world_info = name; await context.saveChat(); },
    setChatMessages: async (messages: { message: string; data: typeof original.variables[0]; extra: typeof original.extra }[], options: unknown) => {
      expect(options).toEqual({ refresh: 'none' });
      const update = messages[0]!; const message = context.chat[0]!;
      message.mes = update.message; message.swipes[0] = update.message;
      message.variables[0] = update.data; message.extra = update.extra;
    },
    generate: async (input: { preset_name: string; overrides: unknown }) => {
      state.generated += 1;
      expect(input.preset_name).toBe('in_use');
      expect(input.overrides).toEqual({ chat_history: { prompts: [] } });
      if (state.failGenerate) throw new Error('Model unavailable');
      return '晨光映入山门，你踏上新的旅途。';
    },
    stopGenerationById: () => {},
  };
  Object.assign(window, exposed, { TavernHelper: exposed });
  Object.assign(window.parent, exposed, { TavernHelper: exposed });
  const adapter = { ...await createTavernOpeningAdapter(window), reload: async () => { state.reloads += 1; } };
  const host = createCharacterCreatorSession(adapter, window);
  const draft = createOpeningDraft('simple');
  draft.protagonist.name = '青.禾'; draft.protagonist.gender = '女'; draft.protagonist.race = '人族';
  draft.protagonist.appearance = '青衫'; draft.protagonist.identity = '游方散修';
  draft.opening = { kind: 'fixed', text: '晨光映入山门，你踏上新的旅途。' };
  return { host, draft, books, shared, state, context, adapter, server: () => clone(server),
    notifyCurrentChat: () => { for (const listener of events.get('chat_id_changed') ?? []) listener(); },
    switchChat: () => { context.characters[0]!.chat = 'chat-two'; for (const listener of events.get('chat_id_changed') ?? []) listener(); } };
}

describe('real Tavern boundary opening flow', () => {
  it.each(['5.2.0', '5.3.0'])('persists %s first turn, MVU and a lossless private book before refresh', async (version) => {
    const f = await hostFixture(version);
    await f.host.start(f.draft, 4);
    expect(f.host.pending()).toBeNull(); expect(f.state.reloads).toBe(1);
    expect(f.books.get('shared')).toEqual(f.shared);
    const book = f.books.get(f.context.chatMetadata.world_info)!;
    expect(book.entries['9']).toEqual(f.shared.entries['9']); expect(book.customRoot).toEqual({ keep: true });
    const own = Object.values(book.entries).find((entry) => entry.comment === '开局设定')!;
    expect(own.extra).toHaveProperty(OPENING_OWNERSHIP_KEY);
    expect(own.content).toContain('游方散修');
    const saved = f.server()[1] as typeof f.context.chat[0];
    expect(saved.mes).toBe(f.draft.opening.kind === 'fixed' ? f.draft.opening.text : '');
    expect(saved.variables[0]).toHaveProperty('engine_metadata.revision', 2);
    expect(saved.variables[0]?.stat_data.主角).toMatchObject({ 姓名: '青.禾', 性别: '女', 容貌: '青衫' });
    expect(saved.extra.unrelated).toEqual({ note: '保留' }); f.host.dispose();
  });
  it('does not mutate the host when generation fails', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' }; f.state.failGenerate = true;
    await expect(f.host.start(f.draft, 4)).rejects.toThrow();
    expect([...f.books.keys()]).toEqual(['shared']); expect(f.context.chat[0]?.mes).toBe('[重塑仙缘]');
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('leaves interrupted empty books unbound and retries frozen text with a new identity', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' }; f.state.failWorldWrite = true;
    await expect(f.host.start(f.draft, 4)).rejects.toThrow();
    const old = f.host.pending()!; expect(f.books.get(old.worldbookName)).toEqual({ entries: {} });
    expect(f.context.chatMetadata.world_info).toBe('shared');
    f.state.failWorldWrite = false;
    await expect(f.host.resume()).rejects.toThrow('换一本书');
    await f.host.retryWithNewWorldbook();
    expect(f.state.generated).toBe(1); expect(f.context.chatMetadata.world_info).not.toBe(old.worldbookName);
    expect(f.books.get(old.worldbookName)).toEqual({ entries: {} }); f.host.dispose();
  });
  it('resolves a thrown save result using the independent server read', async () => {
    const f = await hostFixture(); f.state.throwAfterSave = true;
    await f.host.start(f.draft, 4);
    expect(f.state.reloads).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('shares one in-flight submission for duplicate clicks and stops on chat changes', async () => {
    const f = await hostFixture();
    let finish: ((value: string) => void) | undefined;
    f.adapter.generate = () => new Promise((resolve) => { finish = resolve; });
    f.draft.opening = { kind: 'generated', scene: '山门' };
    const first = f.host.start(f.draft, 4); expect(f.host.start(f.draft, 4)).toBe(first);
    await vi.waitFor(() => expect(finish).toBeDefined());
    f.switchChat(); finish?.('山门开启。'); await expect(first).rejects.toThrow();
    expect([...f.books.keys()]).toEqual(['shared']); expect(f.state.reloads).toBe(0); f.host.dispose();
  });
  it('rejects a marker rewritten onto progressed MVU', async () => {
    const f = await hostFixture(); f.context.chat[0]!.variables[0]!.stat_data.主角.修为 = 20;
    await expect(f.host.start(f.draft, 4)).rejects.toThrow('尚未开局');
    expect([...f.books.keys()]).toEqual(['shared']); f.host.dispose();
  });
  it('accepts optional host memory fields that native JSON persistence omits', async () => {
    const f = await hostFixture();
    Object.assign(f.context.chat[0]!, { gen_started: undefined, gen_finished: undefined });
    Object.assign(f.context.chat[0]!.extra, { gen_started: undefined, gen_finished: undefined });
    await f.host.start(f.draft, 4);
    expect(f.state.reloads).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('keeps pending text across a remount when message saving is silently dropped', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    const setMessage = f.adapter.setMessage;
    f.adapter.setMessage = async (...args) => { await setMessage(...args); f.state.dropSaves = true; };
    await expect(f.host.start(f.draft, 4)).rejects.toThrow('保存结果待确认');
    expect(f.host.pending()?.firstText).toBe('晨光映入山门，你踏上新的旅途。');
    expect(f.state.reloads).toBe(0); f.host.dispose();
    f.state.dropSaves = false; f.adapter.setMessage = setMessage;
    const resumed = createCharacterCreatorSession(f.adapter, window);
    await resumed.resume(); expect(resumed.pending()).toBeNull();
    expect(f.state.generated).toBe(1); expect(f.state.reloads).toBe(1); resumed.dispose();
  });
  it('stops before creating a book when the shared source changes during generation', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    f.adapter.generate = async () => {
      f.books.get('shared')!.entries['9']!.content = '另一窗口的改动';
      return '山门开启。';
    };
    await expect(f.host.start(f.draft, 4)).rejects.toThrow('原聊天世界书已被修改');
    expect([...f.books.keys()]).toEqual(['shared']); expect(f.state.reloads).toBe(0); f.host.dispose();
  });
  it('does not start host writes when saving the local pending record fails', async () => {
    const f = await hostFixture();
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (String(value).includes('"pending":{"attemptId"')) throw new DOMException('Full', 'QuotaExceededError');
      setItem.call(this, key, value);
    });
    await expect(f.host.start(f.draft, 4)).rejects.toThrow('空间不足');
    expect([...f.books.keys()]).toEqual(['shared']); expect(f.state.reloads).toBe(0); f.host.dispose();
  });
  it('requires reload after an external draft update and then permits normal saving', async () => {
    const f = await hostFixture(); f.host.saveDraft(f.draft, 1);
    const key = localStorage.key(0)!;
    const other = createOpeningDraft(); other.protagonist.name = '外部编辑';
    const external = JSON.stringify({ schemaVersion: 1, data: { values: other, step: 2, pending: null } });
    localStorage.setItem(key, external);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: external }));
    expect(() => f.host.saveDraft(f.draft, 1)).toThrow('另一窗口');
    expect(f.host.reloadDraft()?.values.protagonist.name).toBe('外部编辑');
    f.host.saveDraft(f.draft, 1); f.host.dispose();
  });
  it('keeps the same draft session on a native readiness event for the same chat', async () => {
    const f = await hostFixture();
    f.host.saveDraft(f.draft, 1); f.notifyCurrentChat();
    f.host.saveDraft(f.draft, 2);
    expect(f.host.reloadDraft()?.step).toBe(2);
    await f.host.start(f.draft, 4);
    expect(f.state.reloads).toBe(1); f.host.dispose();
  });
  it('clears stale pending after its durable completion marker without rewriting MVU postprocessing', async () => {
    const f = await hostFixture();
    const setItem = Storage.prototype.setItem;
    const storageFailure = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (value.includes('"pending":null') && f.context.chat[0]!.mes !== '[重塑仙缘]') throw new DOMException('Full', 'QuotaExceededError');
      setItem.call(this, key, value);
    });
    await expect(f.host.start(f.draft, 4)).rejects.toThrow('空间不足');
    expect(f.host.pending()).not.toBeNull(); expect(f.state.reloads).toBe(0);
    storageFailure.mockRestore();
    const message = f.context.chat[0]!;
    message.mes += '\n\n<StatusPlaceHolderImpl/>'; message.swipes[0] = message.mes;
    message.variables[0]!.stat_data.主角.生命 = 87;
    await f.context.saveChat(); f.host.dispose();
    const persisted = f.server(); const books = [...f.books.entries()];
    const resumed = createCharacterCreatorSession(f.adapter, window);
    await resumed.resume();
    expect(resumed.pending()).toBeNull();
    expect(f.server()).toEqual(persisted); expect([...f.books.entries()]).toEqual(books);
    expect(f.state.reloads).toBe(1); resumed.dispose();
  });
  it('uses the outer Tavern owner and shares one submission across real nested message frames', async () => {
    const f = await hostFixture();
    const iframe = document.createElement('iframe'); document.body.append(iframe);
    const frame = iframe.contentWindow!;
    const helpers = (window as unknown as { TavernHelper: object }).TavernHelper;
    Object.assign(frame.parent, helpers, { TavernHelper: helpers });
    Object.assign(frame, { SillyTavern: { getContext: () => f.context }, getCurrentMessageId: () => 0 });
    const nestedElement = frame.document.createElement('iframe'); frame.document.body.append(nestedElement);
    const nested = nestedElement.contentWindow!;
    Object.assign(nested, { SillyTavern: { getContext: () => f.context }, getCurrentMessageId: () => 0 });
    const firstAdapter = { ...await createTavernOpeningAdapter(frame), reload: f.adapter.reload };
    const nestedAdapter = await createTavernOpeningAdapter(nested);
    expect(nestedAdapter.sourceWindow === firstAdapter.sourceWindow).toBe(true);
    expect(nestedAdapter.sourceWindow === frame.parent).toBe(true);
    const firstHost = createCharacterCreatorSession(firstAdapter, frame);
    const other = createCharacterCreatorSession({ ...nestedAdapter, reload: f.adapter.reload }, nested);
    let finish: ((text: string) => void) | undefined;
    firstAdapter.generate = () => new Promise((resolve) => { finish = resolve; });
    f.draft.opening = { kind: 'generated', scene: '山门' };
    const first = firstHost.start(f.draft, 4);
    expect(other.start(f.draft, 4)).toBe(first);
    await vi.waitFor(() => expect(finish).toBeDefined()); finish?.('山门开启。');
    await first; expect(f.state.reloads).toBe(1);
    other.dispose(); firstHost.dispose(); f.host.dispose(); iframe.remove();
  });
});
