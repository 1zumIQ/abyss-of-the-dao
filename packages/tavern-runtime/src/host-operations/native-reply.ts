import { HostOperationEndedError } from './errors';
import { nativeTavernEvents, readSillyTavernContext } from './host-window';
import { hostCapabilityUnavailable, requireHostFunction } from './host-function';
import { observeGenerationRequests } from './generation-stream';
import { isHostRecord, readProperty } from './values';

export type NativeReplyRequest = Readonly<{
  /** The chat message this turn's prompt leaves out; it stays in the chat. */
  hiddenMessageId: number;
  /** This turn's own prompts at the end of the chat history, in prompt order. */
  prompts: readonly Readonly<{ role: 'system' | 'user'; text: string }>[];
  /** Saved in the finished reply's `extra`, so a stopped or failed one never carries it. */
  extra: Readonly<Record<string, unknown>>;
  /** Throws for a reply text the chat must not keep. */
  validate: (text: string) => void;
  /**
   * Runs before each save of this turn's messages: a save writes the page's
   * whole chat, so bring in what another window saved meanwhile. A rejection
   * refuses the reply; the turn then saves nothing itself.
   */
  beforeSave: () => Promise<void>;
}>;

/** One native turn in progress. `settled` resolves once the chat holds the finished reply. */
export interface NativeReply {
  readonly settled: Promise<void>;
  /** Whether the native turn can still change the chat with an unfinished reply. */
  readonly unfinished: boolean;
  /** Stops a reply that has not finished; a finished one keeps being processed and saved. */
  stop(): void;
}

// SillyTavern's extension_prompt_types and extension_prompt_roles, which its context does not expose.
const IN_CHAT = 1;
const PROMPT_ROLES = { system: 0, user: 1 } as const;
const PROMPT_KEY = 'daoyuan_native_reply_';
const CHAT_COMPLETION_PATH = '/api/backends/chat-completions/generate';

/**
 * SillyTavern and Tavern Helper mark the Tavern page's own body from the point
 * a request passes its preflight checks until it ends; a request that exits
 * during preflight (offline, failed ping) never marks it. A script frame's
 * body is another document and never carries the mark.
 */
export function isTavernGenerating(owner: Window): boolean {
  return owner.document.body.dataset.generating === 'true';
}

/** Edits a message's `extra` and the copy its active swipe restores it from. */
function editExtra(message: Record<string, unknown>, edit: (extra: Record<string, unknown>) => void): void {
  if (!isHostRecord(message.extra)) message.extra = {};
  edit(message.extra as Record<string, unknown>);
  const info = readProperty(message.swipe_info, typeof message.swipe_id === 'number' ? `${message.swipe_id}` : '0');
  if (isHostRecord(info) && isHostRecord(info.extra)) edit(info.extra);
}

/** Takes the player's unsent text out of the way: a native turn would run or drop it. */
function setAsideInput(owner: Window): () => void {
  const input = owner.document.querySelector<HTMLTextAreaElement>('#send_textarea');
  if (!input) return () => {};
  let draft = input.value;
  const write = (value: string) => {
    input.value = value;
    input.dispatchEvent(new (owner as Window & typeof globalThis).Event('input', { bubbles: true }));
  };
  if (draft) write('');
  // Tavern empties the box again some time into the turn. Text typed until then
  // replaces the draft, and only the player's own clearing discards it.
  const track = (event: Event) => { if (input.value || event.isTrusted) draft = input.value; };
  input.addEventListener('input', track);
  return () => {
    input.removeEventListener('input', track);
    if (draft && input.value === '') write(draft);
    draft = '';
  };
}

/**
 * Generates the chat's next reply as SillyTavern's own send button does, so
 * the player's preset, extensions and tools handle the request, the stream and
 * the message. The turn is automatic, so it sends no user message. A stopped,
 * failed or refused reply leaves the chat; the caller owns the chat meanwhile.
 */
export function startNativeReply(owner: Window, request: NativeReplyRequest): NativeReply {
  const context = () => readSillyTavernContext(owner);
  const start = context();
  const call = (name: string, ...args: unknown[]) => requireHostFunction(start, name).call(start, ...args);
  for (const name of ['generate', 'stopGeneration', 'setExtensionPrompt', 'deleteLastMessage', 'saveChat']) requireHostFunction(start, name);
  const listen = nativeTavernEvents(start);
  const listenFirst = nativeTavernEvents(start, true) ?? listen;
  const ignore = readProperty(start.symbols, 'ignore');
  const hidden = readProperty(start.chat, String(request.hiddenMessageId));
  if (!listen || !listenFirst) throw hostCapabilityUnavailable('eventSource');
  if (typeof ignore !== 'symbol') throw hostCapabilityUnavailable('symbols.ignore');
  if (!Array.isArray(start.chat) || !isHostRecord(hidden) || !isHostRecord(hidden.extra)) throw hostCapabilityUnavailable('chat');

  const length = start.chat.length;
  const identify = () => {
    const current = context();
    return JSON.stringify([current.characterId, requireHostFunction(current, 'getCurrentChatId').call(current)]);
  };
  const target = identify();
  const previousProcessor = start.streamingProcessor;
  /** This turn's streaming processor; a failed earlier turn leaves its own behind. */
  const processor = () => {
    const current = context().streamingProcessor;
    return current === previousProcessor ? undefined : current;
  };
  let stopped = false;
  let done = false;
  let finished: Record<string, unknown> | null = null;
  /** Whether a reply that does not stream comes with tool calls: not until its response is known, if its request offered tools. */
  let toolCalls: 'none' | 'unknown' | 'present' = 'none';
  let reconciled = Promise.resolve();
  let conflict: { error: unknown } | undefined;

  const setPrompts = (present: boolean) => {
    for (const [index, { role, text }] of request.prompts.entries()) {
      const key = `${PROMPT_KEY}${index}`;
      if (present) call('setExtensionPrompt', key, text, IN_CHAT, request.prompts.length - 1 - index, false, PROMPT_ROLES[role]);
      // Loading a chat replaces the collection, so clear the current one.
      else if (isHostRecord(context().extensionPrompts)) Reflect.deleteProperty(context().extensionPrompts as object, key);
    }
    // `beforeSave` can have replaced the message's contents.
    const extra = readProperty(hidden, 'extra');
    if (!isHostRecord(extra)) return;
    if (present) (extra as Record<symbol, unknown>)[ignore] = true;
    else Reflect.deleteProperty(extra, ignore);
  };
  /** The last message, when this turn wrote it. */
  const readReply = (): Record<string, unknown> | null => {
    const { chat } = context();
    if (!Array.isArray(chat) || chat.length <= length || identify() !== target) return null;
    const last: unknown = chat.at(-1);
    return isHostRecord(last) && !last.is_user && !last.is_system ? last : null;
  };
  const abort = () => { call('stopGeneration'); };
  // SillyTavern creates a stream's own abort controller after the prompt is built, which an earlier stop missed.
  const requests = observeGenerationRequests(owner, {
    ownsStream: (signal) => signal === readProperty(readProperty(processor(), 'abortController'), 'signal'),
    onStream: () => { if (stopped) abort(); },
    // Tavern sends its request right after it announces the settings.
    ownsReply: (input) => toolCalls === 'unknown' && input === CHAT_COMPLETION_PATH,
    onReply: (data) => {
      const tools = context().ToolManager;
      const hasToolCalls = readProperty(tools, 'hasToolCalls');
      if (typeof hasToolCalls === 'function') toolCalls = hasToolCalls.call(tools, data) ? 'present' : 'none';
    },
  });
  const interrupted = () => requests.failed || readProperty(processor(), 'isStopped') === true;
  const finish = (reply: Record<string, unknown>) => {
    // SillyTavern streams '...' until the first text.
    request.validate(typeof reply.mes === 'string' && reply.mes !== '...' ? reply.mes : '');
    editExtra(reply, (extra) => { Object.assign(extra, request.extra); });
    finished = reply;
    // Extensions can generate for themselves while they process the reply.
    setPrompts(false);
  };
  const startPass = () => {
    // Text that came with a tool call was announced like a reply; the pass after the tool writes the reply.
    if (finished) editExtra(finished, (extra) => { for (const key of Object.keys(request.extra)) Reflect.deleteProperty(extra, key); });
    finished = null;
    toolCalls = 'none';
    setPrompts(true);
  };
  const reconcile = () => {
    const previous = reconciled;
    reconciled = (async () => {
      await previous;
      if (conflict) return;
      try { await request.beforeSave(); }
      catch (error) { conflict = { error }; }
    })();
    return reconciled;
  };
  const onReceived = () => {
    const calls = readProperty(processor(), 'toolCalls');
    const reply = readReply();
    if (!reply || stopped || conflict || interrupted() || (Array.isArray(calls) && calls.length > 0)) return;
    // Without streaming, Tavern announces the text before it looks for tool calls.
    if (!processor() && toolCalls !== 'none') { setPrompts(false); return; }
    try { finish(reply); }
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A later listener can still format this reply; the settled turn validates it again and reports it.
    catch { /* Not a finished reply yet. */ }
  };

  const restoreInput = setAsideInput(owner);
  const removals = [
    // Each native pass of this turn, such as the one after a tool call, needs the prompts.
    listenFirst('generation_started', (type, _options, dryRun) => { if (!dryRun && type !== 'quiet') startPass(); }),
    // A pass creates its own abort controller after it starts, which an earlier stop missed.
    listenFirst('GENERATION_AFTER_COMMANDS', (_type, _options, dryRun) => { if (stopped && !dryRun) abort(); }),
    listen('generate_after_data', (_data, dryRun) => { if (!dryRun) restoreInput(); }),
    // Tavern Helper announces its own generations' stops with their ID.
    listenFirst('generation_stopped', (id) => { if (typeof id !== 'string' && !finished) stopped = true; }),
    listen('chat_completion_settings_ready', (settings) => {
      const tools = readProperty(settings, 'tools');
      if (!finished && !processor()) toolCalls = Array.isArray(tools) && tools.length > 0 ? 'unknown' : 'none';
    }),
    // Tavern awaits what a listener returns before it saves.
    listenFirst('tool_calls_performed', (): unknown => reconcile()),
    // Before other listeners so a save of theirs keeps the evidence, and after those that format the reply.
    listenFirst('message_received', (): unknown => readReply() && reconcile().then(onReceived)),
    listen('message_received', onReceived),
    // Extensions can take long over the reply, such as MVU asking another model, and Tavern saves right after this.
    listen('character_message_rendered', (): unknown => readReply() && reconcile()),
  ];

  const discard = async () => {
    if (!readReply()) return;
    await call('deleteLastMessage');
    if (!conflict) await call('saveChat');
  };
  const settle = async (error?: Error) => {
    const reply = readReply();
    if (!interrupted() && !conflict && finished && finished === reply) return;
    // An extension can have saved a partial reply too, which removing it must not mix with another window's save.
    if (reply) await reconcile();
    try {
      if (stopped) throw new HostOperationEndedError('cancelled');
      if (conflict) throw conflict.error;
      if (error) throw error;
      if (interrupted()) throw new Error('The generation stream reported an error');
      if (!reply) throw new Error('Tavern finished the generation without a reply');
      finish(reply);
    } catch (failure) {
      await discard();
      throw failure;
    }
    await call('saveChat');
  };
  const run = async () => {
    let failure: Error | undefined;
    try { await call('generate', 'normal', { automatic_trigger: true }); }
    catch (error) {
      // SillyTavern can reject with a response body or an abort reason.
      failure = isHostRecord(error) && Object.isExtensible(error) ? error as unknown as Error
        : new Error('Tavern generation failed', { cause: error });
    }
    try { await settle(failure); }
    finally {
      done = true;
      for (const remove of removals) remove();
      requests.release();
      setPrompts(false);
      restoreInput();
    }
  };
  return {
    settled: run(),
    get unfinished() { return !done && !finished; },
    stop: () => {
      if (done || finished || stopped) return;
      stopped = true;
      abort();
    },
  };
}
