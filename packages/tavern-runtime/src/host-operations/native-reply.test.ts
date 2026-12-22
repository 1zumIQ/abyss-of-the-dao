import { afterEach, describe, expect, it, vi } from 'vitest';

import { createObservedTimers } from './__fixtures__/observed-timers';
import { createSillyTavernEmitter } from './__fixtures__/silly-tavern-emitter';
import type { NativeReplyRequest } from './native-reply';
import { createHostOperationScope } from './scope';
import { connectTavernHost } from './tavern-host';

const STORY = '晨光映入山门。';
const SETUP = '身份: 游方散修';
const RECEIPT = { receipt: 'opening-one' };

type ToolCall = { name: string; arguments: string };
type Packet = { text: string; toolCalls: ToolCall[] };
type Message = { mes: string; is_user: boolean; is_system?: boolean; extra: Record<string | symbol, unknown>;
  swipe_id: number; swipe_info: { extra: Record<string, unknown> }[] };
type Chunk = { choices: [{ delta: { content?: string; tool_calls?: { index: number; function: Partial<ToolCall> }[] } }] } | object;

const text = (content: string): Chunk => ({ choices: [{ delta: { content } }] });
/** A model that answers only with a tool call streams its arguments in pieces. */
const toolCall = (name: string, input: object): Chunk[] => {
  const json = JSON.stringify(input);
  return [{ name, arguments: '' }, { arguments: json.slice(0, 7) }, { arguments: json.slice(7) }]
    .map((call) => ({ choices: [{ delta: { tool_calls: [{ index: 0, function: call }] } }] }));
};

/** SSE as Tavern forwards it, without a content type. `hold` leaves the stream open after the chunks; `cut` breaks it. */
function stream(chunks: Chunk[], ending: 'done' | 'hold' | 'cut' = 'done') {
  return (signal: AbortSignal) => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
      signal.addEventListener('abort', () => { try { controller.error(signal.reason); } catch { /* Already closed. */ } });
      if (ending === 'done') { controller.enqueue(encoder.encode('data: [DONE]\n\n')); controller.close(); }
    },
    pull(controller) { if (ending === 'cut') controller.error(new TypeError('network error')); },
  }));
}

/**
 * SillyTavern 1.17-1.20's own chat turn, reduced to what other code can see:
 * its events and their order, its streaming processor, what it does to the
 * input box, and which failures it keeps in the chat instead of rejecting.
 */
function installTavern({ streaming = true, tools = undefined as object[] | undefined } = {}) {
  const events = createSillyTavernEmitter();
  const responses: ((signal: AbortSignal) => Response)[] = [];
  const requests: string[][] = [];
  const commands: string[] = [];
  const saves: Message[][] = [];
  const sent: string[] = [];
  const input = document.createElement('textarea');
  input.id = 'send_textarea';
  document.body.append(input);
  const createMessage = (mes: string, extra = {}): Message => ({ mes, is_user: false, extra: { ...extra }, swipe_id: 0, swipe_info: [{ extra: { ...extra } }] });
  let controller = new AbortController();

  class StreamingProcessor {
    toolCalls: ToolCall[] = [];
    isStopped = false;
    isFinished = false;
    abortController = new AbortController();
    message = createMessage('...', { api: 'openai' });
    generator = async function* (this: StreamingProcessor): AsyncGenerator<Packet> {
      const response = await window.fetch('/api/backends/chat-completions/generate', { method: 'POST', signal: this.abortController.signal });
      const packet: Packet = { text: '', toolCalls: [] };
      const reader = response.body!.pipeThrough(new TextDecoderStream() as never).getReader() as ReadableStreamDefaultReader<string>;
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        for (const line of part.value.split('\n')) {
          if (!line.startsWith('data: {')) continue;
          const delta = JSON.parse(line.slice(6)).choices?.[0]?.delta;
          packet.text += delta?.content ?? '';
          for (const { index, function: call } of delta?.tool_calls ?? []) {
            const target = packet.toolCalls[index] ??= { name: '', arguments: '' };
            target.name += call.name ?? ''; target.arguments += call.arguments ?? '';
          }
          yield packet;
        }
      }
    };
    async generate(): Promise<void> {
      context.chat.push(this.message);
      try {
        for await (const packet of this.generator()) {
          if (this.isStopped || this.isFinished) return;
          this.toolCalls = packet.toolCalls;
          if (packet.text) this.message.mes = packet.text;
        }
        this.isFinished = true;
      } catch {
        // Tavern keeps the partial text of an aborted or broken stream; only a broken one counts as stopped.
        if (!this.isFinished) this.isStopped = true;
      }
    }
  }

  const receive = async (type: string) => {
    await events.emit('message_received', context.chat.length - 1, type);
    await events.emit('character_message_rendered', context.chat.length - 1, type);
  };
  const generate = async (type: string, options: { automatic_trigger?: boolean }, depth = 0): Promise<unknown> => {
    await events.emit('generation_started', type, options, false);
    controller = new AbortController();
    const callTools = async (toolCalls: ToolCall[]) => {
      context.chat.push({ ...createMessage('Tool calls', { tool_invocations: toolCalls }), is_system: true });
      await events.emit('tool_calls_performed', toolCalls);
      await context.saveChat();
      return generate(type, options, depth + 1);
    };
    if (depth === 0) {
      if (input.value.startsWith('/')) commands.push(input.value);
      if (!options.automatic_trigger && input.value) context.chat.push({ ...createMessage(input.value), is_user: true });
    }
    await events.emit('GENERATION_AFTER_COMMANDS', type, options, false);
    if (depth === 0) { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); }
    requests.push([
      ...context.chat.filter((message) => !message.extra[context.symbols.ignore]).map((message) => message.mes),
      ...Object.values(context.extensionPrompts).sort((a, b) => b.depth - a.depth).map((prompt) => prompt.value),
    ]);
    await events.emit('generate_after_data', {}, false);
    const processor = streaming ? new StreamingProcessor() : null;
    if (processor) context.streamingProcessor = processor;
    await events.emit('chat_completion_settings_ready', { tools });
    if (!processor) {
      const response = await window.fetch('/api/backends/chat-completions/generate', { method: 'POST', signal: controller.signal });
      const { error, message, toolCalls } = await response.json() as { error?: object; message?: string; toolCalls?: ToolCall[] };
      if (error) throw error;
      context.chat.push(createMessage(message ?? '', { api: 'openai' }));
      await receive(type);
      if (toolCalls) return callTools(toolCalls);
      await context.saveChat();
      return;
    }
    await processor.generate();
    if (processor.isStopped) {
      await events.emit('message_received', context.chat.length - 1, type);
      return;
    }
    await receive(type);
    await context.saveChat();
    context.streamingProcessor = null;
    if (processor.toolCalls.length === 0) return;
    if (processor.message.mes === '...') context.chat.pop();
    await callTools(processor.toolCalls);
  };
  const context = {
    chat: [createMessage(`<pre>${SETUP}</pre>\n\n[creator]`)],
    characterId: 0,
    chatId: 'chat-one',
    getCurrentChatId: () => context.chatId,
    symbols: { ignore: Symbol.for('ignore') },
    extensionPrompts: {} as Record<string, { value: string; depth: number }>,
    setExtensionPrompt: (key: string, value: string, _position: number, depth: number) => { context.extensionPrompts[key] = { value, depth }; },
    streamingProcessor: null as StreamingProcessor | null,
    ToolManager: { hasToolCalls: (data: { toolCalls?: ToolCall[] }) => data.toolCalls !== undefined },
    eventSource: events,
    generate,
    stopGeneration: () => {
      controller.abort(new Error('Stopped'));
      const processor = context.streamingProcessor;
      if (processor) { processor.isFinished = true; processor.abortController.abort(new Error('Stopped')); }
      void events.emit('generation_stopped');
    },
    deleteLastMessage: async () => { context.chat.pop(); },
    saveChat: async () => { saves.push(JSON.parse(JSON.stringify(context.chat)) as Message[]); },
  };
  const fetch = vi.fn(async (_path: string, init: RequestInit) => {
    init.signal!.throwIfAborted();
    sent.push(_path);
    const respond = responses.shift();
    if (!respond) throw new Error('Unexpected model request');
    return respond(init.signal!);
  });
  Object.assign(window, { SillyTavern: { getContext: () => context }, fetch });
  return { context, events, responses, requests, sent, commands, saves, input, fetch, saved: () => saves.at(-1) };
}
type Tavern = ReturnType<typeof installTavern>;

/** Formats a tool-only stream as SPreset does: by wrapping the native processor's generator. */
function installToolStoryPreset(tavern: Tavern, format: (call: { name: string; input: never }) => string) {
  tavern.events.on('chat_completion_settings_ready', () => {
    const processor = tavern.context.streamingProcessor!;
    const native = processor.generator;
    processor.generator = async function* (this: typeof processor) {
      let calls: ToolCall[] = [];
      for await (const packet of native.call(this)) {
        calls = packet.toolCalls;
        yield { ...packet, toolCalls: [] };
      }
      yield { text: calls.map((call) => format({ name: call.name, input: JSON.parse(call.arguments) as never })).join('\n'), toolCalls: [] };
    };
  });
}

function startReply(overrides: Partial<NativeReplyRequest> = {}, scope = createHostOperationScope({ operation: 'opening start' })) {
  const reply = connectTavernHost(window).generateReply(scope, {
    hiddenMessageId: 0,
    prompts: [{ role: 'system', text: SETUP }, { role: 'user', text: 'Write the opening.' }],
    extra: RECEIPT,
    validate: (mes) => { if (!mes.trim()) throw new Error('Empty reply'); },
    beforeSave: async () => {},
    ...overrides,
  });
  return { reply, scope };
}

const texts = (messages: Message[] | undefined) => messages?.map((message) => message.mes);
const partial = (tavern: Tavern) => vi.waitFor(() => expect(tavern.context.chat[1]?.mes).toBe('晨光'), { interval: 1 });

afterEach(() => {
  for (const key of ['SillyTavern', 'fetch']) Reflect.deleteProperty(window, key);
  delete document.body.dataset.generating;
  document.body.replaceChildren();
});

describe('native Tavern reply', () => {
  it.each([
    { name: 'write_story', input: { title: '启程', paragraphs: ['晨光映入山门。', '青禾迈出第一步。'] },
      format: ({ input }: { input: { title: string; paragraphs: string[] } }) => [input.title, ...input.paragraphs].join('\n') },
    { name: 'emit_reply', input: { thinking: '构思', final: { body: STORY } },
      format: ({ input }: { input: { final: { body: string } } }) => input.final.body },
  ])('saves the story a preset formats from a tool-only $name stream, as ordinary chat does', async ({ name, input, format }) => {
    const tavern = installTavern();
    installToolStoryPreset(tavern, format as never);
    tavern.responses.push(stream(toolCall(name, input)), stream(toolCall(name, input)));
    await tavern.context.generate('normal', {});
    const ordinary = tavern.context.chat.pop()!.mes;

    await startReply().reply;

    expect(ordinary).toBe(format({ input } as never));
    expect(texts(tavern.saved())!.slice(1)).toEqual([ordinary]);
    expect(tavern.saved()![1]).toMatchObject({ extra: { api: 'openai', ...RECEIPT }, swipe_info: [{ extra: RECEIPT }] });
  });

  it.each([true, false])('saves an ordinary text reply with streaming=%s', async (streaming) => {
    const tavern = installTavern({ streaming });
    tavern.responses.push(streaming ? stream([text('晨光映入'), text('山门。')]) : () => Response.json({ message: STORY }));
    const saves = tavern.saves.length;

    await startReply().reply;

    expect(texts(tavern.saved())!.slice(1)).toEqual([STORY]);
    expect(tavern.saved()![1]!.extra).toMatchObject(RECEIPT);
    expect(tavern.saves).toHaveLength(saves + 1);
  });

  it('sends its prompts in place of the hidden message and leaves nothing behind', async () => {
    const tavern = installTavern();
    tavern.responses.push(stream([text(STORY)]));
    let whileProcessing: object = {};
    tavern.events.on('message_received', () => { whileProcessing = { ...tavern.context.extensionPrompts }; });

    await startReply().reply;

    expect(tavern.requests).toEqual([[SETUP, 'Write the opening.']]);
    // An extension that generates for itself while it processes the reply does not see them.
    expect(whileProcessing).toEqual({});
    expect(tavern.context.extensionPrompts).toEqual({});
    expect(Object.getOwnPropertySymbols(tavern.context.chat[0]!.extra)).toEqual([]);
    expect(window.fetch).toBe(tavern.fetch);
  });

  it('keeps the unsent input without running or sending it', async () => {
    const tavern = installTavern();
    tavern.input.value = '/cut 0';
    tavern.responses.push(stream([text(STORY)]));

    await startReply().reply;

    expect(tavern.input.value).toBe('/cut 0');
    expect(tavern.commands).toEqual([]);
    expect(tavern.context.chat.some((message) => message.is_user)).toBe(false);
  });

  it('keeps the text the player typed while the turn was starting', async () => {
    const tavern = installTavern();
    tavern.input.value = '第一稿';
    tavern.events.on('GENERATION_AFTER_COMMANDS', () => {
      tavern.input.value = '第二稿';
      tavern.input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    tavern.responses.push(stream([text(STORY)]));

    await startReply().reply;

    expect(tavern.input.value).toBe('第二稿');
  });

  it.each([true, false])('takes over another window\'s save before any save of the reply with streaming=%s', async (streaming) => {
    const tavern = installTavern({ streaming });
    tavern.responses.push(streaming ? stream([text(STORY)]) : () => Response.json({ message: STORY }));
    const beforeSave = async () => { tavern.context.chat[0]!.mes = 'Another window\'s note'; };
    tavern.events.on('message_received', () => tavern.context.saveChat());

    await startReply({ beforeSave }).reply;

    expect(tavern.saves.map((saved) => saved[0]!.mes)).toEqual(['Another window\'s note', 'Another window\'s note']);
  });

  it('takes over another window\'s save again before the save that follows a tool call', async () => {
    const tavern = installTavern();
    tavern.responses.push(stream(toolCall('roll_dice', { sides: 20 })), stream([text(STORY)]));
    let note = 'none';
    tavern.events.on('chat_completion_settings_ready', () => { note = `note in pass ${tavern.requests.length}`; });

    await startReply({ beforeSave: async () => { tavern.context.chat[0]!.mes = note; } }).reply;

    const notes = tavern.saves.map((saved) => [saved.at(-1)!.mes, saved[0]!.mes]);
    expect(notes).toContainEqual(['Tool calls', 'note in pass 1']);
    expect(notes.at(-1)).toEqual([STORY, 'note in pass 2']);
  });

  it('marks a final reply before any save when a request without streaming only offered tools', async () => {
    const tavern = installTavern({ streaming: false, tools: [{ type: 'function' }] });
    tavern.responses.push(() => Response.json({ message: STORY }));
    tavern.events.on('message_received', () => tavern.context.saveChat());

    await startReply().reply;

    expect(tavern.saves.map((saved) => saved[1]!.extra)).toEqual([expect.objectContaining(RECEIPT), expect.objectContaining(RECEIPT)]);
  });

  it('neither keeps nor saves a reply when the saved chat refuses it', async () => {
    const tavern = installTavern();
    tavern.responses.push(stream([text(STORY)]));
    const conflict = new Error('Changed');
    vi.spyOn(tavern.context, 'saveChat').mockResolvedValue();

    await expect(startReply({ beforeSave: () => Promise.reject(conflict) }).reply).rejects.toBe(conflict);

    expect(tavern.context.chat).toHaveLength(1);
    // Tavern's own save is the caller's to refuse; the turn adds none.
    expect(tavern.context.saveChat).toHaveBeenCalledOnce();
  });

  it.each([true, false])('gives a registered tool its turn and marks only the reply that follows with streaming=%s', async (streaming) => {
    const tavern = installTavern({ streaming, tools: [{ type: 'function' }] });
    tavern.responses.push(...streaming
      ? [stream([text('先掷骰。'), ...toolCall('roll_dice', { sides: 20 })]), stream([text(STORY)])]
      : [() => Response.json({ message: '先掷骰。', toolCalls: [{ name: 'roll_dice', arguments: '{}' }] }), () => Response.json({ message: STORY })]);

    // MVU, for one, saves while it processes the text that precedes the tool call.
    tavern.events.on('message_received', () => tavern.context.saveChat());

    await startReply().reply;

    expect(tavern.saves.filter((saved) => saved[1] && 'receipt' in saved[1].extra)).toEqual([]);
    expect(tavern.requests[1]).toEqual(expect.arrayContaining([SETUP, 'Write the opening.']));
    expect(texts(tavern.saved())!.slice(1)).toEqual(['先掷骰。', 'Tool calls', STORY]);
    expect(tavern.saved()!.map((message) => 'receipt' in message.extra)).toEqual([false, false, false, true]);
  });

  it('keeps and saves a reply that an extension completes only when it is rendered', async () => {
    const tavern = installTavern();
    tavern.responses.push(stream([text(' ')]));
    tavern.events.on('character_message_rendered', () => { tavern.context.chat[1]!.mes = STORY; });

    await startReply().reply;

    expect(tavern.saved()![1]).toMatchObject({ mes: STORY, extra: RECEIPT });
  });

  it('waits for a turn already running in the chat', async () => {
    const tavern = installTavern();
    const timers = createObservedTimers();
    document.body.dataset.generating = 'true';
    tavern.responses.push(stream([text(STORY)]));
    const { reply } = startReply({}, createHostOperationScope({ operation: 'opening start', timers: timers.port }));
    await timers.armed(100);
    expect(tavern.requests).toEqual([]);

    delete document.body.dataset.generating;
    timers.advance(100);
    await reply;

    expect(tavern.requests).toHaveLength(1);
  });

  it.each([
    ['an error frame', () => stream([text('晨光'), { error: { message: 'private quota detail' } }])],
    ['a message frame', () => stream([text('晨光'), { message: 'private quota detail' }], 'hold')],
    ['a broken connection', () => stream([text('晨光')], 'cut')],
  ])('removes the partial reply of a stream ended by %s', async (_label, respond) => {
    const tavern = installTavern();
    tavern.responses.push(respond());

    const error = await startReply().reply.catch((failure: unknown) => failure);

    expect(error).toMatchObject({ hostOperation: 'generate' });
    expect(String(error)).not.toContain('private');
    expect(tavern.context.chat).toHaveLength(1); expect(tavern.saved()).toHaveLength(1);
  });

  it('removes a reply its caller refuses', async () => {
    const tavern = installTavern();
    tavern.responses.push(stream([text(STORY)]));
    const refusal = new Error('Refused');

    await expect(startReply({ validate: () => { throw refusal; } }).reply).rejects.toBe(refusal);

    expect(tavern.saved()).toHaveLength(1);
  });

  it('leaves the chat alone after a failed request and keeps a provider error it cannot annotate as the cause', async () => {
    const tavern = installTavern({ streaming: false });
    const providerError = Object.freeze({ message: 'private quota detail' });
    tavern.events.on('chat_completion_settings_ready', () => { throw providerError; });

    await expect(startReply().reply).rejects.toMatchObject({ hostOperation: 'generate', cause: providerError });

    expect(tavern.context.chat).toHaveLength(1); expect(tavern.saves).toEqual([]);
  });

  it.each(['its operation', 'the player'])('removes the partial reply before it settles when %s stops the turn', async (source) => {
    const tavern = installTavern();
    tavern.responses.push(stream([text('晨光')], 'hold'));
    const { reply, scope } = startReply();
    await partial(tavern);

    if (source === 'the player') tavern.context.stopGeneration();
    else scope.end('cancelled');

    await expect(reply).rejects.toMatchObject({ ending: 'cancelled' });
    expect(tavern.context.chat).toHaveLength(1); expect(tavern.saved()).toHaveLength(1);
    expect(tavern.context.extensionPrompts).toEqual({});
  });

  it.each([
    { event: 'generation_started', streaming: true }, { event: 'generate_after_data', streaming: true },
    { event: 'chat_completion_settings_ready', streaming: true }, { event: 'generate_after_data', streaming: false },
  ])('sends no model request after a stop at $event with streaming=$streaming', async ({ event, streaming }) => {
    const tavern = installTavern({ streaming });
    const { reply, scope } = startReply();
    tavern.events.on(event, () => { scope.end('cancelled'); });

    await expect(reply).rejects.toMatchObject({ ending: 'cancelled' });

    expect(tavern.sent).toEqual([]);
    expect(tavern.context.chat).toHaveLength(1);
  });

  it('ignores the stop of another extension\'s own generation', async () => {
    const tavern = installTavern();
    tavern.responses.push(stream([text(STORY)]));
    tavern.events.on('generate_after_data', () => tavern.events.emit('generation_stopped', 'other-generation'));

    await startReply().reply;

    expect(tavern.saved()![1]!.extra).toMatchObject(RECEIPT);
  });

  it('keeps a finished reply when its operation ends while extensions process it', async () => {
    const tavern = installTavern();
    tavern.responses.push(stream([text(STORY)]));
    const { reply, scope } = startReply();
    tavern.events.on('message_received', () => { scope.end('disposed'); });

    await expect(reply).rejects.toMatchObject({ ending: 'disposed' });

    await vi.waitFor(() => expect(tavern.saved()?.[1]).toMatchObject({ mes: STORY, extra: RECEIPT }), { interval: 1 });
  });

  it('does not write to a chat opened during the turn', async () => {
    const tavern = installTavern();
    tavern.responses.push(stream([text('晨光')], 'hold'));
    const { reply, scope } = startReply();
    await partial(tavern);
    const other = [tavern.context.chat[0]!, { ...tavern.context.chat[0]!, mes: 'Another story' }];
    Object.assign(tavern.context, { chat: other, chatId: 'chat-two' });

    scope.end('session-invalid');

    await expect(reply).rejects.toMatchObject({ ending: 'session-invalid' });
    expect(texts(tavern.context.chat)).toEqual([other[0]!.mes, 'Another story']);
    expect(JSON.stringify(tavern.context.chat)).not.toContain(RECEIPT.receipt);
  });

  it('generates when the page fetch cannot be replaced', async () => {
    const tavern = installTavern();
    Object.defineProperty(window, 'fetch', { value: tavern.fetch, writable: false, configurable: true });
    tavern.responses.push(stream([text(STORY)]));

    await startReply().reply;

    expect(tavern.saved()![1]!.extra).toMatchObject(RECEIPT);
  });
});
