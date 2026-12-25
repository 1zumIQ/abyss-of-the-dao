import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { createMvuValidator } from './fixtures/mvu-validator';
import type { TimerHandle, TimerPort } from '@daoyuan/effect-kit/timer-port';
import { createVirtualTimers, type VirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import * as z from 'zod';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { createOpeningDraft, openingDraftSchema } from '@daoyuan/domain/opening/draft';
import { OPENING_TEXT_MAX_LENGTH } from '@daoyuan/domain/opening/contracts';
import { switchOpeningMode } from '@daoyuan/rules/opening';
import { OPENING_CORE_VERSIONS, formatCardCoreVersionLabel } from '@daoyuan/content/versioning/cards';
import { createHostOperationScope, type HostOperationScope } from '@daoyuan/tavern-runtime/host-operations';
import { createCharacterCreatorSession } from './character-creator-host';
import { createTavernOpeningAdapter, messageValues, REPLY_CONFIRMATION_TIMEOUT_MS, type OpeningMessage, type OpeningWorldbook } from './tavern-adapter';
import { createUnstartedStatData } from './initial-state';
import { OPENING_OWNERSHIP_KEY, OPENING_REPLY_KEY, OPENING_SETUP_KEY, openingChatDraftCodec, openingRecoveryCodec, openingSetupReceiptCodec } from '../persistence/contracts';
import { openingDraftKey } from '../persistence/chat-draft';
import { createOpeningRecoveryStore } from '../persistence/opening-recovery';
import { creatorFailureOf } from '../diagnostics';
import { ccText, CreatorError, type CreatorMessageKey } from '../i18n';
import rawPendingV52 from '../persistence/fixtures/chat-draft-v1-pending-5.2.0.json';
import rawPendingV53 from '../persistence/fixtures/chat-draft-v1-pending-5.3.0.json';
import { shippedHardDraw } from '../persistence/fixtures/shipped-hard-draw';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
/** A creator failure is identified by its catalog key (typed, so a removed key fails typechecking), not its English copy. */
const creatorFailure = (key: CreatorMessageKey) => ({ key });
/** Changed fields appear only in the English diagnostic, so the field path that is the point of a test is matched there. */
const changedFields = (key: CreatorMessageKey, path: string) => ({ key, message: expect.stringContaining(path) });
const SAVE_UNCONFIRMED = creatorFailure('The saved result still needs confirmation.');
const EXTERNAL_CHANGE: CreatorMessageKey = 'The target chat message was changed externally. Preserve the current record and investigate.';
const PREPARE_CHANGE: CreatorMessageKey = 'The chat changed while preparing the opening. This opening was stopped.';
const UNSAFE_REPLACE: CreatorMessageKey = 'The initial message cannot be replaced safely. The opening was stopped.';
const DRAFT_CONFLICT = creatorFailure('Another window changed the draft. Reload to continue.');
const TARGET_UNAVAILABLE = creatorFailure('The active character or chat is temporarily unavailable or changed. Wait for the chat to reload or reopen the creator.');
const serializedMvuSchema = '{"type":"object","properties":{"主角":{"type":"object"}}}';
// A card schema creates the defaults of a new named technique or fortune record,
// as in mvu-update.test.ts; the default fixture validator fills none.
const technique = z.object({ 描述: z.string().prefault(''), 类型: z.string().prefault('未知'),
  境界: z.string().prefault('未入门'), 熟练度: z.number().min(0).max(100).prefault(0) });
const namedRecordMvuSchema = z.looseObject({
  主角: z.looseObject({ 功法: z.record(z.string(), technique),
    气运: z.record(z.string(), z.object({ 效果: z.string().prefault(''), 类型: z.string().prefault('被动') })) }),
});
// A non-loopback HTTP Tavern exposes CSPRNG bytes, but no UUID or SubtleCrypto.
beforeEach(() => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  vi.stubGlobal('indexedDB', new IDBFactory());
});
/** Fixture sessions; one a failed test left running would hold its chat's opening lock. */
const sessions: { dispose(): void }[] = [];
afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  document.querySelectorAll('[role="alert"]').forEach((element) => element.remove());
});

type ObservedTimers = VirtualTimers & Readonly<{
  /**
   * Resolves when the code under test arms a timer of `delayMs`, at once if
   * one is already pending. A wait that loops through promises (a poll, a
   * deadline armed after a read) arms its timer only after earlier work, so a
   * test awaits this before `advance` instead of flushing microtasks.
   */
  armed: (delayMs: number) => Promise<void>;
}>;

/**
 * Virtual timers that also say when the code arms one. Kit request: the same
 * helper lives in tavern-runtime's host-operation fixtures, which this
 * workspace cannot import; it belongs beside `createVirtualTimers`.
 */
function createObservedTimers(): ObservedTimers {
  const virtual = createVirtualTimers();
  const delays = new Map<TimerHandle, number>();
  let waiting: { delayMs: number; resolve: () => void }[] = [];
  const port: TimerPort = {
    ...virtual.port,
    setTimeout: (callback, delayMs) => {
      const handle = virtual.port.setTimeout(() => {
        delays.delete(handle);
        callback();
      }, delayMs);
      delays.set(handle, delayMs);
      const woken = waiting.filter((wait) => wait.delayMs === delayMs);
      waiting = waiting.filter((wait) => !woken.includes(wait));
      for (const wait of woken) wait.resolve();
      return handle;
    },
    clearTimeout: (handle) => {
      delays.delete(handle);
      virtual.port.clearTimeout(handle);
    },
  };
  return {
    ...virtual,
    port,
    armed: (delayMs) => new Promise<void>((resolve) => {
      if ([...delays.values()].includes(delayMs)) resolve();
      else waiting.push({ delayMs, resolve });
    }),
  };
}

async function hostFixture(version = '5.3.0', swipeId = 0, mvuSchema?: z.ZodType) {
  const editor: { name: string | null; data: OpeningWorldbook | null } = { name: null, data: null };
  const modelRequests: string[][] = [];
  const extra = { unrelated: { note: '保留' } };
  const original = { mes: '[重塑仙缘]', is_user: false, swipe_id: swipeId, swipes: ['[重塑仙缘]', '其它备用开场'],
    variables: [
      { stat_data: createUnstartedStatData(), schema: serializedMvuSchema, initialized_lorebooks: { original: [] }, engine_metadata: { revision: 2 } },
      { stat_data: createUnstartedStatData(), schema: serializedMvuSchema, initialized_lorebooks: { original: [] }, engine_metadata: { revision: 9 } },
    ],
    swipe_info: [
      { send_date: '2026-09-06', gen_started: 100, gen_finished: 200, model: 'active-model', extra: clone(extra) },
      { send_date: '2026-09-05', gen_started: 20, gen_finished: 50, model: 'other-model', extra: { unrelated: { note: '旧开场' } } },
    ],
    extra, send_date: '2026-09-06', gen_started: 100, gen_finished: 200 };
  if (swipeId === 1) {
    original.swipes.reverse(); original.variables.reverse(); original.swipe_info.reverse();
  }
  const context = {
    characterId: 0, groupId: null,
    characters: [{ name: `《道渊》v${formatCardCoreVersionLabel(version)}`, avatar: 'card.png', chat: 'chat-one',
      data: { name: `《道渊》v${formatCardCoreVersionLabel(version)}`, alternate_greetings: ['[重塑仙缘]'] } }],
    chat: [clone(original)], chatMetadata: { world_info: 'shared' },
    getCurrentChatId: (): string | undefined => context.characters[context.characterId]?.chat,
    getRequestHeaders: () => ({ 'Content-Type': 'application/json', 'X-CSRF-Token': 'test-token' }),
    onlineStatus: 'opening-model',
    symbols: { ignore: Symbol.for('ignore') },
    extensionPrompts: {} as Record<string, { text: string; depth: number }>,
    setExtensionPrompt: (key: string, text: string, _position: number, depth: number) => { context.extensionPrompts[key] = { text, depth }; },
    /** Tavern's own turn: its reply enters the chat, MVU receives it, then Tavern saves. */
    generate: async (type: string, options: unknown) => {
      state.generated += 1;
      await context.eventSource.emit('generation_started', type, options, false);
      modelRequests.push([
        ...context.chat.filter((message) => !Reflect.get(message.extra, context.symbols.ignore)).map((message) => message.mes),
        ...Object.values(context.extensionPrompts).sort((a, b) => b.depth - a.depth).map((prompt) => prompt.text),
      ]);
      if (state.failGenerate) throw modelFailure;
      const turn = held;
      await turn?.ended;
      if (turn?.stopped) return;
      if (state.toolCall) {
        context.chat.push(createReply('先掷一次骰子。', {}));
        await state.onTool();
        // Tavern dates every message but its own tool records.
        const { send_date: _, ...record } = createReply('Tool calls: Dice', { tool_invocations: [{ name: 'roll_dice' }] });
        context.chat.push({ ...record, is_system: true } as unknown as typeof original);
        await context.eventSource.emit('tool_calls_performed', []);
        await context.saveChat();
        state.onFollowUp();
      }
      context.chat.push(createReply(state.story, { api: 'openai' })); state.appended += 1;
      if (state.dropReplySave) state.dropSaves = true;
      await context.eventSource.emit('message_received', context.chat.length - 1, type);
      await context.eventSource.emit('character_message_rendered', context.chat.length - 1, type);
      await context.saveChat();
    },
    stopGeneration: () => {
      void context.eventSource.emit('generation_stopped');
      if (held) { held.stopped = true; held.end(); }
      return true;
    },
    deleteLastMessage: async () => { context.chat.pop(); },
    eventSource: {
      async emit(event: string, ...args: unknown[]) {
        for (const listener of [...(events.get(event) ?? [])]) await listener(...args);
      },
      makeFirst: (event: string, listener: () => void) => { events.set(event, new Set([listener, ...(events.get(event) ?? [])])); },
      on: (event: string, listener: () => void) => { const set = events.get(event) ?? new Set(); set.add(listener); events.set(event, set); },
      removeListener: (event: string, listener: () => void) => { events.get(event)?.delete(listener); },
    },
    saveWorldInfo: async (name: string, data: unknown) => {
      await window.fetch('/api/worldinfo/edit', { method: 'POST', headers: context.getRequestHeaders(), body: JSON.stringify({ name, data }) });
    },
    reloadWorldInfoEditor: (name: string) => {
      if (editor.name === name) editor.data = clone(books.get(name)!);
    },
    // The public context method is saveChatConditional; Tauri validates its commit reason.
    saveChat: async (commitReason = 'mutation') => {
      if (!['mutation', 'providerBarrier', 'generationCheckpoint', 'maintenance'].includes(commitReason)) {
        throw new Error('Invalid chat commit reason');
      }
      if (state.dropSaves) return;
      const [header] = server as [{ chat_metadata?: { integrity?: string } }];
      const integrity = header.chat_metadata?.integrity;
      if (integrity !== undefined && integrity !== (context.chatMetadata as { integrity?: string }).integrity) return;
      server = [{ chat_metadata: clone(context.chatMetadata) }, ...clone(context.chat)];
      if (state.throwAfterSave) throw new Error('Result lost');
    },
  };
  let server: unknown[] = [{ chat_metadata: clone(context.chatMetadata) }, clone(original)];
  const shared: OpeningWorldbook = { customRoot: { keep: true }, entries: {
    '9': { uid: 9, comment: '共享设定', content: '保留原书全文', pluginSpecific: { untouched: true }, extra: { thirdParty: 5 } },
  } };
  const books = new Map<string, OpeningWorldbook>([['shared', clone(shared)]]);
  const events = new Map<string, Set<(...args: unknown[]) => unknown>>();
  const bindings = { global: ['unrelated-global'], character: { primary: 'main-card' as string | null, additional: ['unrelated-character'] } };
  /** A turn that has reached the model and waits for its reply. */
  let held: { ended: Promise<void>; end: () => void; stopped: boolean } | null = null;
  const holdGeneration = () => {
    let release!: () => void;
    const ended = new Promise<void>((resolve) => { release = resolve; });
    held = { ended, end: release, stopped: false };
    return {
      reached: () => vi.waitFor(() => expect(modelRequests.length).toBeGreaterThan(0), { interval: 1 }),
      release: () => { held = null; release(); },
    };
  };
  const createReply = (text: string, replyExtra: object) => ({ ...clone(original), mes: text, send_date: '2026-09-06T00:01:00.000Z', is_system: false, swipe_id: 0, swipes: [text],
    variables: [] as typeof original.variables, swipe_info: [{ extra: { ...replyExtra } }] as unknown as typeof original.swipe_info,
    extra: { ...replyExtra } as typeof original.extra });
  const state = { story: '晨光映入山门，你踏上新的旅途。', toolCall: false, onTool: async () => {}, onFollowUp: () => {}, dropSaves: false, throwAfterSave: false, failWorldWrite: false, failGenerate: false, generated: 0, reloads: 0,
    appended: 0, parsed: 0, failMvu: false, deferMvu: false, failAppend: false, throwAfterAppend: false, dropReplySave: false };
  const processReply = () => {
    const reply = context.chat.at(-1)!;
    const baseline = clone(messageValues(context.chat[0]!) as NonNullable<typeof original.variables[0]>);
    baseline.stat_data.主角.生命 -= 13;
    reply.variables = [baseline];
    if (!reply.mes.includes('<StatusPlaceHolderImpl/>')) reply.mes += '\n\n<StatusPlaceHolderImpl/>';
    reply.swipes[0] = reply.mes;
    state.parsed += 1;
  };
  events.set('message_received', new Set([() => { if (!state.failMvu && !state.deferMvu) processReply(); }]));
  const validateMvu = createMvuValidator(mvuSchema);
  const modelFailure = new Error('Model unavailable');
  const exposed = {
    eventEmit: async (_event: string, ...args: Parameters<typeof validateMvu>) => validateMvu(...args),
    toastr: { warning: (message: string) => {
      const toast = document.createElement('div'); toast.role = 'alert'; toast.textContent = message;
      document.body.append(toast);
    } },
    SillyTavern: { getContext: () => context }, getCurrentMessageId: () => 0, Mvu: {},
    fetch: async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(init.headers).toHaveProperty('X-CSRF-Token', 'test-token');
      if (url === '/api/settings/get') return { ok: true, json: async () => ({ world_names: [...books.keys()] }) };
      if (url === '/api/worldinfo/get') return { ok: true, json: async () => clone(books.get(body.name) ?? { entries: {} }) };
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
    createWorldbook: async (name: string) => {
      if (books.has(name)) return false;
      books.set(name, { entries: {} });
      editor.name = name; editor.data = clone(books.get(name)!);
      return true;
    },
    getGlobalWorldbookNames: () => bindings.global,
    rebindGlobalWorldbooks: async (names: string[]) => { bindings.global = names; },
    getCharWorldbookNames: () => bindings.character,
    rebindCharWorldbooks: async (_current: string, books: typeof bindings.character) => { bindings.character = books; },
    setChatLorebook: async () => { delete (context.chatMetadata as { world_info?: string }).world_info; await context.saveChat(); },
    createChatMessages: async (messages: { role: string; message: string; extra: OpeningMessage['extra'] }[], options: unknown) => {
      expect(options).toEqual({ insert_before: 'end', refresh: 'affected' });
      expect(messages).toHaveLength(1);
      expect(messages[0]?.role).toBe('assistant');
      if (state.failAppend) throw new Error('Native message creation failed');
      expect(context.chat).toHaveLength(1);
      const input = messages[0]!;
      context.chat.push(createReply(input.message, input.extra!)); state.appended += 1;
      await context.eventSource.emit('message_received', 1);
      if (state.dropReplySave) state.dropSaves = true;
      if (state.throwAfterAppend) throw new Error('Native creation result lost');
    },
  };
  Object.assign(window, exposed, { TavernHelper: exposed });
  Object.assign(window.parent, exposed, { TavernHelper: exposed });
  const adapter = { ...createTavernOpeningAdapter(window), reload: async () => { state.reloads += 1; } };
  const timers = createObservedTimers();
  const host = await createCharacterCreatorSession(adapter, window, { timers: timers.port });
  sessions.push(host);
  const draft = createOpeningDraft('simple');
  draft.protagonist.name = '青.禾'; draft.protagonist.gender = '女'; draft.protagonist.race = '人族';
  draft.protagonist.appearance = '青衫'; draft.protagonist.identity = '游方散修';
  draft.opening = { kind: 'fixed', text: '晨光映入山门，你踏上新的旅途。' };
  return { bindings, host, timers, draft, books, shared, state, context, adapter, modelRequests, holdGeneration, processReply, modelFailure,
    exportWorldbook: () => clone(editor.data),
    server: () => clone(server),
    replaceSavedChat: (file: unknown[]) => { server = clone(file); },
    setServerMetadata: (metadata: Record<string, unknown>) => { server[0] = { chat_metadata: clone(metadata) }; },
    notifyCurrentChat: () => { for (const listener of events.get('chat_id_changed') ?? []) listener(); },
    switchChat: () => { context.characters[0]!.chat = 'chat-two'; for (const listener of events.get('chat_id_changed') ?? []) listener(); } };
}

function captureConsoleErrors() {
  return vi.spyOn(console, 'error').mockImplementation(() => undefined);
}

type HostFixture = Awaited<ReturnType<typeof hostFixture>>;

/** Hold the final readback until the native change to the parsed reply has finished. */
function duringReplyReadback(f: HostFixture, change: () => void | Promise<void>) {
  const readChat = f.adapter.readChat;
  f.adapter.readChat = async (...args) => {
    if (f.state.parsed) {
      f.adapter.readChat = readChat;
      await change();
    }
    return readChat(...args);
  };
}

const continuation = 'The gate opened beyond the ridge.';
function continueReply(f: HostFixture) {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const tavern = frame.contentWindow as Window & typeof globalThis;
  const timestamps = { gen_started: new tavern.Date(1000), gen_finished: new tavern.Date(2000) };
  frame.remove();
  const reply = f.context.chat[1]!;
  reply.mes += `\n${continuation}`;
  reply.swipes[0] = reply.mes;
  Object.assign(reply, timestamps, { swipe_info: [{ ...timestamps, extra: reply.extra, model: 'native-continuation' }] });
}

function writeFutureCheckpoint() {
  const future = JSON.stringify({ schemaVersion: openingRecoveryCodec.schemaVersion + 1, data: { futureOpening: true } });
  const put = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, _value, key) {
    return put.call(this, future, key);
  });
  return future;
}

/** Host deadlines of the fixture's Tavern adapter. */
const HOST_TIMEOUT_MS = 20_000;
/** The interval of every host state poll. */
const POLL_INTERVAL_MS = 100;

/** Runs the MVU reply wait to its deadline once its first poll has found no parsed reply. */
async function expectMvuTimeout(f: HostFixture, operation: Promise<void>): Promise<void> {
  const failed = expect(operation).rejects.toMatchObject(
    creatorFailure('The opening reply was added. Continue the opening later to check whether MVU has finished processing it.'));
  const polls = vi.spyOn(f.adapter, 'mvuReplyReady');
  await vi.waitFor(() => expect(polls).toHaveReturnedWith(false), { interval: 1 });
  polls.mockRestore();
  f.timers.advance(REPLY_CONFIRMATION_TIMEOUT_MS);
  await failed;
}

/** Lets one host state poll run and resolves once it has read the chat target. */
async function runPoll(f: HostFixture): Promise<void> {
  const reads = vi.spyOn(f.adapter, 'identifyTarget');
  f.timers.advance(POLL_INTERVAL_MS);
  await vi.waitFor(() => expect(reads).toHaveBeenCalled(), { interval: 1 });
  reads.mockRestore();
}

/**
 * Stops a Start whose guide failed (with `failWorldWrite`) or succeeded at its
 * floor-zero save, the first write a failed guide no longer stops. The pending
 * attempt keeps its guide state for recovery tests.
 */
async function interruptSetupSave(f: Awaited<ReturnType<typeof hostFixture>>) {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(f.adapter, 'setMessage').mockRejectedValueOnce(new Error('Interrupted before the setup save'));
  await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
  return f.host.pending()!;
}

/** Rewrites a completed opening's receipt as the shipped v1 completion, which reads as the historical single-message layout. */
async function asHistoricalCompletion(f: Awaited<ReturnType<typeof hostFixture>>) {
  const { attemptId, worldbookName } = f.adapter.completedOpening()!;
  Object.assign(f.context.chat[0]!.extra, { [OPENING_OWNERSHIP_KEY]: { schemaVersion: 1, data: { attemptId, worldbookName } } });
  await f.context.saveChat();
  return { attemptId, worldbookName };
}

/** A verified opening whose checkpoint deletion failed: it is saved, and its checkpoint stays for Continue to clean up. */
async function leaveCompletedPending(f: Awaited<ReturnType<typeof hostFixture>>) {
  const storageFailure = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(() => {
    throw new DOMException('Storage unavailable', 'InvalidStateError');
  });
  const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const progress: unknown[] = [];
  const unsubscribe = f.host.subscribe((event) => { if (event.type === 'progress') progress.push(event.message); });
  await f.host.start(f.draft, 4);
  unsubscribe(); warnings.mockRestore(); storageFailure.mockRestore();
  expect(progress.at(-1)).toEqual(creatorFailure('Opening saved. This browser kept its local recovery record. Clean it up below, then refresh the chat.'));
  expect(f.host.pending()).not.toBeNull(); expect(f.state.reloads).toBe(0);
}

async function leaveAwaitingGeneration(f: Awaited<ReturnType<typeof hostFixture>>) {
  captureConsoleErrors();
  f.draft.opening = { kind: 'generated', scene: '' };
  f.state.failGenerate = true;
  await expect(f.host.start(f.draft, 4)).rejects.toBe(f.modelFailure);
  f.state.failGenerate = false;
  return f.host.pending()!;
}

async function legacyPendingData(f: Awaited<ReturnType<typeof hostFixture>>) {
  const { step, pending } = openingRecoveryCodec.decodeJson(f.host.rawDraft()!).data;
  // A browser with a historical LocalStorage draft has no IndexedDB checkpoint.
  vi.stubGlobal('indexedDB', new IDBFactory());
  const firstText = pending.firstText ?? (pending.values.opening.kind === 'fixed'
    ? pending.values.opening.text : '晨光映入山门，你踏上新的旅途。');
  const complete = Reflect.get(f.context.chat[0]!.extra, OPENING_OWNERSHIP_KEY) !== undefined;
  if (complete) {
    const message = f.context.chat[0]!;
    message.mes = firstText; message.swipes[message.swipe_id] = firstText;
    Reflect.deleteProperty(message.extra, 'type'); Reflect.deleteProperty(message.extra, 'daoyuanOpeningSetup');
    Object.assign(message.extra, { [OPENING_OWNERSHIP_KEY]: { schemaVersion: 1, data: {
      attemptId: pending.attemptId, worldbookName: pending.worldbookName,
    } } });
    f.context.chat.splice(1);
  } else {
    f.context.chat = [clone(pending.baseline.message) as typeof f.context.chat[0]];
  }
  const dropSaves = f.state.dropSaves; f.state.dropSaves = false;
  await f.context.saveChat(); f.state.dropSaves = dropSaves;
  return { step, values: pending.values, pending: { ...pending, firstText } };
}

async function persistAsV1(f: Awaited<ReturnType<typeof hostFixture>>, cardManifestHash: string) {
  const data = await legacyPendingData(f);
  const pending = data.pending;
  // Construct historical bytes from the actual frozen draft and original baseline.
  const raw = JSON.stringify({ schemaVersion: 1, data: { ...data,
    pending: { ...pending, layout: undefined, setupText: undefined, mvu: undefined, settingEntries: undefined,
      target: { ...pending.target, cardManifestHash },
      baseline: { ...pending.baseline, worldbook: clone(f.shared),
        worldbookHash: `sha256:${createHash('sha256').update(canonicalizeJson(f.shared)).digest('hex')}` },
    },
  } });
  localStorage.setItem(openingDraftKey(pending.target), raw);
  return raw;
}

function legacyGuideEntry(f: Awaited<ReturnType<typeof hostFixture>>, attemptId: string,
  content = `本聊天开局设定（人物事实）：\n${canonicalizeJson({ companions: f.draft.companions, protagonist: f.draft.protagonist })}`) {
  const { avatar, chatId } = f.adapter.identifyTarget();
  return { uid: 0, comment: '开局设定', content, extra: { daoyuanOpening: { schemaVersion: 1, data: {
    attemptId, avatar, chatId,
    retainedHash: `sha256:${createHash('sha256').update(canonicalizeJson(f.shared)).digest('hex')}`,
    settingHash: `sha256:${createHash('sha256').update(JSON.stringify(content)).digest('hex')}`,
  } } } };
}

async function resumeWithGuideEdit(edit: (book: OpeningWorldbook) => void) {
  const f = await hostFixture();
  f.draft.companions = [{ name: '明月' }];
  vi.spyOn(f.adapter, 'setMessage').mockRejectedValueOnce(new Error('Interrupted after guide creation'));
  await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
  const { attemptId, worldbookName } = f.host.pending()!;
  const book = clone(f.shared);
  book.entries['0'] = legacyGuideEntry(f, attemptId);
  f.books.set(worldbookName, book);
  await persistAsV1(f, rawPendingV53.data.pending.target.cardManifestHash);
  f.host.dispose();

  const resumed = await createCharacterCreatorSession(f.adapter, window);
  const save = f.adapter.saveChat;
  f.adapter.saveChat = async (...args) => {
    await save(...args);
    if (f.adapter.completedOpening()) edit(f.books.get(worldbookName)!);
  };
  await resumed.resume();
  expect(resumed.pending()).toBeNull();
  resumed.dispose();
  return f.books.get(worldbookName)!;
}

async function persistAsV2(f: Awaited<ReturnType<typeof hostFixture>>) {
  const data = await legacyPendingData(f);
  localStorage.setItem(openingDraftKey(data.pending.target), JSON.stringify({ schemaVersion: 2,
    data: { ...data, pending: { ...data.pending, layout: undefined, setupText: undefined, mvu: undefined } } }));
}

async function persistAsV3(f: Awaited<ReturnType<typeof hostFixture>>) {
  const data = await legacyPendingData(f);
  localStorage.setItem(openingDraftKey(data.pending.target), JSON.stringify({ schemaVersion: 3,
    data: { ...data, pending: { ...data.pending, layout: undefined, setupText: undefined } } }));
}

describe('real Tavern boundary opening flow without secure-context crypto APIs', () => {
  it.each(['fixed', 'generated'] as const)('stores setup on floor zero and parses the %s opening once on floor one', async (kind) => {
    const f = await hostFixture('5.4.2');
    if (kind === 'generated') f.draft.opening = { kind, scene: '山门' };
    await f.host.start(f.draft, 4);
    const saved = f.server() as [{ chat_metadata: object }, OpeningMessage, OpeningMessage];
    expect(saved).toHaveLength(3);
    expect(saved[1]).toMatchObject({ is_user: false, extra: { type: 'narrator' } });
    expect(saved[1].mes).toContain('身份: 游方散修');
    expect(saved[1].mes).not.toContain('[重塑仙缘]');
    expect(messageValues(saved[1]).stat_data).toMatchObject({ 主角: { 姓名: '青.禾', 生命: 100 } });
    expect(messageValues(saved[1])).toMatchObject({ schema: serializedMvuSchema, initialized_lorebooks: { original: [] } });
    expect(saved[2].mes).toContain('晨光映入山门，你踏上新的旅途。');
    expect(saved[2].mes).toContain('<StatusPlaceHolderImpl/>');
    expect(messageValues(saved[2]).stat_data).toMatchObject({ 主角: { 姓名: '青.禾', 生命: 87 } });
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1);
    if (kind === 'generated') expect(f.modelRequests[0]?.[0]).toContain('身份: 游方散修');
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each(['null inactive variables', 'empty swipe_info', 'header without chat_metadata'] as const)('starts from a saved chat shape Tavern accepts: %s', async (shape) => {
    const f = await hostFixture();
    // Tavern Helper leaves an unwritten swipe's slot null; Tavern fills absent swipe_info slots and metadata on load.
    if (shape === 'null inactive variables') (f.context.chat[0]!.variables as unknown[])[1] = null;
    if (shape === 'empty swipe_info') f.context.chat[0]!.swipe_info = [];
    await f.context.saveChat();
    if (shape === 'header without chat_metadata') f.replaceSavedChat([{ user_name: 'Player' }, ...f.server().slice(1)]);
    await f.host.start(f.draft, 4);
    const saved = f.server() as [unknown, OpeningMessage, OpeningMessage];
    expect(saved).toHaveLength(3);
    expect(saved[1]).toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    if (shape === 'empty swipe_info') expect(saved[1].swipe_info).toEqual([]);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('resumes a saved setup without reading or recreating a guide the player deleted', async () => {
    const f = await hostFixture();
    const pending = await leaveAwaitingGeneration(f);
    f.books.delete(pending.worldbookName);
    const reads = vi.spyOn(f.adapter, 'readWorldbook');
    await f.host.resume();
    expect(reads).not.toHaveBeenCalled();
    expect(f.books.has(pending.worldbookName)).toBe(false);
    expect(f.server()).toHaveLength(3);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each([['5.7.1', true], ['5.7.0', false]] as const)('judges a stored ten-candidate hard-mode checkpoint on %s by the rules it was made under', async (version, resumes) => {
    const f = await hostFixture(version);
    Object.assign(f.draft, switchOpeningMode(f.draft, 'hard').draft);
    Object.assign(f.draft.random, { spiritRootRolls: 3, spiritRootResult: shippedHardDraw(version).spiritRootResult });
    const { target } = await leaveAwaitingGeneration(f);
    const store = createOpeningRecoveryStore(window, openingDraftKey(target));
    const record = (await store.load())!;
    record.pending.values.random = shippedHardDraw(version);
    await store.save(record);
    f.host.dispose();
    const saved = f.server();
    const resumed = await createCharacterCreatorSession(f.adapter, window); sessions.push(resumed);
    if (resumes) {
      await resumed.resume();
      expect(resumed.pending()).toBeNull();
      expect(f.server()).toHaveLength(3);
    } else {
      await expect(resumed.resume()).rejects.toMatchObject(creatorFailure('The pending opening could not be verified. Preserve its original content and update the creator.'));
      expect(resumed.pending()).toEqual(record.pending);
      expect(f.server()).toEqual(saved);
    }
  });
  it('invalidates a session that started without a target once the chat changes', async () => {
    const f = await hostFixture();
    Object.assign(f.context, { characterId: undefined });
    const session = await createCharacterCreatorSession(f.adapter, window);
    expect(session.target).toBeNull();
    const events: string[] = [];
    session.subscribe((event) => { events.push(event.type); });
    Object.assign(f.context, { characterId: 0 });
    f.notifyCurrentChat();
    expect(events).toContain('target-changed');
    session.dispose(); f.host.dispose();
  });
  it('reads an opening without validating later chat messages it never uses', async () => {
    const f = await hostFixture();
    const before = f.adapter.capture();
    f.context.chat.push(clone(f.context.chat[0]!));
    f.context.chat.push({ written_by: 'another extension' } as never);

    const capture = f.adapter.capture();

    expect(capture.message).toEqual(before.message);
    expect(capture.messageCount).toBe(f.context.chat.length);
  });
  it('captures native timestamps from both windows as their saved ISO strings', async () => {
    const f = await hostFixture();
    const dates = { gen_started: runInNewContext('new Date(1000)') as Date, gen_finished: new Date(2000) };
    Object.assign(f.context.chat[0]!, dates);
    Object.assign(f.context.chat[0]!.swipe_info[0]!, dates);
    expect(f.adapter.capture().message).toEqual(clone(f.context.chat[0]!));
    f.host.dispose();
  });
  it.each([
    ['an invalid Date', new Date(NaN)],
    ['a Date that serializes to epoch milliseconds', Object.assign(new Date(2000), { toJSON: Date.prototype.getTime })],
    ['a Date with an inherited ISO formatter', new (class extends Date {
      override toISOString() { return 'custom timestamp'; }
    })(2000)],
    ['an object with a custom JSON serializer', { toJSON: () => '1970-01-01T00:00:02.000Z' }],
  ])('rejects %s when capturing opening timestamps', async (_kind, timestamp) => {
    const f = await hostFixture();
    Object.assign(f.context.chat[0]!, { gen_finished: timestamp });
    expect(() => f.adapter.capture()).toThrow(z.ZodError);
    f.host.dispose();
  });

  it('rejects an own timestamp serializer without calling its getter', async () => {
    const f = await hostFixture();
    const readSerializer = vi.fn(() => Date.prototype.toJSON);
    const timestamp = Object.defineProperty(new Date(2000), 'toJSON', { get: readSerializer });
    Object.assign(f.context.chat[0]!, { gen_finished: timestamp });

    expect(() => f.adapter.capture()).toThrow(z.ZodError);
    expect(readSerializer).not.toHaveBeenCalled();
    f.host.dispose();
  });

  it('verifies native continuation dates and receipts while preserving floor one during final readback', async () => {
    const f = await hostFixture();
    duringReplyReadback(f, async () => { continueReply(f); await f.context.saveChat(); });
    await f.host.start(f.draft, 4);

    const [, setup, reply] = f.server() as [unknown, OpeningMessage, OpeningMessage];
    const stage = openingSetupReceiptCodec.decode(setup.extra?.[OPENING_SETUP_KEY]).data;
    expect(setup.extra).toMatchObject({ [OPENING_OWNERSHIP_KEY]: { data: { ...stage, layout: 'two-message' } } });
    const dates = { gen_started: '1970-01-01T00:00:01.000Z', gen_finished: '1970-01-01T00:00:02.000Z' };
    expect(reply).toMatchObject({ ...dates, mes: expect.stringContaining(continuation), swipes: [reply.mes],
      extra: { [OPENING_REPLY_KEY]: { data: stage } },
      swipe_info: [{ ...dates, model: 'native-continuation', extra: { [OPENING_REPLY_KEY]: { data: stage } } }] });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('keeps the continued reply recoverable when another message arrives during the same readback', async () => {
    const f = await hostFixture();
    duringReplyReadback(f, async () => {
      continueReply(f);
      f.context.chat.push({ ...clone(f.context.chat[1]!), is_user: true, mes: 'Another message' });
      await f.context.saveChat();
    });
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(changedFields(PREPARE_CHANGE, '/messageCount'));
    const saved = f.server();
    expect(saved[1]).not.toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    expect(saved[2]).toMatchObject({ mes: expect.stringContaining(continuation), extra: { [OPENING_REPLY_KEY]: expect.anything() } });
    expect(f.host.pending()).not.toBeNull();
    f.context.chat.pop(); await f.context.saveChat();
    await f.host.resume();
    expect(f.server()[2]).toEqual(saved[2]);
    expect(f.state.appended).toBe(1); f.host.dispose();
  });

  it.each(['fixed', 'generated'])('keeps a %s first turn saved by another window and recovery instead of writing the page copy over it', async (kind) => {
    const f = await hostFixture();
    if (kind === 'generated') f.draft.opening = { kind: 'generated', scene: '山门' };
    Object.assign(f.context.chatMetadata, { integrity: 'chat-integrity' }); await f.context.saveChat();
    let newer: unknown[] = [];
    duringReplyReadback(f, () => {
      // Another window continued the processed reply and changed its MVU life value.
      const file = [...f.server().slice(0, 2), clone(f.context.chat[1]!)] as unknown as [unknown, OpeningMessage, OpeningMessage];
      const reply = file[2];
      reply.mes += `\n${continuation}`; reply.swipes![0] = reply.mes;
      (messageValues(reply) as { stat_data: { 主角: { 生命: number } } }).stat_data.主角.生命 = 42;
      newer = file; f.replaceSavedChat(file);
    });
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(
      changedFields('The saved first turn changed in another window. Refresh the chat, then continue the opening.', '/reply'));
    expect(f.server()).toEqual(newer);
    expect(f.server()[1]).not.toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    expect(f.host.pending()).not.toBeNull(); expect(f.state.reloads).toBe(0);

    // A refreshed page holds the saved turn, and the same opening then finishes around it.
    Object.assign(f.context.chatMetadata, { integrity: 'chat-integrity' });
    f.context.chat.splice(0, f.context.chat.length, ...clone(newer.slice(1)) as typeof f.context.chat);
    await f.host.resume();
    const [, setup, reply] = f.server() as [unknown, OpeningMessage, OpeningMessage];
    expect(setup.extra).toHaveProperty(OPENING_OWNERSHIP_KEY);
    expect(reply.mes).toContain(continuation);
    expect(messageValues(reply)).toMatchObject({ stat_data: { 主角: { 生命: 42 } } });
    expect(f.state.appended).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('finishes when the saved first turn matches the page apart from its render flags', async () => {
    const f = await hostFixture();
    duringReplyReadback(f, async () => {
      await f.context.saveChat();
      Object.assign(f.context.chat[1]!, { is_ejs_processed: [true] });
    });
    await f.host.start(f.draft, 4);
    expect(f.server()[1]).toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it.each(['initial chat read', 'guide save'])('keeps a Quick Reply selection changed on this page during the %s', async (step) => {
    const f = await hostFixture();
    const initial = { setList: [{ set: 'Default', isVisible: false }] };
    const changed = { setList: [{ set: 'Combat', isVisible: true }] };
    Object.assign(f.context.chatMetadata, { quickReply: initial });
    await f.context.saveChat();
    // Tavern updates the page first and saves it after a debounce.
    const select = () => Object.assign(f.context.chatMetadata, { quickReply: clone(changed) });
    if (step === 'initial chat read') {
      const readChat = f.adapter.readChat;
      vi.spyOn(f.adapter, 'readChat').mockImplementationOnce(async (...args) => {
        const chat = await readChat(...args);
        select();
        return chat;
      });
    } else {
      const writeWorldbook = f.adapter.writeWorldbook;
      f.adapter.writeWorldbook = async (...args) => {
        select();
        return writeWorldbook(...args);
      };
    }
    await f.host.start(f.draft, 4);
    expect(f.server()[0]).toMatchObject({ chat_metadata: { quickReply: changed } });
    expect(f.context.chatMetadata).toMatchObject({ quickReply: changed });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('keeps an author note that another session deleted while the opening guide is saved', async () => {
    const f = await hostFixture();
    Object.assign(f.context.chatMetadata, { note_prompt: 'Saved author note' });
    await f.context.saveChat();
    const writeWorldbook = f.adapter.writeWorldbook;
    f.adapter.writeWorldbook = async (...args) => {
      const [header] = f.server() as [{ chat_metadata: Record<string, unknown> }];
      Reflect.deleteProperty(header.chat_metadata, 'note_prompt');
      f.setServerMetadata(header.chat_metadata);
      return writeWorldbook(...args);
    };
    await f.host.start(f.draft, 4);
    expect(f.server()[0]).not.toHaveProperty(['chat_metadata', 'note_prompt']);
    expect(f.context.chatMetadata).not.toHaveProperty('note_prompt');
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it.each(['fails', 'succeeds'])('keeps the saved opening when the final native chat read %s', async (outcome) => {
    const f = await hostFixture();
    const native = createTavernOpeningAdapter(window);
    Object.assign(f.adapter, { reload: async (scope: HostOperationScope) => { f.state.reloads += 1; await native.reload(scope); } });
    Object.assign(f.context.chatMetadata, { integrity: 'loaded-slug' });
    await f.context.saveChat();
    const greeting = clone(f.context.chat[0]!);
    // Stock Tavern: a failed read leaves the page empty, then saves the card greeting.
    // The server accepts a save only under the slug of the file it replaces.
    Object.assign(f.context, { reloadCurrentChat: async () => {
      f.context.chat.length = 0;
      const response = outcome === 'fails' ? { ok: false } : { ok: true, json: async () => f.server() };
      if (response.ok) {
        const [header, ...messages] = await (response as { json: () => Promise<unknown[]> }).json() as [{ chat_metadata: Record<string, unknown> }, ...typeof f.context.chat];
        Object.assign(f.context, { chatMetadata: header.chat_metadata });
        f.context.chat.push(...messages);
        return;
      }
      f.context.chat.push(clone(greeting));
      const [saved] = f.server() as [{ chat_metadata: { integrity?: string } }];
      if (saved.chat_metadata.integrity !== (f.context.chatMetadata as { integrity?: string }).integrity) return;
      await f.context.saveChat();
    } });
    await f.host.start(f.draft, 4);
    const file = f.server() as [{ chat_metadata: Record<string, unknown> }, OpeningMessage, OpeningMessage];
    expect(file).toHaveLength(3);
    expect(file[0].chat_metadata).toHaveProperty('integrity', 'loaded-slug');
    expect(file[1].extra).toHaveProperty(OPENING_OWNERSHIP_KEY);
    expect(file[2].extra).toHaveProperty(OPENING_REPLY_KEY);
    expect(f.state.reloads).toBe(1);
    if (outcome === 'succeeds') expect(f.context.chatMetadata).toHaveProperty('integrity', 'loaded-slug');
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it.each(['saved', 'unsaved', 'server-only', 'debounced'])('preserves a %s chat-scoped Quick Reply link across a fixed opening and reload', async (timing) => {
    const f = await hostFixture();
    const selected = { name: 'Default' };
    const link: unknown = runInNewContext(`new class QuickReplySetLink {
      set = selected; isVisible = false; onUpdate = () => {}; settingsDom = document.createElement('div');
      toJSON() { return { set: this.set.name, isVisible: this.isVisible }; }
    }()`, { selected, document });
    Object.assign(f.context.chatMetadata, { quickReply: { setList: [link] } });
    if (timing === 'saved' || timing === 'server-only') await f.context.saveChat();
    if (timing === 'server-only') Reflect.deleteProperty(f.context.chatMetadata, 'quickReply');
    if (timing === 'debounced') {
      f.setServerMetadata({ ...f.context.chatMetadata, quickReply: { setList: [] } });
      f.timers.port.setTimeout(() => { void f.context.saveChat(); }, 1_000);
    }
    const started = f.host.start(f.draft, 4);
    if (timing === 'debounced') {
      // The grace wait polls until Tavern's debounced save has had time to land.
      await f.timers.armed(POLL_INTERVAL_MS);
      f.timers.advance(3_000);
    }
    await started;

    const header = f.server()[0] as { chat_metadata: { quickReply: unknown } };
    const saved = header.chat_metadata.quickReply;
    expect(f.context.chatMetadata).toHaveProperty('quickReply', saved);
    expect(saved).toEqual({ setList: [{ set: selected.name, isVisible: false }] });
    expect(f.state.generated).toBe(0);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it.each(['still different', 'changed on the server', 'cancelled'])('preserves both Quick Reply selections when the wait is %s', async (outcome) => {
    const f = await hostFixture();
    const original = { setList: [] };
    const selected = { setList: [{ set: 'Default', isVisible: false }] };
    const competing = { setList: [{ set: 'Default', isVisible: true }] };
    f.setServerMetadata({ ...f.context.chatMetadata, quickReply: original });
    Object.assign(f.context.chatMetadata, { quickReply: selected });
    const saves = vi.spyOn(f.context, 'saveChat');
    const checkpoint = vi.spyOn(IDBObjectStore.prototype, 'put');
    const started = f.host.start(f.draft, 4).catch((error: unknown) => error);
    await f.timers.armed(POLL_INTERVAL_MS);
    f.timers.advance(500);
    if (outcome === 'changed on the server') f.setServerMetadata({ ...f.context.chatMetadata, quickReply: competing });
    if (outcome === 'cancelled') expect(f.host.cancel()).toBe(true);
    f.timers.advance(3_000);

    const error = await started;
    expect(error).toMatchObject(outcome === 'cancelled' ? { ending: 'cancelled' } :
      changedFields('The Quick Reply selection differs from the saved chat. Check the selection and try again.', '/chatMetadata/quickReply'));
    expect(f.context.chatMetadata).toHaveProperty('quickReply', selected);
    expect(f.server()[0]).toHaveProperty('chat_metadata.quickReply', outcome === 'changed on the server' ? competing : original);
    expect([...f.books.keys()]).toEqual(['shared']);
    expect(checkpoint).not.toHaveBeenCalled(); expect(saves).not.toHaveBeenCalled();
    expect(f.state.generated).toBe(0); f.host.dispose();
  });

  it('measures the 64 permitted metadata levels from the same root in memory and on disk', async () => {
    const f = await hostFixture();
    let nested: unknown = null;
    for (let i = 0; i < 63; i += 1) nested = [nested];
    Object.assign(f.context.chatMetadata, { extension: nested });
    await f.context.saveChat();
    const live = f.adapter.capture();
    const saved = await f.adapter.readChat(createHostOperationScope({ operation: 'read chat' }), live.target);
    expect(live.metadata.extension).toEqual(nested);
    expect(saved.metadata).toEqual(live.metadata);
    f.host.dispose();
  });

  it('applies the live metadata depth limit to a server-only field before checkpointing or writing', async () => {
    const f = await hostFixture();
    captureConsoleErrors();
    let nested: unknown = null;
    for (let i = 0; i < 69; i += 1) nested = [nested];
    f.setServerMetadata({ ...f.context.chatMetadata, extension: nested });
    const checkpoint = vi.spyOn(IDBObjectStore.prototype, 'put');
    const saves = vi.spyOn(f.context, 'saveChat');
    const error = await f.host.start(f.draft, 4).catch((failure: unknown) => failure);
    const { diagnostic } = creatorFailureOf(error, 'The operation did not complete. Retry.', { operation: 'start-opening', outcome: 'chat-unchanged' });
    expect(diagnostic).toContain('chatFile[0].chat_metadata[<key>]');
    expect(diagnostic).toContain('Maximum JSON nesting depth exceeded');
    expect(checkpoint).not.toHaveBeenCalled(); expect(saves).not.toHaveBeenCalled();
    expect([...f.books.keys()]).toEqual(['shared']);
    expect(f.server()[1]).not.toHaveProperty(['extra', OPENING_SETUP_KEY]);
    f.host.dispose();
  });

  // Continue either saves the reply again before clearing the checkpoint, or stops with the checkpoint kept.
  it.each([
    ['missing setup receipt', `/message/extra/${OPENING_SETUP_KEY}`, 'kept'], ['third message', '/messageCount', null],
    ['reply without MVU variables', '/reply/variables', 'saved'], ['missing reply', '/messageCount', 'saved'],
    ['reply without its ownership receipt', '/reply', 'kept'], ['reply without its MVU marker', '/reply/mes', 'saved'],
  ] as const)('reports a %s from the final native save and preserves the reply for recovery', async (change, path, resumed) => {
    const f = await hostFixture();
    const save = f.context.saveChat;
    const furtherSaves = vi.fn(save);
    f.context.saveChat = async (...args) => {
      if (!Object.hasOwn(f.context.chat[0]!.extra, OPENING_OWNERSHIP_KEY)) return save(...args);
      f.context.saveChat = furtherSaves;
      const live = f.context.chat;
      f.context.chat = clone(live);
      if (change === 'missing setup receipt') Reflect.deleteProperty(f.context.chat[0]!.extra, OPENING_SETUP_KEY);
      else if (change === 'reply without MVU variables') Object.assign(f.context.chat[1]!, { variables: [{}] });
      else if (change === 'missing reply') f.context.chat.pop();
      else if (change === 'reply without its ownership receipt') Reflect.deleteProperty(f.context.chat[1]!.extra, OPENING_REPLY_KEY);
      else if (change === 'reply without its MVU marker') {
        const reply = f.context.chat[1]!;
        reply.mes = reply.mes.replace('<StatusPlaceHolderImpl/>', '');
        reply.swipes = reply.swipes.map((swipe) => swipe.replace('<StatusPlaceHolderImpl/>', ''));
      }
      else f.context.chat.push({ ...clone(live[1]!), is_user: true, mes: 'Next turn' });
      try { await save(...args); } finally { f.context.chat = live; }
    };
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(changedFields('The saved result still needs confirmation.', path));
    const pending = f.host.pending()!;
    const durable = createOpeningRecoveryStore(window, openingDraftKey(pending.target));
    expect((await durable.load())?.pending).toEqual(pending);
    expect(f.state.appended).toBe(1); expect(f.state.reloads).toBe(0);
    expect(furtherSaves).not.toHaveBeenCalled();
    // The completion receipt alone is not a verified save: recovery still confirms it.
    expect(f.host.savedPending()).toBe(false);
    if (resumed === null) { f.host.dispose(); return; }
    await expect(f.host.inspectRecoveryAction()).resolves.toBe('continue');
    if (resumed === 'kept') {
      await expect(f.host.resume()).rejects.toMatchObject({ name: 'CreatorError' });
      expect((await durable.load())?.pending).toEqual(pending);
      expect(furtherSaves).not.toHaveBeenCalled();
    } else {
      await f.host.resume();
      expect(await durable.load()).toBeNull();
      expect(f.server()[2]).toHaveProperty(['extra', OPENING_REPLY_KEY, 'data', 'attemptId'], pending.attemptId);
      expect(f.server()[2]).toHaveProperty('mes', expect.stringContaining('<StatusPlaceHolderImpl/>'));
    }
    f.host.dispose();
  });

  it('renders authored setup facts literally while preserving their original bytes in the model context', async () => {
    const f = await hostFixture();
    const macro = '{{setglobalvar::opening_probe::1}}';
    const authoredAppearance = '<img src="https://example.test/avatar.png"><style>body{display:none}</style>\n```html\n<b>literal</b>\n```';
    f.draft.protagonist.identity = `游方散修 ${macro}`;
    f.draft.protagonist.appearance = authoredAppearance;
    f.draft.opening = { kind: 'generated', scene: '[山门] ~清晨~' };
    Object.assign(f.context.chat[0]!.extra, { display_text: '<img src="stale-active.png">' });
    Object.assign(f.context.chat[0]!.swipe_info[0]!.extra, { display_text: '<style>stale active override</style>' });
    Object.assign(f.context.chat[0]!.swipe_info[1]!.extra, { display_text: 'Untouched inactive display override' });
    await f.context.saveChat();
    const inactive = clone(f.context.chat[0]!.swipe_info[1]!.extra);
    let pendingMessage = ''; let rawSetup = '';
    const generate = f.adapter.generateReply;
    f.adapter.generateReply = async (...args) => {
      expect(f.context.chat[0]!.extra).not.toHaveProperty('display_text');
      pendingMessage = f.context.chat[0]!.mes; rawSetup = args[1];
      expect(f.host.pending()).toMatchObject({ layout: 'two-message', setupText: rawSetup });
      return generate(...args);
    };
    await f.host.start(f.draft, 4);
    const setup = f.server()[1] as OpeningMessage;
    expect(f.modelRequests[0]?.[0]).toBe(rawSetup);
    expect(rawSetup).toContain(macro); expect(rawSetup).toContain(authoredAppearance);
    expect(setup.extra).not.toHaveProperty('display_text');
    expect(setup.mes).not.toContain('{{'); expect(pendingMessage).not.toContain('{{');
    const rendered = new DOMParser().parseFromString(setup.mes, 'text/html');
    expect(rendered.body.textContent).toBe(rawSetup);
    expect(rendered.querySelectorAll('img, style')).toHaveLength(0);
    expect(rendered.body.textContent).toContain(macro);
    const pending = new DOMParser().parseFromString(pendingMessage, 'text/html');
    expect(pending.querySelectorAll('img, style')).toHaveLength(0);
    expect(pending.querySelector('pre')?.textContent).toBe(rawSetup);
    expect(pending.body.textContent).toBe(`${rawSetup}\n\n[重塑仙缘]`);
    const book = [...f.books.entries()].find(([name]) => name.startsWith('道渊开局 · '))![1];
    const facts = Object.values(book.entries).map((entry) => entry.content).join('\n');
    expect(facts).toContain(macro); expect(facts).toContain(authoredAppearance);
    expect((setup.swipe_info as { extra: Record<string, unknown> }[])[0]!.extra).not.toHaveProperty('display_text');
    expect((setup.swipe_info as { extra: Record<string, unknown> }[])[1]!.extra).toEqual(inactive);
    f.host.dispose();
  });
  it('retains the saved setup and resumes generation after model failure', async () => {
    const errors = captureConsoleErrors();
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    f.state.failGenerate = true;
    await expect(f.host.start(f.draft, 4)).rejects.toBe(f.modelFailure);
    expect(f.server()).toHaveLength(2);
    expect((f.server()[1] as OpeningMessage).mes).toContain('身份: 游方散修');
    expect(f.host.pending()).toMatchObject({ layout: 'two-message', firstText: null });
    expect(f.state.appended).toBe(0);
    f.state.failGenerate = false; f.host.dispose();
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    expect(await resumed.inspectRecoveryAction()).toBe('generate');
    await resumed.resume();
    expect(f.state.generated).toBe(2); expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1);
    expect(resumed.pending()).toBeNull(); resumed.dispose();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern opening start failed'), expect.anything());
  });
  it('keeps a blank generated result available for regeneration', async () => {
    captureConsoleErrors();
    const f = await hostFixture();
    f.draft.opening = { kind: 'generated', scene: '' };
    f.state.story = ' \t\n';
    const error = await f.host.start(f.draft, 4).catch((error: unknown) => error);
    expect(creatorFailureOf(error, 'The operation did not complete. Retry.', { operation: 'start-opening', outcome: 'opening-pending' }))
      .toMatchObject({ reason: 'unexpected-error', outcome: 'opening-awaiting-generation',
        diagnostic: expect.stringContaining('Host operation: generate') });
    expect(f.server()).toHaveLength(2);
    expect(await f.host.inspectRecoveryAction()).toBe('generate');
    f.host.dispose();
  });

  it('rejects a blank fixed opening before saving its setup', async () => {
    const f = await hostFixture();
    f.draft.opening = { kind: 'fixed', text: ' \n' };
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject({ code: 'openingTextEmpty' });
    expect(f.host.pending()).toBeNull();
    expect((f.server()[1] as OpeningMessage).extra).not.toHaveProperty('daoyuanOpeningSetup');
    f.host.dispose();
  });

  it.each([
    ['oversized text', '字'.repeat(OPENING_TEXT_MAX_LENGTH + 1), 'openingTextTooLong'],
    ['creator placeholder', '[重塑仙缘]', 'openingTextCreatorPlaceholder'],
  ])('keeps generated %s out of the chat', async (_label, text, code) => {
    const f = await hostFixture();
    f.draft.opening = { kind: 'generated', scene: '' };
    f.state.story = text;
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject({ code });
    expect(f.host.pending()).not.toBeNull();
    expect(f.context.chat).toHaveLength(1); expect(f.server()).toHaveLength(2);
    f.host.dispose();
  });

  it('restores the saved setup to stale live memory before generating the reply', async () => {
    const f = await hostFixture();
    const raw = clone(f.context.chat[0]!);
    const pending = await leaveAwaitingGeneration(f);
    Object.assign(f.context.chatMetadata, { note_prompt: 'Saved author note' });
    Reflect.deleteProperty(f.context.chatMetadata, 'world_info');
    await f.context.saveChat();
    f.context.chat[0] = raw;
    Object.assign(raw, { is_ejs_processed: [true] });
    Object.assign(f.context.chatMetadata, { note_prompt: 'Stale author note', world_info: 'stale', lastInContextMessageId: 17 });
    const generate = f.adapter.generateReply;
    f.adapter.generateReply = async (...args) => {
      const { message, metadata } = f.adapter.capture();
      expect(message).toMatchObject({ extra: { [OPENING_SETUP_KEY]: { data: { attemptId: pending.attemptId } } }, is_ejs_processed: [true] });
      expect(metadata.note_prompt).toBe('Saved author note');
      expect(f.context.chatMetadata).not.toHaveProperty('world_info');
      expect(f.context.chatMetadata).toHaveProperty('lastInContextMessageId', 17);
      return generate(...args);
    };
    await f.host.resume();
    expect(messageValues(f.server()[2] as OpeningMessage)).toMatchObject({ schema: serializedMvuSchema, stat_data: { 主角: { 姓名: f.draft.protagonist.name } } });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('repairs stale floor zero beside an already parsed owned reply without restoring a deleted binding', async () => {
    const f = await hostFixture();
    const original = clone(f.context.chat[0]!);
    f.state.dropReplySave = true;
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
    f.state.dropReplySave = false; f.state.dropSaves = false;
    // The final save was dropped. Persist just the unfinished setup and parsed reply.
    f.context.chat[0] = f.server()[1] as typeof original;
    Reflect.deleteProperty(f.context.chatMetadata, 'world_info');
    await f.context.saveChat();
    f.context.chat[0] = original; f.context.chatMetadata.world_info = 'stale';
    await f.host.resume();
    expect(f.host.pending()).toBeNull();
    expect(f.server()[0]).not.toHaveProperty('chat_metadata.world_info');
    expect(f.server()[1]).toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    expect(f.state.appended).toBe(1); f.host.dispose();
  });

  it('accepts an edited guide without a root receipt once floor zero proves the first save', async () => {
    const f = await hostFixture();
    const pending = await leaveAwaitingGeneration(f);
    const edited = { entries: { '0': { uid: 0, content: 'Edited guide' } } };
    f.books.set(pending.worldbookName, clone(edited));
    await f.host.resume();
    expect(f.books.get(pending.worldbookName)).toEqual(edited);
    expect(f.server()).toHaveLength(3);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('resumes a saved setup after native reload appends its floor-zero status marker', async () => {
    const errors = captureConsoleErrors();
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    f.context.chat[0]!.variables[0]!.stat_data.主角.修为 = 20;
    await f.context.saveChat(); f.state.failGenerate = true;
    await expect(f.host.start(f.draft, 4)).rejects.toBe(f.modelFailure);
    const setup = f.context.chat[0]!;
    const variables = clone(messageValues(setup));
    setup.mes += '\n\n<StatusPlaceHolderImpl/>'; setup.swipes[setup.swipe_id] = setup.mes;
    await f.context.saveChat(); f.host.dispose(); f.state.failGenerate = false;
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume();
    expect(messageValues(f.context.chat[0]!)).toEqual(variables);
    expect(messageValues(f.context.chat[1]!).stat_data).toMatchObject({ 主角: { 修为: 20, 生命: 87 } });
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1);
    expect(resumed.pending()).toBeNull(); resumed.dispose();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern opening start failed'), expect.anything());
  });
  it('recovers an appended parsed reply after its native result is lost without repeating MVU', async () => {
    const f = await hostFixture(); f.state.throwAfterAppend = true;
    await f.host.start(f.draft, 4);
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1);
    expect(messageValues(f.context.chat[1]!).stat_data).toMatchObject({ 主角: { 生命: 87 } });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('waits for native MVU processing that finishes after assistant message creation returns', async () => {
    const f = await hostFixture(); f.state.deferMvu = true;
    const append = f.adapter.appendReply; let nativeReturned = false;
    f.adapter.appendReply = async (...args) => { await append(...args); nativeReturned = true; };
    let settled = false;
    const started = f.host.start(f.draft, 4).finally(() => { settled = true; });
    await vi.waitFor(() => expect(nativeReturned).toBe(true));
    expect(settled).toBe(false); expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(0);
    expect(f.host.pending()).not.toBeNull();
    await f.timers.armed(POLL_INTERVAL_MS);
    f.processReply(); f.timers.advance(POLL_INTERVAL_MS); await started;
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1);
    expect(messageValues(f.context.chat[1]!).schema).toBe(serializedMvuSchema);
    expect(messageValues(f.context.chat[1]!).stat_data).toMatchObject({ 主角: { 生命: 87 } });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('keeps the opening pending when its live MVU data disappears before finalization', async () => {
    const f = await hostFixture();
    const readChat = f.adapter.readChat;
    f.adapter.readChat = async (...args) => {
      const saved = await readChat(...args);
      if (f.state.parsed) delete messageValues(f.context.chat[1]!).schema;
      return saved;
    };
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(
      creatorFailure('The opening reply was added. Continue the opening later to check whether MVU has finished processing it.'));
    expect(f.context.chat[0]!.extra).not.toHaveProperty(OPENING_OWNERSHIP_KEY);
    expect(f.host.pending()).not.toBeNull();
    f.host.dispose();
  });
  it('rejects partial MVU initialization without a schema before writing chat or worldbooks', async () => {
    const f = await hostFixture();
    Reflect.deleteProperty(f.context.chat[0]!.variables[0]!, 'schema');
    await f.context.saveChat(); const persisted = f.server();
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(
      creatorFailure('MVU variables for this opening are not initialized. Check MVU and the variable script before retrying.'));
    expect(f.server()).toEqual(persisted); expect([...f.books.keys()]).toEqual(['shared']);
    expect(f.state.generated).toBe(0); expect(f.state.appended).toBe(0);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('retains initialized MVU baseline metadata when its native save has not reached the server', async () => {
    const f = await hostFixture(); const readChat = f.adapter.readChat;
    f.adapter.readChat = async (...args) => {
      const result = await readChat(...args);
      if (!result.message.extra?.daoyuanOpeningSetup) {
        const data = messageValues(result.message);
        Reflect.deleteProperty(data, 'schema'); Reflect.deleteProperty(data, 'initialized_lorebooks');
        Reflect.deleteProperty(data, 'engine_metadata'); data.serverExtension = { revision: 8 };
      }
      return result;
    };
    await f.host.start(f.draft, 4);
    const setup = messageValues(f.context.chat[0]!); const reply = messageValues(f.context.chat[1]!);
    for (const variables of [setup, reply]) {
      expect(variables).toMatchObject({ schema: serializedMvuSchema, initialized_lorebooks: { original: [] },
        serverExtension: { revision: 8 } });
      expect(variables).not.toHaveProperty('engine_metadata');
    }
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('keeps an unparsed native reply pending and finishes after a manual MVU retry without appending it again', async () => {
    const errors = captureConsoleErrors();
    const f = await hostFixture(); f.state.failMvu = true;
    await expectMvuTimeout(f, f.host.start(f.draft, 4));
    const pending = f.host.pending();
    expect(pending).not.toBeNull(); expect(f.context.chat).toHaveLength(2);
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(0);
    await expectMvuTimeout(f, f.host.resume());
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(0);
    f.processReply(); await f.context.saveChat();
    await f.host.resume();
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern opening start failed'), expect.anything());
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern opening resume failed'), expect.anything());
  });
  it('reuses a parsed local reply after its server save is dropped', async () => {
    const f = await hostFixture(); f.state.dropReplySave = true;
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1);
    expect(f.server()).toHaveLength(2); expect(f.context.chat).toHaveLength(2);
    f.state.dropSaves = false; f.state.dropReplySave = false;
    await f.host.resume();
    expect(f.server()).toHaveLength(3); expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it.each(['receipt', 'role'] as const)('preserves an externally replaced reply %s instead of completing or appending again', async (changed) => {
    const errors = captureConsoleErrors();
    const f = await hostFixture(); f.state.failMvu = true;
    await expectMvuTimeout(f, f.host.start(f.draft, 4));
    const reply = f.context.chat[1]!;
    if (changed === 'receipt') Reflect.deleteProperty(reply.extra, 'daoyuanOpeningReply');
    else reply.is_user = true;
    await f.context.saveChat();
    const persisted = f.server(); const pending = f.host.pending();
    await expect(f.host.resume()).rejects.toMatchObject(creatorFailure(EXTERNAL_CHANGE));
    expect(f.server()).toEqual(persisted); expect(f.host.pending()).toEqual(pending);
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(0); f.host.dispose();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern opening start failed'), expect.anything());
  });
  it.each(['edit', 'delete'] as const)('clears completed recovery after a later %s of the reply without rewriting gameplay', async (change) => {
    const f = await hostFixture(); await leaveCompletedPending(f);
    const continuation = clone(f.context.chat[1]!);
    if (change === 'edit') {
      f.context.chat[1]!.mes = '用户改写的第一轮'; f.context.chat[1]!.swipes[0] = '用户改写的第一轮';
      f.context.chat[1]!.variables[0]!.stat_data.主角.生命 = 72;
    } else f.context.chat.splice(1, 1);
    f.context.chat.push({ ...clone(continuation), mes: '我继续前往山门。', is_user: true });
    f.context.chat.push({ ...clone(continuation), mes: '山门缓缓开启。' });
    await f.context.saveChat(); f.host.dispose();
    const persisted = f.server(); const books = clone([...f.books.entries()]);
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume();
    expect(resumed.pending()).toBeNull(); expect(f.server()).toEqual(persisted);
    expect([...f.books.entries()]).toEqual(books);
    expect(f.state.appended).toBe(1); expect(f.state.parsed).toBe(1); expect(f.state.reloads).toBe(0);
    resumed.dispose();
  });
  it.each([
    ...(['an edited reply', 'a deleted reply', 'a lost setup receipt'] as const).map((change) => ['the same page', change] as const),
    ...(['an edited reply', 'a deleted reply'] as const).map((change) => ['a remounted panel', change] as const),
  ])('cleans up a verified opening in %s without writing the chat, given %s', async (frame, change) => {
    const f = await hostFixture(); await leaveCompletedPending(f);
    let host = f.host;
    if (frame === 'a remounted panel') {
      f.host.dispose();
      host = await createCharacterCreatorSession(f.adapter, window); sessions.push(host);
      // The remounted panel offers cleanup from the full server copy, before the player changes the reply.
      await expect(host.inspectRecoveryAction()).resolves.toBe('clean-up');
      expect(host.savedPending()).toBe(true);
    }
    if (change === 'an edited reply') {
      f.context.chat[1]!.mes = '用户改写的第一轮'; f.context.chat[1]!.swipes[0] = '用户改写的第一轮';
    } else if (change === 'a deleted reply') f.context.chat.splice(1, 1);
    else Reflect.deleteProperty(f.context.chat[0]!.extra, OPENING_SETUP_KEY);
    await f.context.saveChat();
    const persisted = f.server(); const saves = vi.spyOn(f.context, 'saveChat');
    const pending = host.pending()!;
    await expect(host.inspectRecoveryAction()).resolves.toBe('clean-up');
    const durable = createOpeningRecoveryStore(window, openingDraftKey(pending.target));
    if (change === 'a lost setup receipt') {
      await expect(host.resume()).rejects.toMatchObject(changedFields(
        'The target chat message was changed externally. Preserve the current record and investigate.', `/message/extra/${OPENING_SETUP_KEY}`));
      expect((await durable.load())?.pending).toEqual(pending);
    } else {
      await host.resume();
      expect(host.pending()).toBeNull(); expect(await durable.load()).toBeNull();
    }
    expect(f.server()).toEqual(persisted); expect(saves).not.toHaveBeenCalled();
    expect(f.state.appended).toBe(1); expect(f.state.reloads).toBe(0);
    host.dispose();
  });
  it('exports the saved opening guide through the selected native editor', async () => {
    const f = await hostFixture();
    await f.host.start(f.draft, 4);
    const book = [...f.books.entries()].find(([key]) => key.startsWith('道渊开局 · '))![1];
    expect(f.exportWorldbook()).toEqual(book);
    f.host.dispose();
  });
  it.each([false, true])('preserves native generation metadata when its native save has completed=%s', async (saved) => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    Object.assign(f.context.chatMetadata, { timedWorldInfo: { sticky: {}, cooldown: {} } });
    await f.context.saveChat();
    const generate = f.adapter.generateReply;
    const timedWorldInfo = { sticky: { event: { start: 0, end: 2, protected: true } }, cooldown: {} };
    f.adapter.generateReply = async (...args) => {
      Object.assign(f.context.chatMetadata, { timedWorldInfo, authorNote: '玩家补充的设定' });
      if (saved) await f.context.saveChat();
      return generate(...args);
    };
    await f.host.start(f.draft, 4);
    expect(f.server()[0]).toMatchObject({ chat_metadata: { timedWorldInfo, authorNote: '玩家补充的设定' } });
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining('晨光映入山门，你踏上新的旅途。') });
    expect(f.state.generated).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('preserves native expiry of all timed worldbook effects before their native save', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    Object.assign(f.context.chatMetadata, { timedWorldInfo: {
      sticky: { expired: { start: 0, end: 0, protected: false } }, cooldown: {},
    } });
    await f.context.saveChat();
    const generate = f.adapter.generateReply;
    f.adapter.generateReply = async (...args) => {
      Object.assign(f.context.chatMetadata, { timedWorldInfo: { sticky: {}, cooldown: {} } });
      return generate(...args);
    };
    await f.host.start(f.draft, 4);
    expect((f.server()[0] as { chat_metadata: { timedWorldInfo: object } }).chat_metadata.timedWorldInfo)
      .toEqual({ sticky: {}, cooldown: {} });
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining('晨光映入山门，你踏上新的旅途。') });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('stops when a new local message appears during generation', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    const generate = f.adapter.generateReply; let persisted: unknown[] = [];
    f.adapter.generateReply = async (...args) => {
      await generate(...args); persisted = f.server();
      f.context.chat.push({ ...clone(f.context.chat[0]!), mes: '生成期间发送的消息', is_user: true });
    };
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(changedFields(PREPARE_CHANGE, '/messageCount'));
    expect(f.context.chat[2]?.mes).toBe('生成期间发送的消息');
    expect(f.server()).toEqual(persisted);
    expect(f.host.pending()).not.toBeNull(); f.host.dispose();
  });
  it.each([
    { changed: 'first-turn text', path: '/message/mes' },
    { changed: 'continuation', path: '/messageCount' },
  ])('does not overwrite a server-only $changed that arrives during generation', async ({ changed, path }) => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    f.setServerMetadata({ ...f.context.chatMetadata, integrity: 'chat-integrity' });
    Object.assign(f.context.chatMetadata, { integrity: 'chat-integrity' });
    const model = f.holdGeneration();
    const started = expect(f.host.start(f.draft, 4)).rejects.toMatchObject(changedFields(EXTERNAL_CHANGE, path));
    await model.reached();
    const persisted = f.server() as [unknown, typeof f.context.chat[0], ...unknown[]];
    if (changed === 'first-turn text') persisted[1].mes = '另一窗口已写入的首楼';
    else persisted.push({ ...clone(persisted[1]), mes: '另一窗口的新消息', is_user: true });
    f.replaceSavedChat(persisted);
    model.release();
    await started;
    expect(f.server()).toEqual(persisted);
    expect(f.host.pending()).not.toBeNull(); f.host.dispose();
  });
  /** Another window adds a note and an alternate swipe to the saved chat. */
  const NOTE = '另一窗口的注释'; const SWIPE = '另一窗口的备用开场';
  const editSavedChat = (f: HostFixture) => {
    const file = f.server() as [{ chat_metadata: Record<string, unknown> }, typeof f.context.chat[0], ...unknown[]];
    file[0].chat_metadata.note_prompt = NOTE; file[1].swipes[1] = SWIPE;
    f.replaceSavedChat(file);
  };
  const savedEdits = (f: HostFixture) => {
    const file = f.server() as [{ chat_metadata: Record<string, unknown> }, typeof f.context.chat[0]];
    return [file[0].chat_metadata.note_prompt, file[1].swipes[1]];
  };
  it('keeps another window\'s edits made between a tool call and the reply', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    f.state.toolCall = true; f.state.onFollowUp = () => { editSavedChat(f); };
    await f.host.start(f.draft, 4);
    expect(savedEdits(f)).toEqual([NOTE, SWIPE]);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each(['during the follow-up request', 'before the final save'])('keeps another window\'s edit of the tool messages made %s', async (moment) => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    f.state.toolCall = true;
    const PREAMBLE = '另一窗口改写的掷骰。'; const RECORD = '另一窗口改写的工具记录';
    const edit = () => {
      const file = f.server() as [unknown, unknown, OpeningMessage, OpeningMessage, ...unknown[]];
      file[2].mes = PREAMBLE; file[3].mes = RECORD;
      f.replaceSavedChat(file);
    };
    if (moment === 'during the follow-up request') f.state.onFollowUp = edit;
    else {
      const generate = f.adapter.generateReply;
      f.adapter.generateReply = async (...args) => { await generate(...args); edit(); };
    }
    await f.host.start(f.draft, 4);
    expect(f.server().slice(2)).toMatchObject([{ mes: PREAMBLE }, { mes: RECORD }, { mes: expect.stringContaining(f.state.story) }]);
    expect(f.state.generated).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('completes the opening when Tavern saves the chat while a tool is still running', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    f.state.toolCall = true; f.state.onTool = () => f.context.saveChat();
    await f.host.start(f.draft, 4);
    expect(f.server()).toHaveLength(5);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('keeps another window\'s edits when the saved chat cannot be read before the reply is saved', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    Object.assign(f.context.chatMetadata, { integrity: 'chat-integrity' }); await f.context.saveChat();
    captureConsoleErrors();
    const failure = new Error('Read failed');
    const model = f.holdGeneration();
    const started = expect(f.host.start(f.draft, 4)).rejects.toBe(failure);
    await model.reached();
    editSavedChat(f);
    const reads = vi.spyOn(f.adapter, 'readChat').mockRejectedValue(failure);
    model.release();
    await started;
    expect(savedEdits(f)).toEqual([NOTE, SWIPE]); expect(f.server()).toHaveLength(2);
    reads.mockRestore();
    // The page can save again once a retry has read the chat.
    await f.host.resume();
    expect(savedEdits(f)).toEqual([NOTE, SWIPE]); expect(f.server()).toHaveLength(3);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('completes the opening when one read before the reply is saved fails', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    const model = f.holdGeneration();
    const started = f.host.start(f.draft, 4);
    await model.reached();
    editSavedChat(f);
    vi.spyOn(f.adapter, 'readChat').mockRejectedValueOnce(new Error('Read failed'));
    model.release();
    await started;
    expect(savedEdits(f)).toEqual([NOTE, SWIPE]);
    expect(f.state.generated).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each(['edited', 'continued'])('leaves a chat opened during the read before the save alone when the first one was %s elsewhere', async (change) => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    f.state.failMvu = true;
    const greeting = clone(f.context.chat[0]!);
    const model = f.holdGeneration();
    const started = expect(f.host.start(f.draft, 4)).rejects.toMatchObject({ ending: 'session-invalid' });
    await model.reached();
    editSavedChat(f);
    if (change === 'continued') f.replaceSavedChat([...f.server(), { ...greeting, mes: '另一窗口的新消息', is_user: true }]);
    const readChat = f.adapter.readChat; const metadata = { world_info: 'shared', integrity: 'chat-two' };
    f.adapter.readChat = async (...args) => {
      const saved = await readChat(...args);
      f.context.chat = [clone(greeting)]; f.context.chatMetadata = clone(metadata); f.switchChat();
      return saved;
    };
    model.release();
    await started;
    expect(f.context.chat).toEqual([greeting]); expect(f.context.chatMetadata).toEqual(metadata); f.host.dispose();
  });
  it('does not start over a server-side continuation missing from the current window', async () => {
    const f = await hostFixture();
    const continuation = '另一窗口的后续消息';
    f.context.chat.push({ ...clone(f.context.chat[0]!), mes: continuation, is_user: true });
    await f.context.saveChat(); f.context.chat.pop();
    const persisted = f.server();
    const started = f.host.start(f.draft, 4);
    await expect(started).rejects.toMatchObject(changedFields(UNSAFE_REPLACE, '/messageCount'));
    // The diagnostic names fields, never the other window's message text.
    await expect(started).rejects.not.toThrow(continuation);
    expect(f.server()).toEqual(persisted); expect([...f.books.keys()]).toEqual(['shared']); f.host.dispose();
  });
  it.each(['resume', 'retryWithNewWorldbook'] as const)('does not overwrite new server messages during %s', async (action) => {
    const f = await hostFixture(); const createBook = f.adapter.createEmptyWorldbook;
    f.adapter.createEmptyWorldbook = async () => { throw new Error('Interrupted'); };
    await interruptSetupSave(f);
    f.adapter.createEmptyWorldbook = createBook;
    f.context.chat.push({ ...clone(f.context.chat[0]!), mes: '后来发送的消息', is_user: true });
    await f.context.saveChat(); f.context.chat.pop();
    const persisted = f.server(); const books = clone([...f.books.entries()]);
    await expect(f.host[action]()).rejects.toMatchObject(creatorFailure(action === 'resume' ? EXTERNAL_CHANGE
      : 'The original chat message changed. Continue verifying the same opening; the target worldbook cannot change.'));
    expect(f.server()).toEqual(persisted); expect([...f.books.entries()]).toEqual(books);
    expect(f.host.pending()).not.toBeNull(); f.host.dispose();
  });
  it('reads the target book when the name directory exceeds the former opening-only cap', async () => {
    const f = await hostFixture();
    for (let index = 0; index < 4096; index += 1) f.books.set(`其它书-${index}`, { entries: {} });
    const scope = createHostOperationScope({ operation: 'test read' });
    expect(await f.adapter.readWorldbook(scope, 'shared')).toEqual(f.shared);
    expect(await f.adapter.readWorldbook(scope, '不存在的书')).toBeNull(); f.host.dispose();
  });
  it('reads the worldbook name index only for a book whose content does not prove it exists', async () => {
    const f = await hostFixture();
    const fetch = vi.spyOn(f.adapter.sourceWindow, 'fetch');
    const indexReads = () => fetch.mock.calls.filter(([url]) => url === '/api/settings/get').length;
    await f.host.start(f.draft, 4);
    // The guide did not exist yet; its confirmation after the write needs no index.
    expect(indexReads()).toBe(1);
    f.books.set('empty', { entries: {} });
    f.books.set('rooted', { entries: {}, name: 'kept' });
    const scope = createHostOperationScope({ operation: 'test read' });
    expect(await f.adapter.readWorldbook(scope, 'rooted')).toEqual({ entries: {}, name: 'kept' });
    expect(indexReads()).toBe(1);
    expect(await f.adapter.readWorldbook(scope, 'empty')).toEqual({ entries: {} });
    expect(indexReads()).toBe(2); f.host.dispose();
  });
  it('does not inspect any worldbook when the chat has no opening reference', async () => {
    const f = await hostFixture();
    const reads: string[] = [];
    f.adapter.readWorldbook = async (_scope, name) => { reads.push(name); throw new Error('Unrelated book must not be read'); };
    await expect(f.host.maintainCompletedOpening()).resolves.toBeUndefined();
    expect(reads).toEqual([]);
    expect(f.context.chatMetadata.world_info).toBe('shared'); f.host.dispose();
  });
  it.each([false, true])('detaches a historical completed guide from global and character bindings even when its read fails=%s', async (readFails) => {
    const f = await hostFixture(); await f.host.start(f.draft, 4);
    const { worldbookName } = await asHistoricalCompletion(f);
    f.context.chatMetadata.world_info = worldbookName; await f.context.saveChat();
    const persisted = f.server();
    f.bindings.global.push(worldbookName); f.bindings.character.additional.push(worldbookName);
    const read = f.adapter.readWorldbook;
    const readNames: string[] = [];
    f.adapter.readWorldbook = async (scope, bookName) => {
      readNames.push(bookName);
      if (readFails) throw new Error('Unreadable opening book');
      return read(scope, bookName);
    };
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await f.host.maintainCompletedOpening();
    expect(readNames).toEqual([worldbookName]);
    expect(warnings).toHaveBeenCalledTimes(readFails ? 1 : 0);
    expect(f.context.chatMetadata.world_info).toBe(worldbookName);
    expect(f.server()).toEqual(persisted);
    expect(f.bindings).toEqual({ global: ['unrelated-global'], character: { primary: 'main-card', additional: ['unrelated-character'] } });
    expect(f.books.get('shared')).toEqual(f.shared);
    f.host.dispose();
  });
  it('preserves a concurrent fourth message and author note while maintaining a historical completed guide', async () => {
    const f = await hostFixture(); await f.host.start(f.draft, 4);
    const { attemptId, worldbookName } = await asHistoricalCompletion(f);
    f.books.get(worldbookName)!.entries['0'] = legacyGuideEntry(f, attemptId);
    f.context.chat.push({ ...clone(f.context.chat[1]!), mes: '继续前往山门。', is_user: true });
    Object.assign(f.context.chatMetadata, { world_info: worldbookName, note_prompt: '原注释', lastInContextMessageId: 2 });
    await f.context.saveChat();
    const peerFile = [{ chat_metadata: { world_info: worldbookName, note_prompt: '另一窗口的作者注释' } },
      ...f.server().slice(1), { mes: '山门缓缓开启。', is_user: false }];
    const read = f.adapter.sourceWindow.fetch;
    const fetch = vi.spyOn(f.adapter.sourceWindow, 'fetch').mockImplementationOnce(async (...args) => {
      // The other tab commits after this response is captured, before maintenance can use it.
      const snapshot = await (await read(...args)).json();
      f.replaceSavedChat(peerFile);
      return Response.json(snapshot);
    });
    const save = vi.spyOn(f.context, 'saveChat');

    await f.host.maintainCompletedOpening();
    expect(f.server()).toEqual(peerFile);
    expect(f.context.chatMetadata.world_info).toBe(worldbookName);
    expect(save).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalledWith('/api/chats/get', expect.anything());
    expect(f.books.get(worldbookName)!.entries['0']).toMatchObject({ comment: '青.禾-人物设定', content: expect.stringContaining('身份: 游方散修') });
    f.host.dispose();
  });
  it('preserves user-selected unrelated bindings during completed opening maintenance', async () => {
    const f = await hostFixture(); await f.host.start(f.draft, 4);
    const { worldbookName } = await asHistoricalCompletion(f);
    const unlinking = new Error('Bindings unavailable'); const reading = new Error('Unsupported opening book');
    f.adapter.unbindOpeningWorldbook = async () => { throw unlinking; };
    f.adapter.readWorldbook = async () => { throw reading; };
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(f.host.maintainCompletedOpening()).resolves.toBeUndefined();
    expect(warnings.mock.calls.map(([, cause]) => cause)).toEqual([unlinking, reading]);
    expect(f.books.has(worldbookName)).toBe(true);
    expect(f.context.chatMetadata.world_info).toBe('shared');
    expect(f.bindings.global).toEqual(['unrelated-global']); f.host.dispose();
  });
  it('keeps a chat without a worldbook unbound after saving opening reference notes', async () => {
    const f = await hostFixture();
    delete (f.context.chatMetadata as { world_info?: string }).world_info;
    await f.context.saveChat();
    await f.host.start(f.draft, 4);
    expect(f.context.chatMetadata).not.toHaveProperty('world_info');
    expect((f.server()[0] as { chat_metadata: object }).chat_metadata).not.toHaveProperty('world_info');
    const book = [...f.books.entries()].find(([name]) => name.startsWith('道渊开局 · '))![1];
    expect(Object.values(book.entries).map((entry) => entry.content).join('\n')).toContain('游方散修');
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('uses the same Chinese setting in the generation context and persisted worldbook', async () => {
    const f = await hostFixture('5.3.0', 0, namedRecordMvuSchema); f.draft.opening = { kind: 'generated', scene: '山门' };
    f.draft.protagonist.techniques = [{ name: '长春诀', description: '运转周天' }];
    f.draft.protagonist.fortunes = [{ name: '天缘', description: '缘法深厚' }];
    f.draft.companions = [{ name: '明月' }, { name: '清霜' }];
    await f.host.start(f.draft, 4);
    const book = [...f.books.entries()].find(([name]) => name.startsWith('道渊开局 · '))![1];
    const setting = f.modelRequests[0]![0]!;
    expect(setting).toContain('身份: 游方散修'); expect(setting).toContain('容貌: 青衫');
    expect(setting).not.toContain('"protagonist"'); expect(setting).not.toContain('[重塑仙缘]');
    expect(Object.values(book.entries).map((entry) => entry.comment)).toEqual([
      '青.禾-人物设定', '青.禾-功法设定-长春诀', '青.禾-气运命格-天缘', '天命道侣-明月', '天命道侣-清霜',
    ]);
    for (const entry of Object.values(book.entries)) expect(setting).toContain(String(entry.content));
    expect(screen.queryByRole('alert')).toBeNull();
    f.host.dispose();
  });
  it.each(['before book', 'after book', 'completed', 'completed without pending'])('converts shipped v1 JSON prose %s while preserving messages', async (stage) => {
    const errors = captureConsoleErrors();
    const f = await hostFixture();
    const create = f.adapter.createEmptyWorldbook;
    const setMessage = f.adapter.setMessage;
    if (stage.startsWith('completed')) await leaveCompletedPending(f);
    else {
      const interrupted = new Error('Interrupted');
      const interrupt = async () => { throw interrupted; };
      // A failed guide no longer stops Start; its floor-zero save is interrupted too.
      if (stage === 'before book') f.adapter.createEmptyWorldbook = interrupt;
      f.adapter.setMessage = interrupt;
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      // An interrupted message write leaves its save result to be confirmed.
      await expect(f.host.start(f.draft, 4)).rejects.toMatchObject({ ...SAVE_UNCONFIRMED, cause: interrupted });
    }
    const pending = f.host.pending()!;
    // Exact shipped v1 output for hostFixture's simple-mode draft. No current formatter is used.
    const legacyText = '本聊天开局设定（人物事实）：\n{"companions":[],"protagonist":{"appearance":"青衫","fortunes":[],"gender":"女","identity":"游方散修","name":"青.禾","race":"人族","realm":"凡人（DC:0）","spiritRoot":"","techniques":[]}}';
    const book = f.books.get(pending.worldbookName);
    if (book) {
      const own = Object.values(book.entries).find((entry) => entry.comment === '青.禾-人物设定')!;
      Object.assign(own, legacyGuideEntry(f, pending.attemptId, legacyText)); delete book.extra;
    }
    const old = JSON.parse(JSON.stringify({ schemaVersion: 1, data: await legacyPendingData(f) }));
    old.schemaVersion = 1; delete old.data.pending.settingEntries;
    old.data.pending.target.cardManifestHash = rawPendingV53.data.pending.target.cardManifestHash;
    old.data.pending.baseline.worldbook = clone(f.shared);
    old.data.pending.baseline.worldbookHash = `sha256:${createHash('sha256').update(canonicalizeJson(f.shared)).digest('hex')}`;
    if (stage === 'completed without pending') old.data.pending = null;
    localStorage.setItem(openingDraftKey(pending.target), JSON.stringify(old));
    if (stage.startsWith('completed')) {
      f.context.chat[0]!.variables[0]!.stat_data.主角.生命 = 87;
      await f.context.saveChat();
    }
    f.host.dispose();
    const persisted = f.server();
    f.adapter.createEmptyWorldbook = create; f.adapter.setMessage = setMessage;
    f.adapter.generateReply = async () => { throw new Error('Must not regenerate'); };
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    if (stage === 'completed without pending') await resumed.maintainCompletedOpening();
    else await resumed.resume();
    expect(resumed.pending()).toBeNull(); expect(f.state.reloads).toBe(stage.startsWith('completed') ? 0 : 1);
    expect(f.books.get('shared')).toEqual(f.shared);
    const converted = Object.values(f.books.get(pending.worldbookName)!.entries);
    expect(converted.find((entry) => entry.comment === '青.禾-人物设定')?.content).toContain('身份: 游方散修');
    expect(converted.some((entry) => entry.content === legacyText)).toBe(false);
    if (stage.startsWith('completed')) expect(f.server()).toEqual(persisted);
    else expect(f.server()[1]).toMatchObject({ mes: pending.firstText });
    resumed.dispose();
    expect(errors).not.toHaveBeenCalled();
  });
  it('keeps concurrent entries when splitting a legacy guide during recovery', async () => {
    const additions = {
      '1': { uid: 1, content: '占用下一个编号' },
      '999': { uid: 999, comment: '用户并发条目', content: '保留内容' },
    };
    const book = await resumeWithGuideEdit((guide) => {
      Object.assign(guide.entries, additions);
      guide.customRoot = { keep: true, revision: 2 };
    });
    expect(book.customRoot).toEqual({ keep: true, revision: 2 });
    expect(book.entries).toMatchObject({ ...additions, '9': { comment: '共享设定', content: '保留原书全文' },
      '0': { comment: '青.禾-人物设定', content: expect.stringContaining('身份: 游方散修') } });
    expect(Object.values(book.entries).map((entry) => entry.comment)).toContain('天命道侣-明月');
  });
  it('keeps a user rewrite of the legacy guide saved during recovery', async () => {
    const book = await resumeWithGuideEdit((guide) => {
      guide.entries['0']!.content = '玩家重新编写的开局设定';
    });
    expect(book.entries['0']).toMatchObject({ comment: '开局设定', content: '玩家重新编写的开局设定' });
  });
  it.each([0, 1])('preserves the rendered EJS flag on swipe %s when saving the first turn', async (swipeId) => {
    const f = await hostFixture('5.3.0', swipeId);
    const processed = Array.from({ length: swipeId }, () => true);
    Object.assign(f.context.chat[0]!, { is_ejs_processed: processed });
    await f.context.saveChat();
    processed[swipeId] = true;
    f.draft.opening = { kind: 'generated', scene: '山门' };
    const generate = f.adapter.generateReply;
    f.adapter.generateReply = async (...args) => {
      expect(f.server()[1]).toMatchObject({ is_ejs_processed: processed });
      return generate(...args);
    };
    await f.host.start(f.draft, 4);
    expect(f.server()[1]).toMatchObject({ is_ejs_processed: processed });
    expect(f.state.generated).toBe(1);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('retains pending without generating when the setup save with an unsaved render flag is silently dropped', async () => {
    const f = await hostFixture(); const persisted = f.server();
    Object.assign(f.context.chat[0]!, { is_ejs_processed: [true] }); f.state.dropSaves = true;
    f.draft.opening = { kind: 'generated', scene: '山门' };
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
    expect(f.server()).toEqual(persisted); expect(f.state.generated).toBe(0);
    expect(f.host.pending()?.firstText).toBeNull(); expect(f.state.reloads).toBe(0); f.host.dispose();
  });
  it('keeps the server worldbook binding when host memory has an older binding', async () => {
    const f = await hostFixture();
    f.context.chatMetadata.world_info = 'externally-bound'; await f.context.saveChat();
    f.context.chatMetadata.world_info = 'shared';
    Object.assign(f.context.chat[0]!, { is_ejs_processed: [true] });
    await f.host.start(f.draft, 4);
    expect(f.server()[0]).toMatchObject({ chat_metadata: { world_info: 'externally-bound' } });
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining(f.draft.opening.kind === 'fixed' ? f.draft.opening.text : '') });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each(['fixed', 'generated'] as const)('preserves server-only chat metadata over stale host memory during a %s opening', async (kind) => {
    const f = await hostFixture();
    Object.assign(f.context.chatMetadata, { timedWorldInfo: { sticky: {}, cooldown: {} } });
    const metadata = clone(f.context.chatMetadata);
    const timedWorldInfo = { sticky: { server: { start: 0, end: 4, protected: true } }, cooldown: {} };
    Object.assign(f.context.chatMetadata, { scenario: '另一窗口设定的情景', extension: { keep: true }, timedWorldInfo });
    await f.context.saveChat();
    f.context.chatMetadata = metadata;
    if (kind === 'generated') {
      f.draft.opening = { kind, scene: '山门' };
      const generate = f.adapter.generateReply;
      f.adapter.generateReply = async (...args) => {
        Object.assign(f.context.chatMetadata, { timedWorldInfo: {
          sticky: { native: { start: 0, end: 2, protected: true } }, cooldown: {},
        } });
        return generate(...args);
      };
    }
    Object.assign(f.context.chat[0]!, { is_ejs_processed: [true] });
    await f.host.start(f.draft, 4);
    const expectedTimedWorldInfo = kind === 'generated'
      ? { sticky: { native: { start: 0, end: 2, protected: true } }, cooldown: {} } : timedWorldInfo;
    expect(f.server()[0]).toMatchObject({ chat_metadata: { scenario: '另一窗口设定的情景',
      extension: { keep: true }, timedWorldInfo: expectedTimedWorldInfo } });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('saves unsaved host initialization metadata without requiring an exact initial snapshot', async () => {
    const f = await hostFixture();
    const initialized = { note_prompt: '用户设置的作者注释', note_interval: 2, note_position: 1,
      note_depth: 4, note_role: 0, integrity: 'chat-integrity', extension: { initialized: true } };
    Object.assign(f.context.chatMetadata, initialized);
    await f.host.start(f.draft, 4);
    expect(f.server()[0]).toMatchObject({ chat_metadata: initialized });
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining(f.draft.opening.kind === 'fixed' ? f.draft.opening.text : '') });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('accepts the display-only context cursor omitted by native persistence', async () => {
    const f = await hostFixture();
    Object.assign(f.context.chatMetadata, { lastInContextMessageId: 0 });
    await f.host.start(f.draft, 4);
    expect(f.state.reloads).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each(['message', 'chat'])('leaves the opening unfinished when the %s changes during generation', async (changed) => {
    const f = await hostFixture();
    Object.assign(f.context.chat[0]!, { is_ejs_processed: [true] });
    f.draft.opening = { kind: 'generated', scene: '山门' };
    const generate = f.adapter.generateReply;
    f.adapter.generateReply = async (...args) => {
      await generate(...args);
      if (changed === 'chat') f.switchChat();
      else f.context.chat[0]!.mes = '生成期间的外部改动';
    };
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(changed === 'chat' ? { ending: 'session-invalid' } : creatorFailure(PREPARE_CHANGE));
    if (changed === 'message') expect(f.context.chat[0]!.mes).toBe('生成期间的外部改动');
    expect(f.server()[1]).toMatchObject({ mes: expect.stringContaining('[重塑仙缘]') });
    expect(f.host.pending()).not.toBeNull(); f.host.dispose();
  });
  it.each<{ label: string; path: string; mutate: (message: OpeningMessage) => void }>([
    { label: 'first-turn text', path: '/message/mes', mutate: (message) => { message.mes = '已开始的故事'; } },
    { label: 'active swipe text', path: '/message/swipes/0', mutate: (message) => { message.swipes![0] = '已开始的故事'; } },
    { label: 'completed opening', path: `/message/extra/${OPENING_OWNERSHIP_KEY}`,
      mutate: (message) => { message.extra![OPENING_OWNERSHIP_KEY] = { schemaVersion: 1, data: { attemptId: 'other-attempt', worldbookName: 'other-book' } }; } },
  ])('does not overwrite a server $label when host memory still shows the initial placeholder', async ({ path, mutate }) => {
    const f = await hostFixture();
    const memory = clone(f.context.chat[0]!);
    mutate(f.context.chat[0]!); await f.context.saveChat();
    const persisted = f.server();
    f.context.chat[0] = memory;
    Object.assign(f.context.chat[0]!, { is_ejs_processed: [true] });
    f.draft.opening = { kind: 'generated', scene: '山门' };
    const started = f.host.start(f.draft, 4);
    await expect(started).rejects.toMatchObject(changedFields(UNSAFE_REPLACE, path));
    // The diagnostic names fields, never the server's message content.
    await expect(started).rejects.not.toThrow('已开始的故事');
    await expect(started).rejects.not.toThrow('other-attempt');
    expect(f.server()).toEqual(persisted);
    expect(f.state.generated).toBe(0); expect([...f.books.keys()]).toEqual(['shared']);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each([
    '第0楼\n[重塑仙缘]', '<small>第0楼</small>\n\n[重塑仙缘]', '第0楼\r\n[重塑仙缘]',
    '第0楼[重塑仙缘]', '第0楼\n玩家备注\n[重塑仙缘]', '\n[重塑仙缘]',
    '第0楼\n[重塑仙缘]\n继续', '[重塑仙缘]\n[重塑仙缘]', '第0楼\n[重塑仙缘] ',
  ])('starts when the creator Regex matches a substring of %j', async (text) => {
    const f = await hostFixture('5.3.0', 1);
    const message = f.context.chat[0]!;
    message.mes = text; message.swipes[1] = text; await f.context.saveChat();
    const other = message.swipes[0];
    await f.host.start(f.draft, 4);
    expect(f.server()[1]).toMatchObject({ mes: expect.stringContaining('身份: 游方散修'),
      swipes: [other, expect.stringContaining('身份: 游方散修')], extra: { [OPENING_OWNERSHIP_KEY]: expect.any(Object) } });
    expect(f.host.pending()).toBeNull(); expect(f.state.reloads).toBe(1); f.host.dispose();
  });
  it.each([
    { kind: 'fixed', swipeId: 0 }, { kind: 'fixed', swipeId: 1 },
    { kind: 'generated', swipeId: 0 }, { kind: 'generated', swipeId: 1 },
  ] as const)('starts a $kind opening on swipe $swipeId with a pre-existing native status marker', async ({ kind, swipeId }) => {
    const f = await hostFixture('5.3.0', swipeId);
    if (kind === 'generated') f.draft.opening = { kind, scene: '山门' };
    const message = f.context.chat[0]!;
    message.mes = '[重塑仙缘]\n\n<StatusPlaceHolderImpl/>'; message.swipes[swipeId] = message.mes;
    await f.context.saveChat();
    const inactive = clone(message.swipes[1 - swipeId]);
    await f.host.start(f.draft, 4);
    const saved = f.server()[1] as OpeningMessage;
    expect(saved.swipes?.[1 - swipeId]).toEqual(inactive);
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining('晨光映入山门') });
    expect(f.state.generated).toBe(kind === 'generated' ? 1 : 0);
    expect(f.state.appended).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each(['memory', 'server'] as const)('starts when only %s has native display additions', async (scope) => {
    const f = await hostFixture('5.3.0', 1);
    const original = clone(f.context.chat[0]!);
    const message = f.context.chat[0]!;
    message.mes = '第0楼\n玩家备注\n[重塑仙缘]\n\n<StatusPlaceHolderImpl/>'; message.swipes[1] = message.mes;
    if (scope === 'server') { await f.context.saveChat(); f.context.chat[0] = original; }
    await f.host.start(f.draft, 4);
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining('晨光映入山门') });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('confirms the opening when a display script labels the message during generation and after saving', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    const label = (message: OpeningMessage) => { if (!message.mes.startsWith('第0楼\n')) message.mes = `第0楼\n${message.mes}`; message.swipes![0] = message.mes; };
    const generate = f.adapter.generateReply;
    f.adapter.generateReply = async (...args) => { label(f.context.chat[0]!); await f.context.saveChat(); return generate(...args); };
    const saveChat = f.adapter.saveChat;
    f.adapter.saveChat = async (...args) => { await saveChat(...args); label(f.context.chat[0]!); await f.context.saveChat(); };
    await f.host.start(f.draft, 4);
    expect(f.server()[1]).toMatchObject({ mes: expect.stringMatching(/^第0楼\n<pre>【青\.禾/u) });
    expect(f.host.pending()).toBeNull(); expect(f.state.generated).toBe(1); expect(f.state.reloads).toBe(1); f.host.dispose();
  });
  it.each([
    { label: 'story text', mes: '已开始的故事' },
    { label: 'an edited marker', mes: '第0楼\n[重塑仙缘已修改]' },
    { label: 'a split marker', mes: '[重塑\n仙缘]' },
  ])('stops before writes when $label no longer contains the creator marker', async ({ mes }) => {
    const f = await hostFixture();
    f.context.chat[0]!.mes = mes; f.context.chat[0]!.swipes[0] = mes; await f.context.saveChat();
    const persisted = f.server();
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(changedFields(PREPARE_CHANGE, '/message/mes, /message/swipes/0'));
    expect(f.server()).toEqual(persisted); expect([...f.books.keys()]).toEqual(['shared']);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('preserves the latest server metadata and unrelated message updates made during generation', async () => {
    const f = await hostFixture();
    f.draft.opening = { kind: 'generated', scene: '山门' };
    Object.assign(f.context.chatMetadata, { note_prompt: '内存旧注释', initializedOnly: '保留初始化字段' });
    Object.assign(f.context.chat[0]!, { is_ejs_processed: [true] });
    const model = f.holdGeneration();
    const started = f.host.start(f.draft, 4);
    await model.reached();
    const saved = f.server() as [{ chat_metadata: Record<string, unknown> }, typeof f.context.chat[0]];
    const [header, message] = saved;
    message.swipes[1] = '服务端更新的备用开场';
    messageValues(message).otherExtension = '服务端变量';
    Object.assign(message.extra, { otherExtension: '服务端附加数据' });
    message.swipe_info[0]!.model = 'new-model';
    Object.assign(message.swipe_info[0]!.extra, { otherExtension: '服务端 swipe 附加数据' });
    Object.assign(message, { is_ejs_processed: [false, true] });
    delete header.chat_metadata.initializedOnly;
    Object.assign(header.chat_metadata, { note_prompt: '服务端最新注释', timedWorldInfo: { sticky: true } });
    f.replaceSavedChat(saved);
    Object.assign(f.context.chatMetadata, { initializedLate: '页面新初始化字段' });
    model.release();
    await started;
    // The other session's deletion of a saved field holds; a field only this page has initialized is kept.
    expect(f.server()[0]).toMatchObject({ chat_metadata: { note_prompt: '服务端最新注释',
      initializedLate: '页面新初始化字段', timedWorldInfo: { sticky: true } } });
    expect(f.server()[0]).not.toHaveProperty(['chat_metadata', 'initializedOnly']);
    expect(f.context.chatMetadata).not.toHaveProperty('initializedOnly');
    expect(f.server()[1]).toMatchObject({ mes: expect.stringContaining('身份: 游方散修'),
      swipes: [expect.stringContaining('身份: 游方散修'), '服务端更新的备用开场'],
      variables: [{ otherExtension: '服务端变量' }, {}], extra: { otherExtension: '服务端附加数据' },
      swipe_info: [{ model: 'new-model', extra: { otherExtension: '服务端 swipe 附加数据' } }, {}],
      is_ejs_processed: [true, true] });
    expect(f.state.generated).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('does not restore arrays or nested fields removed from the latest server record', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    Object.assign(f.context.chatMetadata, { extensionState: { keep: true, removed: '旧值' } });
    Object.assign(f.context.chat[0]!.extra, { removed: '旧附加值' });
    await f.context.saveChat();
    const model = f.holdGeneration();
    const started = f.host.start(f.draft, 4);
    await model.reached();
    const edited = f.server() as [{ chat_metadata: Record<string, unknown> }, typeof f.context.chat[0]];
    const [header, message] = edited;
    message.swipes.length = 1; message.variables.length = 1; message.swipe_info.length = 1;
    Reflect.deleteProperty(message.extra, 'removed'); Reflect.deleteProperty(message.extra.unrelated, 'note');
    header.chat_metadata.extensionState = { keep: true };
    f.replaceSavedChat(edited);
    model.release();
    await started;
    const saved = f.server()[1] as typeof f.context.chat[0];
    expect(saved.swipes).toHaveLength(1); expect(saved.variables).toHaveLength(1); expect(saved.swipe_info).toHaveLength(1);
    expect(saved.extra).not.toHaveProperty('removed'); expect(saved.extra.unrelated).toEqual({});
    expect((f.server()[0] as { chat_metadata: { extensionState: object } }).chat_metadata.extensionState).toEqual({ keep: true });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each([0, 1])('preserves every other swipe and native metadata when committing swipe %s', async (swipeId) => {
    const f = await hostFixture('5.3.0', swipeId);
    const baseline = clone(f.context.chat[0]!);
    await f.host.start(f.draft, 4);
    const saved = f.server()[1] as typeof baseline;
    const otherId = 1 - swipeId;
    expect(saved.swipes).toHaveLength(2); expect(saved.variables).toHaveLength(2); expect(saved.swipe_info).toHaveLength(2);
    expect(saved.swipes[otherId]).toBe(baseline.swipes[otherId]);
    expect(saved.variables[otherId]).toEqual(baseline.variables[otherId]);
    expect(saved.swipe_info[otherId]).toEqual(baseline.swipe_info[otherId]);
    expect(saved.swipe_info[swipeId]).toMatchObject(baseline.swipe_info[swipeId]!);
    expect(saved.swipe_info[swipeId]!.extra).toEqual(saved.extra);
    expect(saved.swipe_info[swipeId]!.extra).toHaveProperty(OPENING_OWNERSHIP_KEY);
    expect(saved.variables[swipeId]!.engine_metadata).toEqual(baseline.variables[swipeId]!.engine_metadata);
    expect(saved.swipes[swipeId]).toBe(saved.mes);
    expect(saved).toMatchObject({ swipe_id: swipeId, send_date: baseline.send_date,
      gen_started: baseline.gen_started, gen_finished: baseline.gen_finished, extra: baseline.extra });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('preserves record-shaped variables and their non-target keys', async () => {
    const f = await hostFixture();
    const variables = { '0': clone(f.context.chat[0]!.variables[0]!),
      '1': { otherSwipe: '保留' }, extension: { privateState: '保留' } };
    Object.assign(f.context.chat[0]!, { variables }); await f.context.saveChat();
    await f.host.start(f.draft, 4);
    const saved = await f.adapter.readChat(createHostOperationScope({ operation: 'test read' }), f.host.target!);
    expect(Array.isArray(saved.message.variables)).toBe(false);
    expect(saved.message.variables).toMatchObject({ '1': variables['1'], extension: variables.extension });
    expect(messageValues(saved.message)).toMatchObject({ engine_metadata: variables['0'].engine_metadata,
      stat_data: { 主角: { 姓名: '青.禾' } } });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each<{ label: string; mutate: (message: OpeningMessage) => void }>([
    { label: 'native swipe metadata', mutate: (message) => { message.swipe_info = []; } },
    { label: 'active native extra wrapper', mutate: (message) => { message.swipe_info = [message.extra!, {}]; } },
    { label: 'non-target variables', mutate: (message) => { message.variables = [messageValues(message), {}]; } },
    { label: 'non-target swipe text', mutate: (message) => { message.swipes = [message.mes]; } },
  ])('does not block saved opening confirmation on unrelated $label readback differences', async ({ mutate }) => {
    const f = await hostFixture(); const readChat = f.adapter.readChat;
    const original = clone(f.context.chat[0]!);
    f.adapter.readChat = async (...args) => {
      const result = await readChat(...args);
      if (result.message.extra?.[OPENING_OWNERSHIP_KEY]) mutate(result.message);
      return result;
    };
    await f.host.start(f.draft, 4);
    const saved = f.server()[1] as typeof original;
    expect(saved.swipes[1]).toEqual(original.swipes[1]);
    expect(saved.variables[1]).toEqual(original.variables[1]);
    expect(f.host.pending()).toBeNull(); expect(f.state.reloads).toBe(1); f.host.dispose();
  });

  it.each(OPENING_CORE_VERSIONS)('persists %s first turn, MVU and an unbound reference book before refresh', async (version) => {
    const f = await hostFixture(version);
    await f.host.start(f.draft, 4);
    expect(f.host.pending()).toBeNull(); expect(f.state.reloads).toBe(1);
    expect(f.books.get('shared')).toEqual(f.shared);
    const book = [...f.books.entries()].find(([name]) => name.startsWith('道渊开局 · '))![1];
    expect(book.entries['9']).toBeUndefined(); expect(book.customRoot).toBeUndefined();
    expect(f.context.chatMetadata.world_info).toBe('shared');
    expect(f.server()[0]).toMatchObject({ chat_metadata: { world_info: 'shared' } });
    const own = Object.values(book.entries).find((entry) => entry.comment === '青.禾-人物设定')!;
    expect(book.extra).toHaveProperty(OPENING_OWNERSHIP_KEY);
    expect(own.content).toContain('游方散修');
    const saved = f.server()[1] as typeof f.context.chat[0];
    expect(saved.mes).toContain('身份: 游方散修');
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining(f.draft.opening.kind === 'fixed' ? f.draft.opening.text : '') });
    expect(saved.variables[0]).toHaveProperty('engine_metadata.revision', 2);
    expect(saved.variables[0]?.stat_data.主角).toMatchObject({ 姓名: '青.禾', 性别: '女', 容貌: '青衫' });
    expect(saved.extra.unrelated).toEqual({ note: '保留' }); f.host.dispose();
  });

  it('preserves frozen opening settings and unrelated prompts through generation failure and retry', async () => {
    const errors = captureConsoleErrors();
    const f = await hostFixture();
    f.context.setExtensionPrompt('unrelated-prompt', 'Unrelated setting', 1, 4);
    f.state.failGenerate = true; f.draft.opening = { kind: 'generated', scene: '山门' };
    await expect(f.host.start(f.draft, 4)).rejects.toBe(f.modelFailure);
    f.state.failGenerate = false; f.draft.protagonist.identity = '提交后的外部改动';
    await f.host.resume();
    expect(f.modelRequests[0]!.slice(0, 2)).toEqual(['Unrelated setting', expect.stringContaining('游方散修')]);
    expect(f.modelRequests[1]).toEqual(f.modelRequests[0]);
    f.host.dispose();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern opening start failed'), expect.anything());
  });
  it.each([
    '林青在山门前停下脚步。',
    '<content>林青在山门前停下脚步。</content>\n<UpdateVariable>[]</UpdateVariable>\n```html\n<StatusPlaceHolder/>\n```',
  ])('preserves the generated Tavern reply when only a name is filled', async (output) => {
    const f = await hostFixture();
    f.state.story = output;
    const draft = createOpeningDraft('simple');
    draft.protagonist.name = '林青';
    await f.host.start(draft, 4);
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining(output) });
    expect(f.host.pending()).toBeNull();
    f.host.dispose();
  });
  it('completes the opening without clearing a draft another window saved during generation', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    const generate = f.adapter.generateReply;
    let external = '';
    f.adapter.generateReply = async (...args) => {
      await generate(...args);
      external = JSON.stringify(openingChatDraftCodec.encode({ values: createOpeningDraft(), step: 1, pending: null }));
      localStorage.setItem(openingDraftKey(f.host.target!), external);
    };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await f.host.start(f.draft, 4);
    expect(f.host.savedPending()).toBe(true);
    expect(localStorage.getItem(openingDraftKey(f.host.target!))).toBe(external); f.host.dispose();
  });
  it('leaves interrupted empty books unbound and retries a marked placeholder with a new identity', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' }; f.state.failWorldWrite = true;
    f.context.chat[0]!.mes += '\n\n<StatusPlaceHolderImpl/>'; f.context.chat[0]!.swipes[0] = f.context.chat[0]!.mes;
    const initialTimedWorldInfo = { sticky: {}, cooldown: {} };
    Object.assign(f.context.chatMetadata, { timedWorldInfo: initialTimedWorldInfo });
    await f.context.saveChat();
    const generate = f.adapter.generateReply;
    const timedWorldInfo = { sticky: { event: { start: 0, end: 2, protected: true } }, cooldown: {} };
    f.adapter.generateReply = async (...args) => {
      Object.assign(f.context.chatMetadata, { timedWorldInfo });
      return generate(...args);
    };
    const old = await interruptSetupSave(f); expect(f.books.get(old.worldbookName)).toEqual({ entries: {} });
    expect(f.context.chatMetadata.world_info).toBe('shared');
    const memory = clone(f.context.chat[0]!); const metadata = clone(f.context.chatMetadata);
    Object.assign(f.context.chatMetadata, { note_prompt: '重试前更新的作者注释', timedWorldInfo: initialTimedWorldInfo });
    Object.assign(f.context.chat[0]!.extra, { otherExtension: '重试前更新的附加数据' });
    await f.context.saveChat();
    f.context.chat[0] = memory; f.context.chatMetadata = metadata;
    f.state.failWorldWrite = false;
    await expect(f.host.inspectRecoveryAction()).resolves.toBe('replace-worldbook');
    await f.host.retryWithNewWorldbook();
    expect(f.state.generated).toBe(1); expect(f.context.chatMetadata.world_info).not.toBe(old.worldbookName);
    expect(f.server()[0]).toMatchObject({ chat_metadata: { note_prompt: '重试前更新的作者注释', timedWorldInfo } });
    expect(f.server()[1]).toMatchObject({ extra: { otherExtension: '重试前更新的附加数据' } });
    expect(f.books.get(old.worldbookName)).toEqual({ entries: {} }); f.host.dispose();
  });
  it('preserves newer server data and the player\'s book bindings while resuming an interrupted opening', async () => {
    const f = await hostFixture(); const writeWorldbook = f.adapter.writeWorldbook;
    f.adapter.writeWorldbook = async (...args) => {
      await writeWorldbook(...args);
      throw new Error('Worldbook save result lost');
    };
    await interruptSetupSave(f);
    f.adapter.writeWorldbook = writeWorldbook;
    const pending = f.host.pending()!;
    expect(f.books.get(pending.worldbookName)!.extra).toHaveProperty(OPENING_OWNERSHIP_KEY);
    f.context.chatMetadata.world_info = pending.worldbookName;
    Object.assign(f.context.chatMetadata, { note_prompt: '内存旧注释', lastInContextMessageId: 0 });
    await f.context.saveChat();
    f.bindings.global.push(pending.worldbookName); f.bindings.character.additional.push(pending.worldbookName);
    const memory = clone(f.context.chat); const metadata = clone(f.context.chatMetadata);
    Object.assign(f.context.chatMetadata, { note_prompt: '服务端最新注释', integrity: 'server-integrity' });
    Object.assign(f.context.chat[0]!.extra, { otherExtension: '服务端新附加数据' });
    messageValues(f.context.chat[0]!).otherExtension = '服务端新变量';
    await f.context.saveChat();
    f.context.chat = memory; f.context.chatMetadata = metadata;
    await f.host.resume();
    expect(f.server()[0]).toMatchObject({ chat_metadata: { note_prompt: '服务端最新注释', integrity: 'server-integrity' } });
    expect((f.server()[0] as { chat_metadata: object }).chat_metadata).not.toHaveProperty('world_info');
    expect(f.server()[1]).toMatchObject({ mes: expect.stringContaining('身份: 游方散修'),
      extra: { otherExtension: '服务端新附加数据' }, variables: [{ otherExtension: '服务端新变量' }, {}] });
    expect(f.bindings.global).toEqual(['unrelated-global', pending.worldbookName]);
    expect(f.bindings.character).toEqual({ primary: 'main-card', additional: ['unrelated-character', pending.worldbookName] });
    expect(f.context.chatMetadata).not.toHaveProperty('world_info');
    expect(f.context.chatMetadata).toHaveProperty('lastInContextMessageId', 0);
    expect(f.host.pending()).toBeNull();
    const persisted = f.server(); await f.context.saveChat();
    expect(f.server()).toEqual(persisted); f.host.dispose();
  });
  it('keeps the rejected write and the independent read failure in the diagnostic', async () => {
    const f = await hostFixture();
    captureConsoleErrors();
    const writeError = new Error('Tavern rejected the chat save');
    f.adapter.saveChat = async () => {
      vi.spyOn(window, 'fetch').mockResolvedValueOnce(new Response(null, { status: 503 }));
      throw writeError;
    };
    const failure = await f.host.start(f.draft, 4).catch((error: unknown) => error);
    const report = creatorFailureOf(failure, 'The operation did not complete. Retry.', {
      operation: 'start-opening', outcome: 'opening-pending',
    });
    expect(report.reason).toBe('host-http-error');
    expect(report.diagnostic).toContain('Host operation: readChatFile');
    expect(report.diagnostic).toContain('Host HTTP status: 503');
    expect(report.diagnostic).toContain(writeError.message);
    expect(f.host.pending()).not.toBeNull();
    f.host.dispose();
  });
  it('resolves a thrown save result using the independent server read', async () => {
    const f = await hostFixture(); f.state.throwAfterSave = true;
    Object.assign(f.context.chat[0]!, { is_ejs_processed: [true] });
    await f.host.start(f.draft, 4);
    expect(f.state.reloads).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('shares one in-flight submission for duplicate clicks and stops on chat changes', async () => {
    const f = await hostFixture();
    const generation = f.holdGeneration();
    f.draft.opening = { kind: 'generated', scene: '山门' };
    const first = f.host.start(f.draft, 4); expect(f.host.start(f.draft, 4)).toBe(first);
    await generation.reached();
    f.switchChat(); await expect(first).rejects.toMatchObject({ ending: 'session-invalid' });
    expect(f.state.appended).toBe(0); expect(f.state.reloads).toBe(0); f.host.dispose();
  });
  it('preserves existing MVU progress instead of reinitializing untouched fields', async () => {
    const f = await hostFixture(); f.context.chat[0]!.variables[0]!.stat_data.主角.修为 = 20;
    await f.context.saveChat();
    await f.host.start(f.draft, 4);
    expect(messageValues(f.context.chat[0]!).stat_data).toMatchObject({ 主角: { 修为: 20 } });
    f.host.dispose();
  });
  it('freezes same-path updates and skip notices across an interrupted extended-schema opening', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = await hostFixture();
    const stat = f.context.chat[0]!.variables[0]!.stat_data;
    Reflect.deleteProperty(stat.主角, '容貌');
    Object.assign(stat.主角, { 种族: '人族', 外貌: { 整体: '' }, 衣着: {}, 饰品: {}, 体质: {} });
    stat.世界.遭遇冷却 = 15;
    await f.context.saveChat();
    f.state.failWorldWrite = true;
    const frozen = (await interruptSetupSave(f)).mvu!;
    expect(frozen.skipped).toContainEqual(expect.stringContaining('主角.容貌'));
    expect(frozen.statData).toMatchObject({ 世界: { 遭遇冷却: 15 }, 主角: {
      姓名: '青.禾', 外貌: { 整体: '' }, 衣着: {}, 饰品: {}, 体质: {},
    } });
    f.host.dispose(); f.state.failWorldWrite = false;
    f.adapter.validateMvu = async () => { throw new Error('Frozen attempts must not be recomputed'); };
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.retryWithNewWorldbook();
    expect(messageValues(f.context.chat[0]!).stat_data).toEqual(frozen.statData);
    expect(resumed.pending()).toBeNull(); resumed.dispose();
    expect(warnings).toHaveBeenCalledWith(
      expect.stringContaining('Some opening fields were not written to MVU'),
      [expect.stringContaining('主角.容貌')],
    );
  });
  it('shows skipped fields when recovering an opening that was already saved', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = await hostFixture();
    Reflect.deleteProperty(f.context.chat[0]!.variables[0]!.stat_data.主角, '容貌');
    await f.context.saveChat();
    await leaveCompletedPending(f); f.host.dispose();
    // The verified Start showed the notice once; recovery shows it again.
    document.querySelectorAll('[role="alert"]').forEach((element) => element.remove());
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume();
    // The notice lists the skipped field without its write-skip reason.
    expect(screen.getByRole('alert').textContent)
      .toBe(ccText('Your full settings are in the opening setup at the top of the chat.\n{fields}', { fields: '主角.容貌' }));
    expect(resumed.pending()).toBeNull(); resumed.dispose();
  });
  it('finishes a saved opening even if the host notification fails', async () => {
    const f = await hostFixture();
    const failure = new Error('Notification unavailable');
    f.adapter.notifySkippedMvu = () => { throw failure; };
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await f.host.start(f.draft, 4);
    expect(warnings).toHaveBeenCalledWith(expect.any(String), failure);
    expect(f.host.pending()).toBeNull();
    expect(f.state.reloads).toBe(1); f.host.dispose();
  });
  it('says a saved opening needs a chat refresh when Tavern cannot reload, and keeps the cause', async () => {
    const f = await hostFixture();
    const failure = new Error('Reload unavailable');
    f.adapter.reload = async () => { throw failure; };
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const progress = vi.fn();
    f.host.subscribe(progress);
    await f.host.start(f.draft, 4);
    expect(f.host.pending()).toBeNull();
    expect(progress).toHaveBeenLastCalledWith({ type: 'progress', message: creatorFailure('Opening saved. Refresh chat to see the first turn.') });
    expect(warnings).toHaveBeenCalledWith(expect.any(String), failure); f.host.dispose();
  });
  it('accepts optional host memory fields that native JSON persistence omits', async () => {
    const f = await hostFixture();
    Object.assign(f.context.chat[0]!, { gen_started: undefined, gen_finished: undefined });
    Object.assign(f.context.chat[0]!.extra, { gen_started: undefined, gen_finished: undefined });
    await f.context.saveChat();
    await f.host.start(f.draft, 4);
    expect(f.state.reloads).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it.each([
    { changed: 'first-turn text', path: '/message/mes' },
    { changed: 'active swipe text', path: '/message/swipes/0' },
  ])('does not replace a local $changed edited after an unconfirmed save', async ({ changed, path }) => {
    const f = await hostFixture(); const persisted = f.server();
    f.state.dropSaves = true;
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
    expect(f.context.chat[0]!.extra).toHaveProperty('daoyuanOpeningSetup');
    const pending = f.host.pending();
    if (changed === 'first-turn text') f.context.chat[0]!.mes = '用户编辑的未保存首楼';
    else f.context.chat[0]!.swipes[0] = '用户编辑的未保存首楼';
    const edited = clone(f.context.chat);
    f.state.dropSaves = false;
    await expect(f.host.resume()).rejects.toMatchObject(changedFields(EXTERNAL_CHANGE, path));
    expect(f.server()).toEqual(persisted); expect(f.context.chat).toEqual(edited);
    expect(f.host.pending()).toEqual(pending); f.host.dispose();
  });
  it('resumes an unconfirmed save after a display script labels the local first turn', async () => {
    const f = await hostFixture();
    f.state.dropSaves = true;
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
    const message = f.context.chat[0]!;
    message.mes = `第0楼\n${message.mes}`; message.swipes[0] = message.mes;
    f.state.dropSaves = false;
    await f.host.resume();
    expect(f.server()[1]).toMatchObject({ mes: expect.stringContaining('身份: 游方散修'),
      swipes: [expect.stringContaining('身份: 游方散修'), '其它备用开场'] });
    expect(f.host.pending()).toBeNull(); expect(f.state.reloads).toBe(1); f.host.dispose();
  });
  it.each([rawPendingV52, rawPendingV53])('resumes a v1 $data.pending.target.coreVersion attempt after classification changes', async (fixture) => {
    const f = await hostFixture(fixture.data.pending.target.coreVersion);
    f.draft.opening = { kind: 'generated', scene: '山门' };
    f.state.dropSaves = true;
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
    const pending = f.host.pending()!;
    const raw = await persistAsV1(f, fixture.data.pending.target.cardManifestHash);
    f.host.dispose(); f.state.dropSaves = false;
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    expect(resumed.rawDraft()).toBe(raw);
    const legacyPending = openingChatDraftCodec.decodeJson(raw).data.pending!;
    expect(resumed.pending()).toMatchObject({ ...legacyPending, layout: 'single-message', mvu: null, settingEntries: expect.any(Array) });
    expect(resumed.pending()?.settingEntries[0]?.content).toContain('本聊天开局设定（人物事实）');
    await resumed.resume();
    expect(f.server()[1]).toMatchObject({ mes: legacyPending.firstText, extra: {
      [OPENING_OWNERSHIP_KEY]: { schemaVersion: 2, data: { layout: 'single-message',
        attemptId: pending.attemptId, worldbookName: pending.worldbookName,
      } },
    } });
    expect(f.state.generated).toBe(0);
    expect(f.context.chatMetadata.world_info).toBe('shared');
    expect(f.books.get('shared')).toEqual(f.shared);
    expect(resumed.pending()).toBeNull();
    expect(JSON.parse(resumed.rawDraft()!)).toMatchObject({ schemaVersion: 4, data: { pending: null } });
    resumed.dispose();
  });
  it.each([
    { avatar: 'other.png' }, { chatId: 'other-chat' }, { characterName: '其它角色' },
    { coreVersion: '5.2.0' }, { swipeId: 1 },
  ] as const)('rejects a v1 pending target mismatch %j without writes', async (changed) => {
    const f = await hostFixture();
    f.state.dropSaves = true;
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
    const raw = await persistAsV1(f, rawPendingV53.data.pending.target.cardManifestHash);
    f.host.dispose(); f.state.dropSaves = false;
    const identifyTarget = f.adapter.identifyTarget;
    f.adapter.identifyTarget = () => ({ ...identifyTarget(), ...changed });
    // Keep the same storage lookup to test all identity fields at commit time.
    const changedTarget = f.adapter.identifyTarget();
    localStorage.setItem(openingDraftKey(changedTarget), raw);
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    const server = f.server(); const books = clone([...f.books.entries()]);
    await expect(resumed.resume()).rejects.toMatchObject(creatorFailure('The pending record belongs to another chat. Preserve its original content for investigation.'));
    expect(f.server()).toEqual(server); expect([...f.books.entries()]).toEqual(books);
    expect(resumed.rawDraft()).toBe(raw); resumed.dispose();
  });
  it('leaves the source worldbook edits in place without copying them into the reference book', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '山门' };
    const generate = f.adapter.generateReply;
    f.adapter.generateReply = async (...args) => {
      f.books.get('shared')!.entries['9']!.content = '另一窗口的改动';
      return generate(...args);
    };
    await f.host.start(f.draft, 4);
    expect(f.books.get('shared')!.entries['9']!.content).toBe('另一窗口的改动');
    expect([...f.books.entries()].find(([name]) => name.startsWith('道渊开局 · '))![1].entries['9']).toBeUndefined();
    expect(f.state.reloads).toBe(1); f.host.dispose();
  });
  it('does not start host writes when the recovery transaction aborts after put succeeds', async () => {
    const f = await hostFixture();
    const original = f.server();
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, value, key) {
      const request = put.call(this, value, key);
      request.addEventListener('success', () => this.transaction.abort());
      return request;
    });
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject({ code: 'unavailable' });
    expect(f.server()).toEqual(original);
    expect([...f.books.keys()]).toEqual(['shared']);
    f.host.dispose();
    const reopened = await createCharacterCreatorSession(f.adapter, window);
    expect(reopened.initialError).toBeNull();
    expect(reopened.pending()).toBeNull(); reopened.dispose();
  });
  it('resumes a generated opening after ordinary draft storage fills and clears the checkpoint on completion', async () => {
    const f = await hostFixture();
    f.draft.opening = { kind: 'generated', scene: '山门' };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
    expect(() => f.host.saveDraft(f.draft, 4)).toThrow(expect.objectContaining({ code: 'quota' }));
    const pending = await leaveAwaitingGeneration(f);
    f.host.dispose();
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume(); resumed.dispose();
    expect(f.server()[2]).toHaveProperty(['extra', OPENING_REPLY_KEY, 'data', 'attemptId'], pending.attemptId);
    const reopened = await createCharacterCreatorSession(f.adapter, window);
    expect(reopened.pending()).toBeNull();
    expect(reopened.rawDraft()).toBeNull(); reopened.dispose();
  });
  it('keeps an existing recovery checkpoint when a stale session starts the same chat', async () => {
    const f = await hostFixture();
    const stale = await createCharacterCreatorSession(f.adapter, window);
    await interruptSetupSave(f);
    const books = clone([...f.books]);
    await expect(stale.start(f.draft, 4)).rejects.toMatchObject({ code: 'conflict' });
    expect([...f.books]).toEqual(books);
    expect((await stale.reloadDraft())?.pending?.attemptId).toBe(f.host.pending()?.attemptId);
    stale.dispose(); f.host.dispose();
  });
  it('lets a joining frame resume the checkpoint left by a failed submission', async () => {
    captureConsoleErrors();
    const f = await hostFixture();
    const other = await createCharacterCreatorSession(f.adapter, window);
    const notice = vi.fn();
    other.subscribe(notice);
    f.draft.opening = { kind: 'generated', scene: '' };
    f.state.failGenerate = true;
    const first = expect(f.host.start(f.draft, 4)).rejects.toBe(f.modelFailure);
    const joined = expect(other.start(f.draft, 4)).rejects.toBe(f.modelFailure);
    await vi.waitFor(() => expect(notice).toHaveBeenCalledWith({
      type: 'progress',
      message: creatorFailure('Another creator panel is already running this opening. Wait for it to finish or stop it there.'),
    }));
    expect(other.cancel()).toBe(false);
    await Promise.all([first, joined]);
    expect(other.pending()?.attemptId).toBe(f.host.pending()!.attemptId);
    f.state.failGenerate = false;
    await other.resume();
    expect(f.state.appended).toBe(1);
    other.dispose(); f.host.dispose();
  });
  it('keeps a joining frame’s pending opening when its recovery cannot be read again', async () => {
    const f = await hostFixture();
    const pending = await leaveAwaitingGeneration(f);
    const other = await createCharacterCreatorSession(f.adapter, window);
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const denied = new DOMException('Access denied', 'SecurityError');
    const reload = f.adapter.reload;
    // The first frame has cleared the checkpoint when it reloads the chat; the next open is the joining frame's read.
    f.adapter.reload = async () => {
      vi.spyOn(IDBFactory.prototype, 'open').mockImplementationOnce(() => { throw denied; });
      await reload();
    };
    await Promise.all([f.host.resume(), expect(other.resume()).rejects.toMatchObject({ code: 'unavailable', cause: denied })]);
    expect(f.host.pending()).toBeNull();
    expect(other.pending()?.attemptId).toBe(pending.attemptId);
    expect(warnings).toHaveBeenCalledWith(expect.stringContaining('could not be read again'), expect.objectContaining({ cause: denied }));
    await other.reloadDraft();
    expect(other.pending()).toBeNull();
    other.dispose(); f.host.dispose();
  });
  it('blocks a joining frame from replacing a newer recovery envelope and offers its exact bytes for backup', async () => {
    const f = await hostFixture();
    f.host.saveDraft(f.draft, 2);
    const other = await createCharacterCreatorSession(f.adapter, window);
    const future = writeFutureCheckpoint();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    f.state.failAppend = true;
    await Promise.all([expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED), expect(other.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED)]);
    expect(other.pending()).toBeNull();
    await expect(other.resume()).rejects.toThrow();
    expect(() => other.resetDraft()).toThrow();
    expect(other.rawDraft()).toBe(future);
    other.dispose(); f.host.dispose();
  });
  it('allows neither save nor clear against bytes the recovery store failed to decode', async () => {
    const pending = openingChatDraftCodec.decode(rawPendingV53).data.pending!;
    const recovery = createOpeningRecoveryStore(window, openingDraftKey(pending.target));
    await recovery.load();
    const future = writeFutureCheckpoint();
    await recovery.save({ pending, step: 4 });
    await expect(recovery.load()).rejects.toMatchObject({ code: 'future' });
    await expect(recovery.clear()).rejects.toMatchObject({ code: 'conflict' });
    await expect(recovery.save({ pending, step: 4 })).rejects.toMatchObject({ code: 'conflict' });
    expect(recovery.raw()).toBe(future);
  });
  it('resumes a valid IndexedDB checkpoint while preserving a corrupt local draft', async () => {
    const f = await hostFixture();
    const pending = await leaveAwaitingGeneration(f);
    f.host.dispose();
    const key = openingDraftKey(pending.target);
    localStorage.setItem(key, '{');
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    expect(resumed.pending()?.attemptId).toBe(pending.attemptId);
    expect(resumed.initialError).toBeNull();
    expect(resumed.initialSaveError).toMatchObject({ reason: 'storage.corrupt' });
    expect(resumed.rawDraft()).toBe('{');
    await resumed.resume();
    expect(resumed.pending()).toBeNull();
    expect(localStorage.getItem(key)).toBe('{'); resumed.dispose();
  });

  it.each([true, false])('clears only the matching pending field, preserving local edits (initially readable: %s)', async (readable) => {
    const f = await hostFixture();
    const pending = await leaveAwaitingGeneration(f);
    f.host.dispose();
    const key = openingDraftKey(pending.target);
    const values = createOpeningDraft(); values.protagonist.name = 'Local edit';
    localStorage.setItem(key, openingChatDraftCodec.encodeJson({ pending, values, step: 2 }));
    if (!readable) vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => { throw new DOMException('Access denied', 'SecurityError'); });
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume(); resumed.dispose();
    const reopened = await createCharacterCreatorSession(f.adapter, window);
    expect(reopened.initialDraft).toMatchObject({ step: 2, values: { protagonist: { name: 'Local edit' } }, pending: null });
    expect(reopened.pending()).toBeNull(); reopened.dispose();
  });
  it('preserves a different local pending attempt and its draft when the IndexedDB attempt finishes', async () => {
    const f = await hostFixture();
    const pending = await leaveAwaitingGeneration(f);
    const key = openingDraftKey(pending.target);
    const attemptId = '00000000-0000-4000-8000-000000000002';
    const other = { ...pending, attemptId, worldbookName: `道渊开局 · ${attemptId}` };
    const values = createOpeningDraft(); values.protagonist.name = 'Other draft';
    const raw = openingChatDraftCodec.encodeJson({ pending: other, values, step: 2 });
    localStorage.setItem(key, raw);
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume();
    expect(localStorage.getItem(key)).toBe(raw);
    expect(resumed.pending()).toBeNull();
    resumed.dispose(); f.host.dispose();
  });
  it('preserves a live worldbook binding selected during generation when finalizing', async () => {
    const f = await hostFixture();
    f.draft.opening = { kind: 'generated', scene: '' };
    Reflect.deleteProperty(f.context.chatMetadata, 'world_info');
    await f.context.saveChat();
    const generate = f.adapter.generateReply;
    f.adapter.generateReply = async (...args) => {
      f.context.chatMetadata.world_info = 'user-selected-book';
      return generate(...args);
    };
    await f.host.start(f.draft, 4);
    expect(f.server()[0]).toMatchObject({ chat_metadata: { world_info: 'user-selected-book' } });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('retains the IndexedDB checkpoint when newly readable legacy storage rejects cleanup', async () => {
    const f = await hostFixture();
    const pending = await leaveAwaitingGeneration(f);
    const key = openingDraftKey(pending.target);
    localStorage.setItem(key, openingChatDraftCodec.encodeJson({ pending, values: pending.values, step: 4 }));
    vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => { throw new DOMException('Access denied', 'SecurityError'); });
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new DOMException('Full', 'QuotaExceededError'); });
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // The opening is saved; only its cleanup waits for the next Continue.
    await resumed.resume();
    expect(warnings).toHaveBeenCalledWith(expect.stringContaining('local recovery record was kept'), expect.objectContaining({ code: 'quota' }));
    expect(f.server()[1]).toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    const durable = createOpeningRecoveryStore(window, key);
    expect((await durable.load())?.pending.attemptId).toBe(pending.attemptId);
    expect(resumed.pending()).not.toBeNull();
    const reads = vi.spyOn(f.adapter, 'readChat'); const saves = vi.spyOn(f.context, 'saveChat');
    const { generated, appended } = f.state;
    await resumed.resume();
    expect(reads).toHaveBeenCalledOnce(); expect(saves).not.toHaveBeenCalled();
    expect(f.state).toMatchObject({ generated, appended });
    expect(await durable.load()).toBeNull();
    expect(openingChatDraftCodec.decodeJson(localStorage.getItem(key)!).data.pending).toBeNull();
    resumed.dispose(); f.host.dispose();
  });
  it('requires reload after a draft storage notification in the Creator frame and then permits saving', async () => {
    const f = await hostFixture(); f.host.dispose();
    const frame = document.createElement('iframe'); document.body.append(frame);
    const frameWindow = frame.contentWindow!;
    const host = await createCharacterCreatorSession(f.adapter, frameWindow);
    const notices: string[] = []; host.subscribe((event) => notices.push(event.type));
    host.saveDraft(f.draft, 1);
    const key = localStorage.key(0)!;
    const other = createOpeningDraft(); other.protagonist.name = '外部编辑';
    const external = JSON.stringify({ schemaVersion: 1, data: { values: other, step: 2, pending: null } });
    localStorage.setItem(key, external);
    frameWindow.dispatchEvent(new StorageEvent('storage', { key, newValue: external }));
    expect(notices).toEqual(['storage-conflict']);
    expect(() => host.saveDraft(f.draft, 1)).toThrow(expect.objectContaining(DRAFT_CONFLICT));
    expect((await host.reloadDraft())?.values.protagonist.name).toBe('外部编辑');
    host.saveDraft(f.draft, 1); host.dispose(); frame.remove();
  });
  it('keeps a fixed first turn that Start rejects, with later edits, for the next session', async () => {
    const f = await hostFixture();
    f.draft.opening = { kind: 'fixed', text: '<p>A traveler reaches the gate.</p>' };
    f.host.saveDraft(f.draft, 3);
    f.draft.protagonist.identity = '游方散修';
    f.host.saveDraft(f.draft, 3);
    const chat = clone(f.server());
    await expect(f.host.start(f.draft, 3)).rejects.toMatchObject({ code: 'fixedOpeningFormat' });
    expect(f.server()).toEqual(chat);
    f.host.dispose();
    const reopened = await createCharacterCreatorSession(f.adapter, window);
    expect(reopened.initialDraft).toMatchObject({ step: 3, values: { opening: f.draft.opening, protagonist: { identity: '游方散修' } } });
    reopened.dispose();
  });
  it('keeps the same draft session on a native readiness event for the same chat', async () => {
    const f = await hostFixture();
    f.host.saveDraft(f.draft, 1); f.notifyCurrentChat();
    f.host.saveDraft(f.draft, 2);
    expect((await f.host.reloadDraft())?.step).toBe(2);
    await f.host.start(f.draft, 4);
    expect(f.state.reloads).toBe(1); f.host.dispose();
  });
  it('retries shipped v2 pending with its original MVU replacement semantics', async () => {
    const f = await hostFixture();
    f.context.chat[0]!.variables[0]!.stat_data.世界.遭遇冷却 = 15;
    await f.context.saveChat(); f.state.failWorldWrite = true;
    await interruptSetupSave(f);
    await persistAsV2(f); f.host.dispose(); f.state.failWorldWrite = false;
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    expect(resumed.pending()?.mvu).toBeNull();
    await resumed.retryWithNewWorldbook();
    expect(messageValues(f.context.chat[0]!).stat_data).toMatchObject({ 世界: { 遭遇冷却: 0 }, 主角: { 姓名: '青.禾' } });
    expect(openingChatDraftCodec.decodeJson(localStorage.getItem(openingDraftKey(resumed.target!))!).data.pending).toBeNull();
    expect(resumed.pending()).toBeNull(); resumed.dispose();
  });
  it('recovers incomplete v3 pending on its original single floor with frozen incremental MVU values', async () => {
    const f = await hostFixture();
    f.context.chat[0]!.variables[0]!.stat_data.世界.遭遇冷却 = 15;
    await f.context.saveChat(); f.state.failWorldWrite = true;
    await interruptSetupSave(f);
    await persistAsV3(f); f.host.dispose(); f.state.failWorldWrite = false;
    f.adapter.validateMvu = async () => { throw new Error('Historical frozen values must not be recalculated'); };
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    expect(resumed.pending()).toMatchObject({ layout: 'single-message', mvu: {
      statData: { 世界: { 遭遇冷却: 15 }, 主角: { 姓名: '青.禾' } },
    } });
    await resumed.retryWithNewWorldbook();
    expect(f.server()).toHaveLength(2);
    expect(messageValues(f.context.chat[0]!).stat_data).toMatchObject({ 世界: { 遭遇冷却: 15 }, 主角: { 姓名: '青.禾' } });
    expect(f.state.appended).toBe(0); expect(f.state.parsed).toBe(0);
    expect(resumed.pending()).toBeNull(); resumed.dispose();
  });
  it.each([1, 2, 3])('clears completed v%s pending after the story continues without rewriting messages or MVU', async (version) => {
    const f = await hostFixture();
    await leaveCompletedPending(f);
    if (version === 1) await persistAsV1(f, rawPendingV53.data.pending.target.cardManifestHash);
    if (version === 2) await persistAsV2(f);
    if (version === 3) await persistAsV3(f);
    const message = f.context.chat[0]!;
    message.mes += '\n\n<StatusPlaceHolderImpl/>'; message.swipes[0] = message.mes;
    message.variables[0]!.stat_data.主角.生命 = 87;
    f.context.chat.push({ ...clone(message), mes: '我继续前往山门。', is_user: true });
    f.context.chat.push({ ...clone(message), mes: '山门缓缓开启。' });
    await f.context.saveChat(); f.host.dispose();
    const persisted = f.server(); const books = [...f.books.entries()];
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume();
    expect(resumed.pending()).toBeNull();
    expect(f.server()).toEqual(persisted); expect([...f.books.entries()]).toEqual(books);
    expect(f.state.reloads).toBe(0); resumed.dispose();
  });
  it('clears completed pending without saving stale chat memory or changing its book bindings', async () => {
    const f = await hostFixture(); await leaveCompletedPending(f);
    const pending = f.host.pending()!;
    f.context.chatMetadata.world_info = pending.worldbookName;
    Object.assign(f.context.chatMetadata, { note_prompt: '内存旧注释' });
    await f.context.saveChat();
    f.bindings.global.push(pending.worldbookName); f.bindings.character.additional.push(pending.worldbookName);
    const memory = clone(f.context.chat); const metadata = clone(f.context.chatMetadata);
    const message = f.context.chat[0]!;
    message.mes += '\n\n<StatusPlaceHolderImpl/>'; message.swipes[0] = message.mes;
    message.variables[0]!.stat_data.主角.生命 = 87;
    Object.assign(f.context.chatMetadata, { note_prompt: '服务端最新注释', integrity: 'updated-integrity' });
    f.context.chat.push({ ...clone(message), mes: '另一窗口继续了故事', is_user: true });
    await f.context.saveChat();
    const persisted = f.server();
    f.context.chat = memory; f.context.chatMetadata = metadata;
    await f.host.resume();
    expect(f.host.pending()).toBeNull(); expect(f.server()).toEqual(persisted);
    expect(f.state.reloads).toBe(0);
    expect(f.bindings.global).toEqual(['unrelated-global', pending.worldbookName]);
    expect(f.bindings.character).toEqual({ primary: 'main-card', additional: ['unrelated-character', pending.worldbookName] });
    f.host.dispose();
  });
  it.each(['missing', 'content', 'ownership', 'retained content', 'delete entries'])('finishes completed pending after user edits: %s', async (edit) => {
    const f = await hostFixture(); await leaveCompletedPending(f);
    const pending = f.host.pending()!;
    const book = f.books.get(pending.worldbookName)!;
    const owned = Object.values(book.entries).find((entry) => entry.comment === '青.禾-人物设定')!;
    if (edit === 'missing') f.books.delete(pending.worldbookName);
    else if (edit === 'content') Object.assign(owned, { comment: '自定义标题', content: '自定义开局', disable: true });
    else if (edit === 'ownership') book.extra = {};
    else if (edit === 'delete entries') book.entries = {};
    else book.entries['42'] = { uid: 42, content: '用户新增的说明' };
    const persisted = f.server(); const books = clone([...f.books.entries()]);
    f.host.dispose();
    // A completed opening no longer depends on worldbook availability or contents.
    f.adapter.readWorldbook = async () => { throw new Error('Worldbook unavailable'); };
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume();
    expect(resumed.pending()).toBeNull(); expect(f.state.reloads).toBe(0);
    expect(f.server()).toEqual(persisted); expect([...f.books.entries()]).toEqual(books); resumed.dispose();
  });
  it.each(['persisted', 'unsaved'])('finishes completed pending after the user changes the %s binding', async (timing) => {
    const f = await hostFixture(); await leaveCompletedPending(f);
    f.context.chatMetadata.world_info = 'shared';
    if (timing === 'persisted') await f.context.saveChat();
    const persisted = f.server(); const books = clone([...f.books.entries()]);
    f.host.dispose();
    f.adapter.reload = async () => {
      f.state.reloads += 1;
      f.context.chatMetadata.world_info = (f.server()[0] as { chat_metadata: { world_info: string } }).chat_metadata.world_info;
    };
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume();
    expect(resumed.pending()).toBeNull(); expect(f.state.reloads).toBe(0);
    expect(f.context.chatMetadata.world_info).toBe('shared');
    expect(f.server()).toEqual(persisted); expect([...f.books.entries()]).toEqual(books); resumed.dispose();
  });
  it.each(['content and title', 'delete entries', 'remove receipt'])('preserves %s while resuming a book already bound to this chat', async (edit) => {
    const f = await hostFixture(); const setMessage = f.adapter.setMessage;
    f.adapter.setMessage = async () => { throw new Error('Interrupted'); };
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
    const pending = f.host.pending()!; const book = f.books.get(pending.worldbookName)!;
    // Simulate a shipped creator's binding or a user's manual binding.
    f.context.chatMetadata.world_info = pending.worldbookName; await f.context.saveChat();
    if (edit === 'delete entries') book.entries = {};
    else if (edit === 'remove receipt') delete book.extra;
    else Object.assign(book.entries['0']!, { comment: '自定义角色', content: '用户重写全文', disable: true });
    book.entries['42'] = { uid: 42, comment: '用户新增', content: '新的设定' };
    const books = clone([...f.books.entries()]);
    f.host.dispose(); f.adapter.setMessage = setMessage;
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    await resumed.resume();
    expect(resumed.pending()).toBeNull(); expect([...f.books.entries()]).toEqual(books);
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining(pending.firstText!) }); resumed.dispose();
  });
  it.each([false, true])('preserves a third book and honors its saved binding (saved=%s) when retrying', async (saved) => {
    const f = await hostFixture(); f.state.failWorldWrite = true;
    const old = await interruptSetupSave(f);
    f.books.set('玩家选定', { entries: { '2': { uid: 2, comment: '自定义', content: '保留' } } });
    f.context.chatMetadata.world_info = '玩家选定'; if (saved) await f.context.saveChat();
    const selected = clone(f.books.get('玩家选定'));
    f.state.failWorldWrite = false;
    await f.host.retryWithNewWorldbook();
    expect(f.host.pending()).toBeNull();
    expect(f.context.chatMetadata.world_info).toBe(saved ? '玩家选定' : 'shared');
    expect(f.books.get('玩家选定')).toEqual(selected);
    expect(f.books.get(old.worldbookName)).toEqual({ entries: {} });
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining(old.firstText!) }); f.host.dispose();
  });
  it('continues from a deleted source book without recreating it', async () => {
    const f = await hostFixture(); f.draft.opening = { kind: 'generated', scene: '' };
    const generate = f.adapter.generateReply;
    f.adapter.generateReply = async (...args) => { f.books.delete('shared'); return generate(...args); };
    await f.host.start(f.draft, 4);
    expect(f.books.has('shared')).toBe(false);
    expect(Object.values([...f.books.entries()].find(([name]) => name.startsWith('道渊开局 · '))![1].entries).map((entry) => entry.comment))
      .toEqual(['青.禾-人物设定']);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('allows deleting all entries before message commit once the book write is confirmed', async () => {
    const f = await hostFixture(); const setMessage = f.adapter.setMessage;
    f.adapter.setMessage = async () => { throw new Error('Interrupted'); };
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(SAVE_UNCONFIRMED);
    const book = f.books.get(f.host.pending()!.worldbookName)!;
    book.entries = {};
    f.adapter.setMessage = setMessage;
    await f.host.resume();
    expect(book.entries).toEqual({}); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('uses the outer Tavern owner and shares one submission across real nested message frames', async () => {
    const f = await hostFixture();
    const iframe = document.createElement('iframe'); document.body.append(iframe);
    const frame = iframe.contentWindow!;
    const helpers = (window as unknown as { TavernHelper: object }).TavernHelper;
    Object.assign(frame.parent, helpers, { TavernHelper: helpers });
    Object.assign(frame, helpers, { SillyTavern: { getContext: () => f.context }, getCurrentMessageId: () => 0 });
    const nestedElement = frame.document.createElement('iframe'); frame.document.body.append(nestedElement);
    const nested = nestedElement.contentWindow!;
    Object.assign(nested, helpers, { SillyTavern: { getContext: () => f.context }, getCurrentMessageId: () => 0 });
    const firstAdapter = { ...createTavernOpeningAdapter(frame), reload: f.adapter.reload };
    const nestedAdapter = createTavernOpeningAdapter(nested);
    expect(nestedAdapter.sourceWindow === firstAdapter.sourceWindow).toBe(true);
    // The owner is the page's own view; jsdom names it differently from `frame.parent`, a browser does not.
    expect(nestedAdapter.sourceWindow === frame.parent.document.defaultView).toBe(true);
    const firstHost = await createCharacterCreatorSession(firstAdapter, frame);
    const generation = f.holdGeneration();
    f.draft.opening = { kind: 'generated', scene: '山门' };
    const first = firstHost.start(f.draft, 4);
    await generation.reached();
    const other = await createCharacterCreatorSession({ ...nestedAdapter, reload: f.adapter.reload }, nested);
    expect(other.pending()).not.toBeNull();
    const joined = other.resume();
    generation.release();
    await Promise.all([first, joined]);
    expect(f.state.reloads).toBe(1);
    expect(other.pending()).toBeNull();
    other.saveDraft(f.draft, 2);
    expect((await other.reloadDraft())?.step).toBe(2);
    other.dispose(); firstHost.dispose(); f.host.dispose(); iframe.remove();
  });
});

describe('opening through native Tavern generation', () => {
  async function generatedFixture() {
    const f = await hostFixture();
    f.draft.opening = { kind: 'generated', scene: '山门' };
    return f;
  }
  it('gives the model the saved setup and the opening instruction in place of the creator floor', async () => {
    const f = await generatedFixture();
    await f.host.start(f.draft, 4);
    const [prompts] = f.modelRequests;
    expect(prompts).toEqual([expect.stringContaining('【开局情景】\n山门'), expect.any(String)]);
    expect(prompts!.join('\n')).not.toContain('[重塑仙缘]');
    expect(f.context.extensionPrompts).toEqual({}); f.host.dispose();
  });
  it('continues from a generated reply already in the chat instead of generating again', async () => {
    const f = await generatedFixture();
    f.state.deferMvu = true; captureConsoleErrors();
    await expectMvuTimeout(f, f.host.start(f.draft, 4));
    f.host.dispose();
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    expect(await resumed.inspectRecoveryAction()).toBe('continue');
    f.processReply();
    await resumed.resume();
    expect(f.state.generated).toBe(1); expect(f.server()).toHaveLength(3);
    expect(resumed.pending()).toBeNull(); resumed.dispose();
  });
  it('does not generate again on a page that has not loaded the saved reply', async () => {
    const f = await generatedFixture();
    f.state.deferMvu = true; captureConsoleErrors();
    await expectMvuTimeout(f, f.host.start(f.draft, 4));
    f.context.chat.pop();
    const saved = f.server();
    await expect(f.host.resume()).rejects.toBeInstanceOf(CreatorError);
    expect(f.state.generated).toBe(1); expect(f.server()).toEqual(saved); f.host.dispose();
  });
  it('asks the player to delete an unfinished reply a closed page left behind', async () => {
    const f = await generatedFixture();
    await leaveAwaitingGeneration(f);
    f.context.chat.push({ ...clone(f.context.chat[0]!), mes: '晨光映入', extra: { api: 'openai' } as never });
    await f.context.saveChat();
    await expect(f.host.resume()).rejects.toMatchObject(
      creatorFailure('Floor one holds a reply that did not finish. Delete that message, then continue the opening.'));
    f.context.chat.pop(); await f.context.saveChat();
    await f.host.resume();
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('finishes a reply that Tavern saved after the records of a registered tool', async () => {
    const f = await generatedFixture();
    f.state.toolCall = true;
    await f.host.start(f.draft, 4);
    expect(f.server()).toHaveLength(5);
    expect(f.server()[4]).toMatchObject({ mes: expect.stringContaining(f.state.story), extra: { [OPENING_REPLY_KEY]: {} } });
    expect(f.server()[2]).not.toHaveProperty(['extra', OPENING_REPLY_KEY]);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('waits for Tavern to finish continuing the reply before completing the opening', async () => {
    const f = await generatedFixture();
    f.context.eventSource.on('message_received', () => { document.body.dataset.generating = 'true'; });
    const polls = vi.spyOn(f.adapter, 'mvuReplyReady');
    const opening = f.host.start(f.draft, 4);
    await vi.waitFor(() => expect(polls).toHaveReturnedWith(false), { interval: 1 });
    expect(f.server()[1]).not.toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    delete document.body.dataset.generating;
    await runPoll(f); await opening;
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('asks the player to connect Tavern before it generates', async () => {
    const f = await generatedFixture();
    f.context.onlineStatus = 'no_connection';
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(
      creatorFailure('Tavern is not connected to a model API. Connect it, then regenerate the first turn.'));
    expect(f.state.generated).toBe(0);
    expect(await f.host.inspectRecoveryAction()).toBe('generate'); f.host.dispose();
  });
  it('appends the story an earlier release checkpointed without generating again', async () => {
    const f = await generatedFixture();
    const pending = await leaveAwaitingGeneration(f);
    f.host.dispose();
    const store = createOpeningRecoveryStore(window, openingDraftKey(pending.target));
    await store.load();
    await store.save({ pending: { ...pending, firstText: '林青在山门前停下脚步。' }, step: 4 });
    const resumed = await createCharacterCreatorSession(f.adapter, window);
    expect(await resumed.inspectRecoveryAction()).toBe('continue');
    await resumed.resume();
    expect(f.server()[2]).toMatchObject({ mes: expect.stringContaining('林青在山门前停下脚步。') });
    expect(f.state.generated).toBe(1); expect(resumed.pending()).toBeNull(); resumed.dispose();
  });
});

describe('opening operation lifetimes', () => {
  it('rejects Reset as soon as Start is submitted, before its first checkpoint', async () => {
    const f = await hostFixture();
    f.host.saveDraft(f.draft, 3);
    const opening = f.host.start(f.draft, 4);
    expect(f.host.pending()).toBeNull();
    expect(() => f.host.resetDraft()).toThrow(expect.objectContaining(creatorFailure('An opening is in progress. Wait for it to finish or stop it before resetting.')));
    await opening;
    expect(openingChatDraftCodec.decodeJson(f.host.rawDraft()!).data.step).toBe(3);
    f.host.dispose();
  });
  it('stops an active generation and leaves floor zero ready to resume', async () => {
    const f = await hostFixture();
    f.draft.opening = { kind: 'generated', scene: '' };
    const generation = f.holdGeneration();
    const stopped = expect(f.host.start(f.draft, 4)).rejects.toMatchObject({ ending: 'cancelled' });
    await generation.reached();
    expect(f.host.cancel()).toBe(true);
    await stopped;
    generation.release();
    expect(f.host.cancel()).toBe(false);
    expect(f.server()).toHaveLength(2);
    expect(await f.host.inspectRecoveryAction()).toBe('generate');
    await f.host.resume();
    expect(f.server()).toHaveLength(3); f.host.dispose();
  });

  it('keeps the opening running when Stop is requested during a Tavern save', async () => {
    const f = await hostFixture();
    const save = f.adapter.saveChat;
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const saving = vi.spyOn(f.adapter, 'saveChat').mockImplementationOnce(async (...args) => {
      await waiting;
      return save(...args);
    });
    const opening = f.host.start(f.draft, 4);
    await vi.waitFor(() => expect(saving).toHaveBeenCalled());
    expect(f.host.cancel()).toBe(false);
    release(); await opening;
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('can stop generation once readback confirms a timed-out setup write', async () => {
    const f = await hostFixture();
    f.draft.opening = { kind: 'generated', scene: '' };
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const save = f.context.saveChat;
    vi.spyOn(f.context, 'saveChat').mockImplementationOnce(async () => { await save(); await waiting; });
    const generation = f.holdGeneration();
    const saving = vi.mocked(f.context.saveChat);
    const stopped = expect(f.host.start(f.draft, 4)).rejects.toMatchObject({ ending: 'cancelled' });
    await vi.waitFor(() => expect(saving).toHaveBeenCalled());
    f.timers.advance(HOST_TIMEOUT_MS);
    await generation.reached();
    expect(f.host.cancel()).toBe(true);
    await stopped;
    expect(f.host.pending()?.firstText).toBeNull();
    release(); f.host.dispose();
  });
  async function completedSessionWithHeldMaintenance() {
    const f = await hostFixture(); await f.host.start(f.draft, 4); await asHistoricalCompletion(f); f.host.dispose();
    const host = await createCharacterCreatorSession(f.adapter, window);
    const read = f.adapter.readWorldbook;
    let release: (() => void) | undefined;
    f.adapter.readWorldbook = async (...args) => {
      await new Promise<void>((resolve) => { release = resolve; });
      return read(...args);
    };
    const maintenance = host.maintainCompletedOpening();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    return { f, host, maintenance, release: () => release?.() };
  }

  it('keeps a chat change during startup maintenance for the UI that subscribes after it', async () => {
    const errors = vi.spyOn(console, 'error');
    const { f, host, maintenance, release } = await completedSessionWithHeldMaintenance();
    f.switchChat(); release();
    await expect(maintenance).resolves.toBeUndefined();
    expect(host.isCurrent()).toBe(false);
    const events: string[] = []; host.subscribe((event) => events.push(event.type));
    expect(events).toEqual(['target-changed']);
    expect(errors).not.toHaveBeenCalled();
    host.dispose();
  });

  it('keeps a draft conflict during startup maintenance until the draft is reloaded', async () => {
    const { f, host, maintenance, release } = await completedSessionWithHeldMaintenance();
    const key = openingDraftKey(host.target!);
    const other = createOpeningDraft(); other.protagonist.name = '外部编辑';
    const external = JSON.stringify({ schemaVersion: 1, data: { values: other, step: 2, pending: null } });
    localStorage.setItem(key, external);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: external }));
    release(); await maintenance;
    expect(host.isCurrent()).toBe(true);
    const events: string[] = []; host.subscribe((event) => events.push(event.type));
    expect(events).toEqual(['storage-conflict']);
    expect(() => host.saveDraft(f.draft, 1)).toThrow(expect.objectContaining(DRAFT_CONFLICT));
    expect((await host.reloadDraft())?.values.protagonist.name).toBe('外部编辑');
    const later: string[] = []; host.subscribe((event) => later.push(event.type));
    expect(later).toEqual([]);
    host.saveDraft(f.draft, 1); host.dispose();
  });

  it('ends an opening quietly when its chat changes and shows no diagnostic ID, since nothing was reported', async () => {
    const errors = vi.spyOn(console, 'error');
    const f = await hostFixture();
    const generation = f.holdGeneration();
    f.draft.opening = { kind: 'generated', scene: '山门' };
    const started = f.host.start(f.draft, 4).catch((error: unknown) => error);
    await generation.reached();
    f.switchChat();
    const failure = creatorFailureOf(await started, 'The operation did not complete. Retry.', { operation: 'start-opening', outcome: 'opening-pending' });
    expect(failure).toMatchObject({ reason: 'ended.session-invalid',
      key: 'The current chat changed or was modified. This opening was stopped. Changed fields: /target.' });
    expect(failure).not.toHaveProperty('failureId');
    expect(failure.diagnostic).not.toContain('Diagnostic ID');
    expect(errors).not.toHaveBeenCalled();
    expect(f.state.appended).toBe(0); f.host.dispose();
  });

  it.each(['characterId', 'characters', 'chatId'] as const)('rechecks the target before writing when a rename clears %s', async (field) => {
    const f = await hostFixture();
    const errors = captureConsoleErrors();
    const original = { characterId: f.context.characterId, characters: clone(f.context.characters) };
    const write = f.adapter.writeWorldbook;
    let release!: () => void;
    const saved = new Promise<void>((ready) => {
      f.adapter.writeWorldbook = async (...args) => {
        await write(...args);
        f.adapter.writeWorldbook = write;
        await new Promise<void>((resolve) => { release = resolve; ready(); });
      };
    });
    const started = f.host.start(f.draft, 4).catch((error: unknown) => error);
    await saved;
    const pending = f.host.pending()!;
    const recovery = createOpeningRecoveryStore(window, openingDraftKey(pending.target));
    const writes = (['createEmptyWorldbook', 'writeWorldbook', 'setMessage', 'setMetadata', 'saveChat', 'appendReply', 'unbindOpeningWorldbook'] as const)
      .map((name) => vi.spyOn(f.adapter, name));
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    if (field === 'chatId') Object.assign(f.context.characters[0]!, { chat: undefined });
    else Object.assign(f.context, { [field]: field === 'characters' ? [] : undefined });
    release();

    const failure = creatorFailureOf(await started, 'The operation did not complete. Retry.', { operation: 'start-opening', outcome: 'opening-pending' });
    expect(failure).toMatchObject({ ...TARGET_UNAVAILABLE, reason: 'creator', diagnostic: expect.stringContaining(`/target (chatState.${field} unavailable)`) });
    await expect(f.host.resume()).rejects.toMatchObject(TARGET_UNAVAILABLE);
    Object.assign(f.context, original);
    const character = f.context.characters[0]!;
    const identity = { name: character.name, avatar: character.avatar };
    // A supported alias keeps the card version valid after Tavern renames both name fields.
    Object.assign(character, { name: '《道渊》v5.31', avatar: 'renamed.png' });
    character.data.name = character.name;
    await expect(f.host.resume()).rejects.toMatchObject(changedFields('The current chat changed or was modified. This opening was stopped. Changed fields: /target.', '/target'));
    expect(await recovery.load()).toEqual({ step: 4, pending });
    for (const mutation of [...writes, put, errors]) expect(mutation).not.toHaveBeenCalled();

    Object.assign(character, identity);
    character.data.name = identity.name;
    await f.host.resume();
    expect(await recovery.load()).toBeNull();
    expect(f.server()[1]).toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    f.host.dispose();
  });

  it.each([
    ['characterId', null], ['characterId', '  '], ['chatId', null], ['chatId', ''],
  ] as const)('treats a blank or null %s as an unavailable target', async (field, value) => {
    const f = await hostFixture();
    if (field === 'characterId') Object.assign(f.context, { characterId: value });
    else Object.assign(f.context.characters[0]!, { chat: value });
    expect(f.adapter.identifyTarget).toThrow(expect.objectContaining({ name: 'CreatorError', message: expect.stringContaining(`chatState.${field} unavailable`) }));
    f.host.dispose();
  });

  it('stops on the first MVU readiness poll that observes an unavailable target', async () => {
    const f = await hostFixture();
    f.state.deferMvu = true;
    const errors = captureConsoleErrors();
    const probe = vi.spyOn(f.adapter, 'mvuReplyReady');
    const started = f.host.start(f.draft, 4).catch((error: unknown) => error);
    await vi.waitFor(() => expect(probe).toHaveReturnedWith(false));
    const pending = f.host.pending();
    Object.assign(f.context, { characterId: undefined });
    await runPoll(f);
    f.context.characterId = 0;
    f.processReply();
    f.timers.advance(POLL_INTERVAL_MS);

    const report = creatorFailureOf(await started, 'The operation did not complete. Retry.', { operation: 'start-opening', outcome: 'opening-pending' });
    expect(report).toMatchObject({ ...TARGET_UNAVAILABLE, reason: 'creator' });
    expect(f.host.pending()).toEqual(pending);
    expect(f.server()[1]).not.toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    expect(errors).not.toHaveBeenCalled();
    f.host.dispose();
  });

  it.each(['characterId', 'quickReply', 'variable', 'reply'] as const)('identifies the corrupt %s field in the copied opening failure', async (field) => {
    const f = await hostFixture();
    const errors = captureConsoleErrors();
    const chatText = 'private-saffron-chat-text';
    const prompt = 'private-saffron-model-prompt';
    const variable = 'private-saffron-variable-value';
    f.draft.protagonist.identity = prompt;
    f.context.chat[0]!.mes += chatText;
    Object.assign(f.context.chat[0]!.variables[0]!, { extension: variable });
    let paths: string[];
    if (field === 'characterId') {
      Object.assign(f.context, { characterId: false });
      paths = ['chatState.characterId: expected string | number, received boolean'];
    } else if (field === 'quickReply') {
      class QuickReplySetLink { set = { prompt, variable }; }
      Object.assign(f.context.chatMetadata, { quickReply: { setList: [new QuickReplySetLink()] } });
      paths = ['chatMetadata.quickReply.setList[0]: Invalid input: expected JSON value, received QuickReplySetLink'];
    } else if (field === 'variable') {
      class PrivateFixtureType { value = variable; }
      Object.assign(f.context.chat[0]!.variables[0]!.stat_data, { '004291': new PrivateFixtureType() });
      paths = ['chat[0].variables[0].stat_data[<key>]: Invalid input: expected JSON value, received object'];
    } else {
      f.draft.opening = { kind: 'generated', scene: prompt };
      duringReplyReadback(f, () => {
        Object.assign(f.context.chat[1]!, { gen_started: new Date(NaN), swipe_info: [{ gen_finished: () => chatText }] });
      });
      paths = ['chat[1].gen_started: Invalid input: expected valid Date, received Invalid Date',
        'chat[1].swipe_info[0].gen_finished: Invalid input: expected JSON value, received function'];
    }
    const error = await f.host.start(f.draft, 4).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(z.ZodError);
    const report = creatorFailureOf(error, 'The operation did not complete. Retry.',
      { operation: 'start-opening', outcome: f.host.pending() ? 'opening-pending' : 'chat-unchanged' });
    expect(report.reason).toBe('schema-invalid');
    expect(report.diagnostic).toContain(`Creator outcome: ${field === 'reply' ? 'opening-pending' : 'chat-unchanged'}`);
    const trace = /^Diagnostic ID: ([0-9a-f]{32})\n/u.exec(report.diagnostic)?.[1];
    expect(errors).toHaveBeenCalledWith(expect.stringContaining(`[trace=${trace}]`), error);
    for (const path of paths) expect(report.diagnostic).toContain(path);
    for (const secret of [chatText, prompt, variable]) expect(report.diagnostic).not.toContain(secret);
    if (field === 'variable') {
      expect(report.diagnostic).not.toContain('004291');
      expect(report.diagnostic).not.toContain('PrivateFixtureType');
    }
    f.host.dispose();
  });

  it('requires Resume after the target disappears for one MVU initialization poll', async () => {
    const f = await hostFixture();
    for (const owner of [window, window.parent]) Reflect.deleteProperty(owner, 'Mvu');
    const errors = captureConsoleErrors();
    const waiting = vi.spyOn(f.adapter, 'waitForMvu');
    const started = f.host.start(f.draft, 4).catch((error: unknown) => error);
    await vi.waitFor(() => expect(waiting).toHaveBeenCalledOnce());
    await f.timers.armed(POLL_INTERVAL_MS);
    const pending = f.host.pending();
    Object.assign(f.context, { characterId: undefined });
    await runPoll(f);
    f.context.characterId = 0;
    for (const owner of [window, window.parent]) Object.assign(owner, { Mvu: {} });
    f.timers.advance(POLL_INTERVAL_MS);
    expect(await started).toMatchObject(TARGET_UNAVAILABLE);
    expect(f.host.pending()).toEqual(pending);
    expect(f.state.appended).toBe(0); expect(errors).not.toHaveBeenCalled();
    await f.host.resume();
    expect(f.state.appended).toBe(1); f.host.dispose();
  });

  it('creates the opening reply only after MVU has initialized for the reloaded page', async () => {
    const f = await hostFixture();
    for (const owner of [window, window.parent]) Reflect.deleteProperty(owner, 'Mvu');
    const started = f.host.start(f.draft, 4);
    await vi.waitFor(() => expect(f.server()[1]).toMatchObject({ extra: { type: 'narrator' } }));
    // Several MVU readiness polls pass without the reply being created.
    for (let poll = 0; poll < 3; poll += 1) {
      await f.timers.armed(POLL_INTERVAL_MS);
      f.timers.advance(POLL_INTERVAL_MS);
    }
    await f.timers.armed(POLL_INTERVAL_MS);
    expect(f.state.appended).toBe(0);
    for (const owner of [window, window.parent]) Object.assign(owner, { Mvu: {} });
    f.timers.advance(POLL_INTERVAL_MS);
    await started;
    expect(f.state.appended).toBe(1); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('keeps the chat for an unconfirmed save and continues once that save lands', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const f = await hostFixture();
    const save = f.context.saveChat;
    let land: (() => void) | undefined;
    let landed = false;
    f.context.saveChat = async (...args) => {
      f.context.saveChat = save;
      await new Promise<void>((resolve) => { land = resolve; });
      try { return await save(...args); } finally { landed = true; }
    };
    const started = f.host.start(f.draft, 4).catch((error: unknown) => error);
    await vi.waitFor(() => expect(land).toBeTypeOf('function'));
    f.timers.advance(HOST_TIMEOUT_MS);
    expect(creatorFailureOf(await started, 'The operation did not complete. Retry.', { operation: 'start-opening', outcome: 'opening-pending' }))
      .toMatchObject({ key: 'The saved result still needs confirmation.' });
    expect(f.host.pending()).not.toBeNull();
    const held = await f.host.resume().catch((error: unknown) => error);
    expect(creatorFailureOf(held, 'The operation did not complete. Retry.', { operation: 'resume-opening', outcome: 'opening-pending' }))
      .toMatchObject({ key: 'The operation stopped or confirmation timed out. Check the saved result first.', reason: 'host-operation-timeout' });
    land?.();
    // The chat stays locked until the abandoned save settles.
    await vi.waitFor(() => expect(landed).toBe(true));
    expect(f.server()).toHaveLength(2);
    await f.host.resume();
    expect(f.host.pending()).toBeNull(); expect(f.state.appended).toBe(1); f.host.dispose();
  });

  it('reports a host timeout once with the trace and host evidence the copied diagnostic shows', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const f = await hostFixture();
    const chatReads = vi.fn();
    for (const owner of [window, window.parent]) {
      const fetch = Reflect.get(owner, 'fetch') as (url: string, init: RequestInit) => Promise<unknown>;
      Object.assign(owner, { fetch: (url: string, init: RequestInit) => {
        if (url !== '/api/chats/get') return fetch(url, init);
        chatReads();
        return new Promise(() => undefined);
      } });
    }
    const started = f.host.start(f.draft, 4).catch((error: unknown) => error);
    await vi.waitFor(() => expect(chatReads).toHaveBeenCalled());
    f.timers.advance(HOST_TIMEOUT_MS);
    const failure = creatorFailureOf(await started, 'The operation did not complete. Retry.', { operation: 'start-opening', outcome: 'chat-unchanged' });
    expect(failure).toMatchObject({ reason: 'host-operation-timeout',
      key: 'The operation stopped or confirmation timed out. Check the saved result first.' });
    expect(failure.diagnostic).toContain('Host operation: readChatFile');
    expect(failure.diagnostic).toContain('Timeout (ms): 20000');
    expect(errors).toHaveBeenCalledOnce();
    expect(errors.mock.calls[0]?.[0]).toContain('Tavern opening start failed');
    const trace = /\[trace=([0-9a-f]{32})\]/u.exec(String(errors.mock.calls[0]?.[0]))?.[1];
    expect(failure.diagnostic).toContain(`Diagnostic ID: ${trace}`);
    expect([...f.books.keys()]).toEqual(['shared']); f.host.dispose();
  });
});

describe('opening start without avoidable stops', () => {
  it('uses floor-zero variables that MVU initializes during the first chat read on the same Start', async () => {
    const f = await hostFixture();
    const message = f.context.chat[0]!;
    const initialized = clone(message.variables[0]!);
    initialized.stat_data.世界.遭遇冷却 = 7;
    // Neither the saved chat nor the page has MVU data until native initialization runs.
    (message.variables as unknown[])[0] = {};
    await f.context.saveChat();
    const readChat = f.adapter.readChat;
    vi.spyOn(f.adapter, 'readChat').mockImplementationOnce(async (...args) => {
      const saved = await readChat(...args);
      message.variables[0] = clone(initialized);
      return saved;
    });
    await f.host.start(f.draft, 4);
    const setup = f.server()[1] as OpeningMessage;
    expect(messageValues(setup)).toMatchObject({ schema: serializedMvuSchema, stat_data: { 世界: { 遭遇冷却: 7 }, 主角: { 姓名: '青.禾' } } });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('uses the current variables when MVU updates an initialized floor zero during the first chat read', async () => {
    const f = await hostFixture();
    const readChat = f.adapter.readChat;
    vi.spyOn(f.adapter, 'readChat').mockImplementationOnce(async (...args) => {
      const saved = await readChat(...args);
      f.context.chat[0]!.variables[0]!.stat_data.世界.遭遇冷却 = 9;
      return saved;
    });
    await f.host.start(f.draft, 4);
    expect(messageValues(f.server()[1] as OpeningMessage)).toMatchObject({ stat_data: { 世界: { 遭遇冷却: 9 } } });
    f.host.dispose();
  });
  it('stops without a write or checkpoint when the page changes swipe during the first chat read', async () => {
    const f = await hostFixture();
    const persisted = f.server();
    const readChat = f.adapter.readChat;
    vi.spyOn(f.adapter, 'readChat').mockImplementationOnce(async (...args) => {
      const saved = await readChat(...args);
      f.context.chat[0]!.swipe_id = 1;
      return saved;
    });
    const checkpoint = vi.spyOn(IDBObjectStore.prototype, 'put');
    await expect(f.host.start(f.draft, 4)).rejects.toMatchObject(
      creatorFailure('The current chat changed or was modified. This opening was stopped. Changed fields: /target.'));
    expect(f.server()).toEqual(persisted); expect([...f.books.keys()]).toEqual(['shared']);
    expect(checkpoint).not.toHaveBeenCalled(); expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  const guideFailures = {
    'denied settings read': (f: HostFixture) => {
      f.adapter.readWorldbook = async () => { throw new Error('Settings read denied'); };
    },
    'interrupted empty book creation': (f: HostFixture) => {
      f.adapter.createEmptyWorldbook = async () => { throw new Error('Interrupted'); };
    },
    'unavailable readback': (f: HostFixture) => {
      const read = f.adapter.readWorldbook;
      let reads = 0;
      f.adapter.readWorldbook = async (...args) => {
        reads += 1;
        if (reads === 2) throw new Error('Readback unavailable');
        return read(...args);
      };
    },
  };
  it.each((['fixed', 'generated'] as const).flatMap((kind) => Object.keys(guideFailures).map((failure) => [kind, failure] as const)))(
    'saves a %s opening and warns about its guide after a %s', async (kind, failure) => {
      const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const f = await hostFixture();
      if (kind === 'generated') f.draft.opening = { kind, scene: '山门' };
      guideFailures[failure as keyof typeof guideFailures](f);
      await f.host.start(f.draft, 4);
      const [, setup, reply] = f.server() as [unknown, OpeningMessage, OpeningMessage];
      // Floor zero keeps the full settings the guide would have held.
      expect(setup.extra).toHaveProperty(OPENING_OWNERSHIP_KEY);
      expect(setup.mes).toContain('身份: 游方散修');
      expect(reply.mes).toContain('晨光映入山门，你踏上新的旅途。');
      expect(f.state).toMatchObject({ appended: 1, parsed: 1, reloads: 1 });
      expect(screen.getByRole('alert').textContent).toBe(ccText(
        'The opening guide worldbook could not be saved. Your full settings are in the opening setup at the top of the chat, where you can copy them.'));
      expect(warnings).toHaveBeenCalledWith(expect.stringContaining('opening guide worldbook was not saved'), expect.any(Error));
      expect(f.books.get('shared')).toEqual(f.shared);
      expect(f.host.pending()).toBeNull(); f.host.dispose();
    });
  it('warns about a missing guide once floor zero is saved, before generation can interrupt the opening', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = await hostFixture();
    f.adapter.readWorldbook = async () => { throw new Error('Settings read denied'); };
    await leaveAwaitingGeneration(f);
    expect(screen.getByRole('alert').textContent).toBe(ccText(
      'The opening guide worldbook could not be saved. Your full settings are in the opening setup at the top of the chat, where you can copy them.'));
    await f.host.resume();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('names a verified opening awaiting local cleanup, in this frame and after a remount', async () => {
    const f = await hostFixture();
    await leaveCompletedPending(f);
    expect(f.host.savedPending()).toBe(true);
    await expect(f.host.inspectRecoveryAction()).resolves.toBe('clean-up');
    f.host.dispose();
    const remounted = await createCharacterCreatorSession(f.adapter, window);
    sessions.push(remounted);
    expect(remounted.savedPending()).toBe(false);
    await expect(remounted.inspectRecoveryAction()).resolves.toBe('clean-up');
    expect(remounted.savedPending()).toBe(true);
  });
  it('never writes an existing book it does not own and still saves the playable turn', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = await hostFixture();
    const unrelated: OpeningWorldbook = { entries: { '3': { uid: 3, comment: '玩家的书', content: '保留' } } };
    const read = f.adapter.readWorldbook;
    let name = '';
    f.adapter.readWorldbook = async (scope, bookName) => {
      // Another tool created a book under this attempt's name before the guide's first read.
      if (!name) { name = bookName; f.books.set(bookName, clone(unrelated)); }
      return read(scope, bookName);
    };
    const writes = vi.spyOn(f.adapter, 'writeWorldbook');
    await f.host.start(f.draft, 4);
    expect(writes).not.toHaveBeenCalled(); expect(f.books.get(name)).toEqual(unrelated);
    expect(f.server()[1]).toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('starts once the page and the saved chat converge on a later Quick Reply selection', async () => {
    const f = await hostFixture();
    const onDisk = { setList: [] };
    const onScreen = { setList: [{ set: 'Default', isVisible: false }] };
    const converged = { setList: [{ set: 'Combat', isVisible: true }] };
    f.setServerMetadata({ ...f.context.chatMetadata, quickReply: onDisk });
    Object.assign(f.context.chatMetadata, { quickReply: onScreen });
    const started = f.host.start(f.draft, 4);
    await f.timers.armed(POLL_INTERVAL_MS);
    f.timers.advance(500);
    // The player picks a third set, and Tavern saves it, before the recheck.
    Object.assign(f.context.chatMetadata, { quickReply: clone(converged) });
    f.setServerMetadata({ ...f.context.chatMetadata });
    f.timers.advance(3_000);
    await started;
    expect(f.server()[0]).toHaveProperty('chat_metadata.quickReply', converged);
    expect(f.context.chatMetadata).toHaveProperty('quickReply', converged);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('names a reply with MVU variables but no MVU marker and finishes after a manual reparse', async () => {
    captureConsoleErrors();
    const f = await hostFixture(); f.state.deferMvu = true;
    // Another script copies floor zero's variables onto the reply that MVU never processed.
    const append = f.adapter.appendReply;
    f.adapter.appendReply = async (...args) => {
      await append(...args);
      Object.assign(f.context.chat[1]!, { variables: [clone(messageValues(f.context.chat[0]!))] });
    };
    const failed = expect(f.host.start(f.draft, 4)).rejects.toMatchObject(changedFields(
      'The opening reply has MVU variables but no MVU status marker, so its processing cannot be confirmed. Reprocess the first turn’s variables with MVU, then continue the opening.',
      'Missing evidence: /reply/mes (<StatusPlaceHolderImpl/>).'));
    const polls = vi.spyOn(f.adapter, 'mvuReplyReady');
    await vi.waitFor(() => expect(polls).toHaveReturnedWith(false), { interval: 1 });
    polls.mockRestore();
    f.timers.advance(REPLY_CONFIRMATION_TIMEOUT_MS);
    await failed;
    expect(f.host.pending()).not.toBeNull();
    expect(f.server()[1]).not.toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    f.processReply(); await f.context.saveChat();
    await f.host.resume();
    expect(f.state).toMatchObject({ appended: 1, parsed: 1 });
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it.each(['fixed', 'generated', 'resumed'] as const)('reads the chat file only where it can have changed in a %s opening', async (path) => {
    const f = await hostFixture();
    if (path !== 'fixed') f.draft.opening = { kind: 'generated', scene: '山门' };
    if (path === 'resumed') await leaveAwaitingGeneration(f);
    const reads = vi.spyOn(f.adapter, 'readChat');
    await (path === 'resumed' ? f.host.resume() : f.host.start(f.draft, 4));
    // Start's verification, after guide I/O, the setup readback, before and after
    // the generated reply is processed ahead of its save, after MVU and the final readback. A fixed opening has no generation gap;
    // a resumed one has a saved setup and so no guide I/O or setup save.
    expect(reads).toHaveBeenCalledTimes({ fixed: 5, generated: 7, resumed: 5 }[path]);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it.each(['fixed', 'generated'] as const)('decodes a fresh %s draft once outside its persistence boundaries', async (kind) => {
    const f = await hostFixture();
    if (kind === 'generated') f.draft.opening = { kind, scene: '山门' };
    // Count every run of the draft schema, nested ones included.
    const schema = openingDraftSchema as unknown as { _zod: { run: (...args: unknown[]) => unknown } };
    const run = schema._zod.run;
    let runs = 0;
    schema._zod.run = (...args) => { runs += 1; return run.apply(schema._zod, args); };
    try { await f.host.start(f.draft, 4); }
    finally { schema._zod.run = run; }
    // Start and pending creation each parse once. The checkpoint validates
    // the current draft and reads its v1 projection back through the v2 codec.
    expect(runs).toBe(4);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });

  it('keeps a Start stopped before its first write editable, with the chat and draft unchanged', async () => {
    const f = await hostFixture();
    f.host.saveDraft(f.draft, 3);
    const draft = f.host.rawDraft(); const persisted = f.server();
    let held!: () => void;
    const read = f.adapter.readWorldbook;
    f.adapter.readWorldbook = async (...args) => {
      await new Promise<void>((resolve) => { held = resolve; });
      return read(...args);
    };
    const stopped = expect(f.host.start(f.draft, 4)).rejects.toMatchObject({ ending: 'cancelled' });
    await vi.waitFor(() => expect(held).toBeTypeOf('function'));
    expect(f.host.cancel()).toBe(true); held();
    await stopped;
    expect(f.host.pending()).toBeNull();
    expect(f.server()).toEqual(persisted); expect([...f.books.keys()]).toEqual(['shared']);
    f.host.dispose();
    const remounted = await createCharacterCreatorSession(f.adapter, window);
    sessions.push(remounted);
    expect(remounted.pending()).toBeNull();
    expect(remounted.rawDraft()).toBe(draft);
    expect(() => remounted.resetDraft()).not.toThrow();
  });

  it('keeps a completed two-message guide the player bound, without book I/O during upkeep', async () => {
    const f = await hostFixture(); await f.host.start(f.draft, 4); f.host.dispose();
    const { worldbookName } = f.adapter.completedOpening()!;
    f.bindings.global.push(worldbookName); f.bindings.character.additional.push(worldbookName);
    const bindings = clone(f.bindings);
    const reads = vi.spyOn(f.adapter, 'readWorldbook');
    const unbinds = vi.spyOn(f.adapter, 'unbindOpeningWorldbook');
    const host = await createCharacterCreatorSession(f.adapter, window);
    sessions.push(host);
    await host.maintainCompletedOpening();
    expect(reads).not.toHaveBeenCalled(); expect(unbinds).not.toHaveBeenCalled();
    expect(f.bindings).toEqual(bindings);
  });
  it('runs a Start requested during background upkeep after the upkeep instead of joining it', async () => {
    const f = await hostFixture(); await f.host.start(f.draft, 4); await asHistoricalCompletion(f); f.host.dispose();
    const host = await createCharacterCreatorSession(f.adapter, window);
    sessions.push(host);
    const read = f.adapter.readWorldbook;
    let release: (() => void) | undefined;
    f.adapter.readWorldbook = async (...args) => {
      await new Promise<void>((resolve) => { release = resolve; });
      return read(...args);
    };
    const maintenance = host.maintainCompletedOpening();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    f.adapter.readWorldbook = read;
    const started = host.start(f.draft, 4).then(() => 'resolved', (error: unknown) => error);
    release!(); await maintenance;
    // The completed chat cannot start again: Start ran on its own and refused it.
    expect(await started).toMatchObject(creatorFailure(PREPARE_CHANGE));
  });

  it('finishes when the saved reply has no swipe list and the page has its singleton list', async () => {
    const f = await hostFixture();
    duringReplyReadback(f, async () => {
      await f.context.saveChat();
      const file = f.server() as [unknown, OpeningMessage, OpeningMessage];
      // Tavern's ensureSwipes adds the singleton list only to the page copy.
      Reflect.deleteProperty(file[2], 'swipes');
      f.replaceSavedChat(file);
    });
    await f.host.start(f.draft, 4);
    expect(f.server()[1]).toHaveProperty(['extra', OPENING_OWNERSHIP_KEY]);
    expect(f.host.pending()).toBeNull(); f.host.dispose();
  });
  it('accepts a greeting swipe a display Regex decorated, and refuses a card whose greeting list lacks the exact marker', async () => {
    const f = await hostFixture();
    // AI_OUTPUT Regexes rewrite the greeting swipes, never the card's alternate_greetings.
    const message = f.context.chat[0]!;
    message.mes = `<div class="opening">${message.mes}</div>`; message.swipes[0] = message.mes;
    await f.context.saveChat();
    await f.host.start(f.draft, 4);
    expect(f.host.pending()).toBeNull(); f.host.dispose();

    const decorated = await hostFixture();
    decorated.context.characters[0]!.data.alternate_greetings = ['<div class="opening">[重塑仙缘]</div>'];
    const session = await createCharacterCreatorSession(decorated.adapter, window);
    sessions.push(session);
    expect(session.initialError).toMatchObject({ key: 'Use a supported DaoYuan character card ({versions}).' });
  });
});
