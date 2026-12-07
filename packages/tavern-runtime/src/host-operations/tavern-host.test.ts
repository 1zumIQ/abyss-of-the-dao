import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { createSillyTavernEmitter } from './__fixtures__/silly-tavern-emitter';
import { waitForHostState } from './deadline';
import { createHostOperationScope } from './scope';
import { connectTavernHost } from './tavern-host';

const installedKeys = ['SillyTavern', 'TavernHelper', 'eventEmit', 'fetch', 'toastr', 'Mvu'] as const;

afterEach(() => {
  vi.useRealTimers();
  for (const key of installedKeys) { Reflect.deleteProperty(window, key); Reflect.deleteProperty(window.parent, key); }
  document.body.replaceChildren();
});

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

function installTavern(page: Window = window) {
  const events = createSillyTavernEmitter();
  const context = {
    chat: [] as unknown[],
    chatMetadata: {} as Record<string, unknown>,
    chatCompletionSettings: { stream_openai: false },
    getCurrentChatId: () => 'chat-one',
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    eventSource: events,
    saveChat: vi.fn(async (): Promise<void> => undefined),
  };
  const helper = {
    generate: vi.fn(async (_request: { generation_id: string; should_stream: boolean }): Promise<unknown> => 'first turn'),
    stopGenerationById: vi.fn(),
  };
  const eventEmit = vi.fn(async () => undefined);
  const fetch = vi.fn((_path: string, _init: RequestInit): Promise<Response> => new Promise(() => undefined));
  Object.assign(page, { SillyTavern: { getContext: () => context }, TavernHelper: helper, eventEmit, fetch });
  return { context, helper, eventEmit, fetch, events };
}

const modelEndpoint = '/api/backends/chat-completions/generate';
const providerSecret = 'private-provider-901-sentinel';
const delta = (text: string) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\r\n\r\n';

function streamResponse(parts: (Uint8Array | string)[], keepOpen = false, contentType: string | null = 'Text/Event-Stream; charset=utf-8') {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(typeof part === 'string' ? encoder.encode(part) : part);
      if (!keepOpen) controller.close();
    },
  }), { headers: contentType === null ? {} : { 'Content-Type': contentType } });
}

type Block = { type: string; text?: string };
type Settings = { messages: { role: string; content: string | Block[] }[]; stream: boolean };

// Helper 4.12.2 awaits both data events, emits started without awaiting, and
// posts a fresh settings object and its own signal. No event supplies both IDs.
function installStreamingHelper(
  tavern: ReturnType<typeof installTavern>, consume: (response: Response) => Promise<string>,
  options: { deepSeek?: boolean; beforePost?: (settings: Settings) => Promise<void> } = {},
) {
  const signals = new Map<string, AbortSignal>();
  const headers = tavern.context.getRequestHeaders();
  tavern.context.chatCompletionSettings.stream_openai = true;
  tavern.helper.generate.mockImplementation(async request => {
    const id = request.generation_id;
    await tavern.events.emit('js_generation_requested', id, 'generate', request);
    const { signal } = new AbortController();
    signals.set(id, signal);
    const data: { prompt: Settings['messages'] } = { prompt: options.deepSeek ? [
      { role: 'system', content: [{ type: 'image_url' }, { type: 'text', text: 'Same prompt' }] },
      { role: 'assistant', content: [{ type: 'image_url' }] },
    ] : [{ role: 'user', content: 'Same prompt' }] };
    await tavern.events.emit('generate_after_data', data, false);
    void tavern.events.emit('js_generation_started', id);
    let messages = data.prompt.filter(Boolean);
    if (options.deepSeek) {
      // Native DeepSeek normalization copies the text-bearing message and drops the image-only one.
      messages = messages.flatMap(message => {
        if (!Array.isArray(message.content)) return [message];
        const content = message.content.filter(block => block.type !== 'image_url');
        return content.length ? [{ ...message, content }] : [];
      });
    }
    const settings = { messages, stream: request.should_stream };
    await tavern.events.emit('chat_completion_settings_ready', settings);
    await options.beforePost?.(settings);
    return consume(await window.fetch(modelEndpoint, { method: 'POST', headers, body: JSON.stringify(settings), signal }));
  });
  return { headers, signals };
}

describe('Tavern host connection', () => {
  it('connects a nested script frame to the outermost Tavern window', () => {
    installTavern();
    const element = document.createElement('iframe');
    document.body.append(element);
    const frame = element.contentWindow!;
    // Tavern Helper projects SillyTavern into each message iframe.
    Object.assign(frame, { SillyTavern: Reflect.get(window, 'SillyTavern') });
    // Vitest's global differs from the jsdom window a frame reaches as its parent.
    const parent = frame.parent;
    Object.assign(parent, { SillyTavern: Reflect.get(window, 'SillyTavern') });
    onTestFinished(() => { Reflect.deleteProperty(parent, 'SillyTavern'); });

    // The owner is the page's own view; jsdom names it differently from `frame.parent`, a browser does not.
    expect(connectTavernHost(frame).window === frame.parent.document.defaultView).toBe(true);
    expect(frame.parent.document.defaultView === frame.document.defaultView).toBe(false);
  });

  /**
   * Tavern Helper's cleanup protector: the frame's `parent` is a Proxy of the
   * page that records writes, and `unload` undoes them as the frame's pagehide does.
   */
  function protectedFrame(page: Window) {
    const written = new Set<PropertyKey>();
    const proxy: Window = new Proxy(page, {
      get: (target, key) => {
        if (key === 'parent') return proxy;
        const value: unknown = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) as unknown : value;
      },
      set: (target, key, value) => { written.add(key); return Reflect.set(target, key, value); },
    });
    const frame = { SillyTavern: Reflect.get(page, 'SillyTavern'), parent: proxy } as unknown as Window;
    return { frame, unload: () => { for (const key of written) Reflect.deleteProperty(page, key); } };
  }

  it('connects a frame behind a proxied parent to the page itself', () => {
    installTavern();

    expect(connectTavernHost(protectedFrame(window).frame).window === window).toBe(true);
  });

  it('keeps an exclusive operation across the unload of the frame that started it', async () => {
    installTavern();
    const starter = protectedFrame(window);
    const running = deferred();
    const first = connectTavernHost(starter.frame)
      .exclusive(createHostOperationScope({ operation: 'opening start' }), 'chat-one', () => running.promise);

    starter.unload();
    const joiner = createHostOperationScope({ operation: 'opening resume' });
    const overlapping = vi.fn(async () => undefined);
    expect(connectTavernHost(protectedFrame(window).frame).exclusive(joiner, 'chat-one', overlapping)).toBe(first);
    running.resolve();
    await first;

    expect(overlapping).not.toHaveBeenCalled();
    expect(joiner.ended).toBe(true);
  });

  it('reports a window without Tavern as an unavailable host capability', () => {
    expect(() => connectTavernHost(window)).toThrow(expect.objectContaining({ reason: 'host-capability-unavailable' }));
  });

  it('replaces the contents of a mounted Tavern page message without changing its identity', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const page = frame.contentDocument!.defaultView!;
    const { context } = installTavern(page);
    const mounted = page.Object.fromEntries([['mes', 'creator'], ['swipes', ['old']]] as const);
    context.chat.push(mounted);

    connectTavernHost(page).replaceChatMessage(0, { mes: 'narrator', is_system: true });

    expect(context.chat[0]).toBe(mounted);
    expect(mounted).toEqual({ mes: 'narrator', is_system: true });
  });

  it.each([
    ['non-extensible', Object.preventExtensions({ swipes: ['old'], mes: 'creator' })],
    ['non-configurable', Object.defineProperty({ swipes: ['old'] }, 'mes', { value: 'creator', enumerable: true })],
  ])('replaces a %s message without modifying the original', (_kind, original) => {
    const { context } = installTavern();
    context.chat.push(original);
    const replacement = { mes: 'narrator' };
    connectTavernHost(window).replaceChatMessage(0, replacement);
    expect(context.chat[0]).toBe(replacement);
    expect(original).toEqual({ swipes: ['old'], mes: 'creator' });
  });

  it('fills an empty chat slot with the supplied message', () => {
    const { context } = installTavern();
    const message = { mes: 'narrator' };
    connectTavernHost(window).replaceChatMessage(0, message);
    expect(context.chat[0]).toBe(message);
  });

  it('names each read in its timeout and cancels the request', async () => {
    vi.useFakeTimers();
    const tavern = installTavern();
    const host = connectTavernHost(window, { readTimeoutMs: 50 });
    const scope = createHostOperationScope({ operation: 'opening start' });
    const read = expect(host.readChatFile(scope, { characterName: 'card', chatId: 'chat-one', avatar: 'card.png' }))
      .rejects.toMatchObject({ reason: 'host-operation-timeout', hostOperation: 'readChatFile', timeoutMs: 50 });
    await vi.advanceTimersByTimeAsync(50);
    await read;
    expect(tavern.fetch.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    expect(scope.ended).toBe(false);
  });

  it('stops an unfinished generation when its operation ends, but not a finished one', async () => {
    const tavern = installTavern();
    const host = connectTavernHost(window);
    const finished = createHostOperationScope({ operation: 'opening start' });
    await expect(host.generate(finished, 'attempt-1', { user_input: 'begin' })).resolves.toBe('first turn');
    expect(tavern.helper.generate).toHaveBeenCalledWith({ user_input: 'begin', generation_id: 'attempt-1', should_stream: false });
    expect(tavern.helper.stopGenerationById).not.toHaveBeenCalled();

    tavern.helper.generate.mockReturnValueOnce(new Promise(() => undefined));
    const ended = createHostOperationScope({ operation: 'opening start' });
    const generation = host.generate(ended, 'attempt-2', {});
    ended.end('session-invalid');
    await expect(generation).rejects.toMatchObject({ ending: 'session-invalid' });
    expect(tavern.helper.stopGenerationById).toHaveBeenCalledWith('attempt-2');
  });

  it('lets a slow generation finish with the active streaming preference', async () => {
    vi.useFakeTimers();
    const tavern = installTavern();
    tavern.context.chatCompletionSettings.stream_openai = true;
    const reply = deferred<string>();
    tavern.helper.generate.mockReturnValueOnce(reply.promise);
    const generation = connectTavernHost(window, { readTimeoutMs: 50 })
      .generate(createHostOperationScope({ operation: 'opening start' }), 'slow', {});

    await vi.advanceTimersByTimeAsync(240_000);
    reply.resolve('complete story');
    await expect(generation).resolves.toBe('complete story');
    expect(tavern.helper.generate).toHaveBeenCalledWith({ generation_id: 'slow', should_stream: true });
    expect(tavern.helper.stopGenerationById).not.toHaveBeenCalled();
  });

  it.each(['GENERATION_AFTER_COMMANDS', 'generate_after_data', 'chat_completion_settings_ready'])(
    'stops a cancelled generation when %s fires after controller registration', async (event) => {
      const tavern = installTavern();
      const reply = deferred<string>();
      const controllers = new Map<string, AbortController>();
      tavern.helper.generate.mockReturnValueOnce(reply.promise);
      tavern.helper.stopGenerationById.mockImplementation((id: string) => {
        const controller = controllers.get(id);
        if (!controller) return false;
        controller.abort();
        return true;
      });
      const scope = createHostOperationScope({ operation: 'opening start' });
      const generation = connectTavernHost(window).generate(scope, 'mine', {});
      scope.end('disposed');
      await expect(generation).rejects.toMatchObject({ ending: 'disposed' });

      const controller = new AbortController();
      controllers.set('mine', controller);
      await tavern.events.emit(event);
      expect(controller.signal.aborted).toBe(true);
      expect(tavern.events.subscribed()).toEqual([]);
      reply.resolve('');
    },
  );

  it.each(['removed', 'replaced', 'missing its stop method', 'throwing on stop'])(
    'releases pending stop listeners when the originating Helper is %s', async (state) => {
      const tavern = installTavern();
      const reply = deferred<string>();
      tavern.helper.generate.mockReturnValueOnce(reply.promise);
      tavern.helper.stopGenerationById.mockReturnValue(false);
      const scope = createHostOperationScope({ operation: 'opening start' });
      const generation = connectTavernHost(window).generate(scope, 'mine', {});
      scope.end('disposed');
      await expect(generation).rejects.toMatchObject({ ending: 'disposed' });

      const replacementStop = vi.fn();
      if (state === 'removed') Reflect.deleteProperty(window, 'TavernHelper');
      if (state === 'replaced') Object.assign(window, { TavernHelper: { stopGenerationById: replacementStop } });
      if (state === 'missing its stop method') Reflect.deleteProperty(tavern.helper, 'stopGenerationById');
      if (state === 'throwing on stop') tavern.helper.stopGenerationById.mockImplementation(() => { throw new Error(); });
      await tavern.events.emit('generate_after_data');

      expect(tavern.events.subscribed()).toEqual([]);
      expect(replacementStop).not.toHaveBeenCalled();
      reply.resolve('');
    },
  );

  it('releases pending stop listeners if Helper rejects before registering a controller', async () => {
    const tavern = installTavern();
    const registration = deferred();
    const error = new Error('registration failed');
    const reply = registration.promise.then(() => { throw error; });
    tavern.helper.generate.mockReturnValueOnce(reply);
    tavern.helper.stopGenerationById.mockReturnValue(false);
    const scope = createHostOperationScope({ operation: 'opening start' });
    const generation = connectTavernHost(window).generate(scope, 'mine', {});
    scope.end('disposed');
    await expect(generation).rejects.toMatchObject({ ending: 'disposed' });

    registration.resolve();
    await expect(reply).rejects.toBe(error);
    expect(tavern.events.subscribed()).toEqual([]);
  });

  it.each([
    ['openai', { openai_model: 'o1' }, false],
    ['azure_openai', { azure_openai_model: 'o1-2024-12-17' }, false],
    ['openrouter', { openrouter_model: 'o1', openai_model: 'gpt-4o' }, false],
    ['openrouter', { openrouter_model: 'gpt-4o', openai_model: 'o1' }, true],
    ['custom', { custom_model: 'o1' }, true],
  ] as const)('uses the active %s model to choose the initial response format', async (source, models, stream) => {
    const tavern = installTavern();
    Object.assign(tavern.context.chatCompletionSettings, { chat_completion_source: source, stream_openai: true }, models);
    await connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening start' }), 'mine', {});
    expect(tavern.helper.generate).toHaveBeenCalledWith(expect.objectContaining({ generation_id: 'mine', should_stream: stream }));
  });

  it('honors an explicit streaming flag even when page settings select o1', async () => {
    const tavern = installTavern();
    Object.assign(tavern.context.chatCompletionSettings, { chat_completion_source: 'openai', openai_model: 'o1', stream_openai: true });
    await connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening start' }), 'mine', { should_stream: true });
    expect(tavern.helper.generate).toHaveBeenCalledWith(expect.objectContaining({ generation_id: 'mine', should_stream: true }));
  });

  it('returns an empty response once even if another request disables streaming', async () => {
    const tavern = installTavern();
    tavern.context.chatCompletionSettings.stream_openai = true;
    const reply = deferred<string>();
    tavern.helper.generate.mockReturnValueOnce(reply.promise);
    const generation = connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening start' }), 'mine', {});
    await tavern.events.emit('chat_completion_settings_ready', { stream: false });
    reply.resolve('');

    await expect(generation).resolves.toBe('');
    expect(tavern.helper.generate).toHaveBeenCalledOnce();
  });

  it.each([
    ['quota error', 'data: {"quota_error":true}\n\n'],
    ['multiline detail', 'data: {"detail":\r\ndata: "unavailable"}\r\n\r\n'],
    ['typed error before DONE', 'data: {"type":"error"}\n\ndata: [DONE]\n\n'],
  ])('rejects a declared %s with generation evidence', async (_label, frame) => {
    const tavern = installTavern();
    installStreamingHelper(tavern, response => response.text());
    const split = Math.ceil(frame.length / 2);
    tavern.fetch.mockResolvedValue(streamResponse([frame.slice(0, split), frame.slice(split)]));
    await expect(connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening' }), 'owned', {}))
      .rejects.toMatchObject({ hostOperation: 'generate', hostPhase: 'settled-with-error' });
  });

  it('rejects at the bare-CR separator on an open socket and suppresses Helper error details', async () => {
    const tavern = installTavern();
    installStreamingHelper(tavern, async response => { await response.text(); throw new Error(providerSecret); });
    tavern.fetch.mockResolvedValue(streamResponse(['event: error\rdata: ', providerSecret, '\r', '\r'], true));
    const error = await connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening' }), 'owned', {})
      .catch((failure: Error) => failure) as Error;
    expect(error).toMatchObject({ hostOperation: 'generate', hostPhase: 'settled-with-error', elapsedMs: expect.any(Number) });
    expect(error.cause).toBeUndefined();
    expect(error.message).not.toContain(providerSecret);
  });

  it.each([true, false])('returns the complete Helper result with a DONE marker=%s', async done => {
    const tavern = installTavern();
    const text = '  晨光映入山门。\n';
    const content = new TextEncoder().encode(delta(text));
    const split = content.findIndex(byte => byte > 127) + 1;
    const frames = ': heartbeat\r\n\r\nevent: message_start\ndata: {"type":"message_start","message":{"content":[]}}\n\n'
      + 'data: {"choices":[{"delta":{"role":"assistant"}}],"usage":{},"error":null}\n\n';
    const suffix = done ? 'data: [DONE]\n\ndata: {"error":true}\n\n' : 'event: error\ndata: incomplete';
    tavern.fetch.mockResolvedValue(streamResponse([frames, content.slice(0, split), content.slice(split, -1), content.slice(-1), suffix], done));
    installStreamingHelper(tavern, async response => {
      const body = await response.text();
      const line = body.split(/[\r\n]+/u).find(value => value.startsWith('data: {"choices":[{"delta":{"content"'));
      return JSON.parse(line!.slice('data: '.length)).choices[0].delta.content as string;
    });
    await expect(connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening' }), 'owned', {})).resolves.toBe(text);
  });

  it.each([
    [201, 'text/event-stream', 'data: {"error":true}\n\n', true],
    [200, 'application/json', '{"error":true}', true],
    [200, 'text/event-stream', null, true],
    [200, 'text/event-stream', 'data: {"error":true}\n\n', false],
  ] as const)('delegates an owned %i %s response intact (body %s, final stream %s)', async (status, type, body, stream) => {
    const tavern = installTavern();
    const original = new Response(body, { status, headers: { 'Content-Type': type } });
    tavern.fetch.mockResolvedValue(original);
    installStreamingHelper(tavern, response => { expect(response).toBe(original); return response.text(); });
    tavern.events.on('chat_completion_settings_ready', settings => { (settings as Settings).stream = stream; });
    await expect(connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening' }), 'owned', {})).resolves.toBe(body ?? '');
  });

  it.each(['left', 'right'])('keeps concurrent DeepSeek responses with their Helper signal when %s fails', async failedId => {
    const tavern = installTavern();
    const { signals, headers } = installStreamingHelper(tavern, response => response.text(), { deepSeek: true });
    const arrived = [deferred(), deferred()];
    const allow = [deferred(), deferred()];
    let entries = 0;
    tavern.events.on('chat_completion_settings_ready', async settings => {
      const index = entries++;
      expect((settings as Settings).messages).toEqual([{ role: 'system', content: [{ type: 'text', text: 'Same prompt' }] }]);
      arrived[index]!.resolve();
      await allow[index]!.promise;
      Object.assign(settings as object, { extension: 'final settings', messages: [{ role: 'user', content: 'Final prompt' }] });
    });
    const response = (id: string) => streamResponse([id === failedId ? 'data: {"error":true}\n\n' : delta(id)]);
    const unrelated = streamResponse(['event: error\ndata: unrelated\n\n']);
    const bytes = new Response(Uint8Array.of(0, 255, 10));
    const pending = new Map([['left', deferred<Response>()], ['right', deferred<Response>()]]);
    tavern.fetch.mockImplementation(function (this: Window, path, init) {
      expect(this).toBe(window);
      if (path !== modelEndpoint) return Promise.resolve(bytes);
      const id = [...signals].find(([, signal]) => signal === init.signal)?.[0];
      if (!id) return Promise.resolve(unrelated);
      expect(init.headers).toBe(headers);
      expect(init.body).toBe(JSON.stringify({ messages: [{ role: 'user', content: 'Final prompt' }], stream: true, extension: 'final settings' }));
      return pending.get(id)!.promise;
    });
    const start = (id: string) => connectTavernHost(protectedFrame(window).frame)
      .generate(createHostOperationScope({ operation: 'opening' }), id, {});
    const left = start('left');
    await arrived[0]!.promise;
    const right = start('right');
    await arrived[1]!.promise;
    expect(await window.fetch(modelEndpoint, { method: 'POST', body: '{}' })).toBe(unrelated);
    expect(await (await window.fetch('/unrelated', { method: 'POST' })).bytes()).toEqual(Uint8Array.of(0, 255, 10));
    allow[1]!.resolve();
    await vi.waitFor(() => expect(tavern.fetch).toHaveBeenCalledTimes(3));
    allow[0]!.resolve();
    await vi.waitFor(() => expect(tavern.fetch).toHaveBeenCalledTimes(4));
    const failed = failedId === 'left' ? left : right;
    const other = failedId === 'left' ? 'right' : 'left';
    pending.get(failedId)!.resolve(response(failedId));
    await expect(failed).rejects.toMatchObject({ hostOperation: 'generate' });
    expect(window.fetch).not.toBe(tavern.fetch);
    pending.get(other)!.resolve(response(other));
    await expect(other === 'left' ? left : right).resolves.toBe(delta(other));
    expect(window.fetch).toBe(tavern.fetch);
  });

  it.each(['outer', 'nested'])('attributes only the outer settings when a reentrant %s request fails', async failing => {
    const tavern = installTavern();
    const nestedSignal = new AbortController().signal;
    const error = 'data: {"error":true}\n\n';
    const success = delta('Complete story');
    tavern.fetch.mockImplementation(async (_url, init) =>
      streamResponse([(init.signal === nestedSignal ? 'nested' : 'outer') === failing ? error : success]));
    installStreamingHelper(tavern, response => response.text());
    let nested: Settings | undefined;
    let nestedBytes: string | undefined;
    tavern.events.on('chat_completion_settings_ready', async data => {
      if (data === nested) return;
      nested = { ...(data as Settings) }; // The extension sends the same normalized messages.
      await tavern.events.emit('chat_completion_settings_ready', nested);
      nestedBytes = await (await window.fetch(modelEndpoint, {
        method: 'POST', body: JSON.stringify(nested), signal: nestedSignal,
      })).text();
    });
    const result = connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening' }), 'outer', {});
    if (failing === 'outer') await expect(result).rejects.toMatchObject({ hostOperation: 'generate' });
    else await expect(result).resolves.toBe(success);
    expect(nestedBytes).toBe(failing === 'nested' ? error : success);
  });

  it('observes a headerless model response when a Helper hook enables streaming', async () => {
    const tavern = installTavern();
    installStreamingHelper(tavern, response => response.text());
    tavern.context.chatCompletionSettings.stream_openai = false;
    let initial: unknown;
    tavern.events.on('js_generation_requested', (_id, _method, input) => {
      const request = input as { should_stream: boolean };
      initial = request.should_stream;
      request.should_stream = true;
    });
    tavern.fetch.mockResolvedValue(streamResponse(['data: {"error":true}\n\n'], false, null));
    await expect(connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening' }), 'owned', {}))
      .rejects.toMatchObject({ hostOperation: 'generate', hostPhase: 'settled-with-error' });
    expect(initial).toBe(false);
    expect(JSON.parse(String(tavern.fetch.mock.calls[0]![1].body))).toMatchObject({ stream: true });
  });

  it.each(['during settings', 'before fetch'])('reserves only the model POST through a forwarding wrapper installed %s', async phase => {
    const tavern = installTavern();
    const expected = JSON.stringify({ messages: [{ role: 'user', content: 'Same prompt' }], stream: true });
    const headers = { 'Content-Type': 'application/json' };
    const error = 'data: {"error":true}\n\n';
    const forwarded: { receiver: Window; body: RequestInit['body'] }[] = [];
    const unrelated: string[] = [];
    tavern.fetch.mockImplementation(async () => streamResponse([error]));
    let replacement!: typeof fetch;
    const installReplacement = () => {
      const previous = window.fetch;
      replacement = function (this: Window, input, init) {
        forwarded.push({ receiver: this, body: init?.body });
        return previous.call(this, input, init);
      };
      window.fetch = replacement;
    };
    if (phase === 'during settings') tavern.events.on('chat_completion_settings_ready', installReplacement);
    installStreamingHelper(tavern, response => response.text(), { async beforePost(settings) {
      if (phase === 'before fetch') installReplacement();
      const body = JSON.stringify(settings);
      for (const [url, method] of [['/unrelated', 'POST'], ['https://elsewhere.invalid' + modelEndpoint, 'POST'], [modelEndpoint, 'PUT']] as const) {
        const response = await window.fetch(url, { method, headers, body });
        unrelated.push(await response.text());
      }
    } });
    await expect(connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening' }), 'owned', {}))
      .rejects.toMatchObject({ hostOperation: 'generate' });
    expect(unrelated).toEqual([error, error, error]);
    expect(forwarded.map(call => call.body)).toEqual([expected, expected, expected, expected]);
    expect(forwarded.every(call => call.receiver === window)).toBe(true);
    expect(tavern.fetch.mock.calls.map(([, init]) => init.body)).toEqual(forwarded.map(call => call.body));
    expect(window.fetch).toBe(replacement);
  });

  it.each(['during settings', 'before serialization', 'after fetch replacement'])('releases a stalled streaming Helper %s', async phase => {
    const tavern = installTavern();
    const entered = deferred(), resume = deferred();
    const body = JSON.stringify({ messages: [{ role: 'user', content: 'Same prompt' }], stream: true });
    const hold = () => { entered.resolve(); return resume.promise; };
    if (phase === 'during settings') tavern.events.on('chat_completion_settings_ready', hold);
    installStreamingHelper(tavern, response => response.text(), { beforePost: phase === 'during settings' ? undefined : hold });
    const scope = createHostOperationScope({ operation: 'opening' });
    const generation = connectTavernHost(window).generate(scope, 'stalled', {});
    await entered.promise;
    const replacement = vi.fn(tavern.fetch);
    const replace = phase === 'after fetch replacement';
    if (replace) Object.assign(window, { fetch: replacement });
    scope.end('disposed');
    await expect(generation).rejects.toMatchObject({ ending: 'disposed' });
    expect(window.fetch).toBe(replace ? replacement : tavern.fetch);
    tavern.fetch.mockResolvedValue(new Response('late'));
    resume.resolve();
    await vi.waitFor(() => expect(tavern.fetch).toHaveBeenCalledWith(modelEndpoint, expect.objectContaining({ body })));
  });

  it('discards a late partial reply after the user stops its generation', async () => {
    const tavern = installTavern();
    const extension = deferred();
    tavern.context.eventSource.on('generation_stopped', () => extension.promise);
    const reply = deferred<string>();
    tavern.helper.generate.mockReturnValueOnce(reply.promise);
    const generation = connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening start' }), 'mine', {});
    const stopped = tavern.events.emit('generation_stopped', 'mine');
    reply.resolve('partial story');
    await expect(generation).rejects.toMatchObject({ ending: 'cancelled' });
    expect(tavern.helper.stopGenerationById).not.toHaveBeenCalled();
    extension.resolve();
    await stopped;
  });

  it('retains a frozen provider error with the failed generation and its timing', async () => {
    const tavern = installTavern();
    const cause = Object.freeze(new Error('provider failed'));
    tavern.helper.generate.mockRejectedValueOnce(cause);
    await expect(connectTavernHost(window).generate(createHostOperationScope({ operation: 'opening start' }), 'failed', {}))
      .rejects.toMatchObject({ cause, hostOperation: 'generate', hostPhase: 'settled-with-error', elapsedMs: expect.any(Number) });
  });

  it('stops a generation that outlives its deadline', async () => {
    vi.useFakeTimers();
    const tavern = installTavern();
    tavern.helper.generate.mockReturnValueOnce(new Promise(() => undefined));
    const scope = createHostOperationScope({ operation: 'opening start' });
    const generation = expect(connectTavernHost(window).generate(scope, 'attempt-3', {}, { timeoutMs: 100 }))
      .rejects.toMatchObject({ reason: 'host-operation-timeout', hostOperation: 'generate' });
    await vi.advanceTimersByTimeAsync(100);
    await generation;
    expect(tavern.helper.stopGenerationById).toHaveBeenCalledWith('attempt-3');
    expect(scope.ended).toBe(false);
  });

  it('waits for MVU to initialize before a reply it must process, within its deadline', async () => {
    vi.useFakeTimers();
    installTavern();
    const host = connectTavernHost(window, { readTimeoutMs: 1_000 });
    const ready = host.waitForMvu(createHostOperationScope({ operation: 'opening start' }));
    await vi.advanceTimersByTimeAsync(300);
    Object.assign(window, { Mvu: {} });
    await vi.advanceTimersByTimeAsync(100);
    await expect(ready).resolves.toBeUndefined();

    Reflect.deleteProperty(window, 'Mvu');
    const missing = expect(host.waitForMvu(createHostOperationScope({ operation: 'opening start' })))
      .rejects.toMatchObject({ reason: 'host-operation-timeout', hostOperation: 'waitForMvu' });
    await vi.advanceTimersByTimeAsync(1_000);
    await missing;
  });

  it('validates MVU commands through its own frame event', async () => {
    const tavern = installTavern();
    const host = connectTavernHost(window);
    const variables = { stat_data: {} };
    const commands = [{ type: 'set' }];
    await host.validateMvuCommands(createHostOperationScope({ operation: 'opening start' }), variables, commands);
    expect(tavern.eventEmit).toHaveBeenCalledWith('mag_command_parsed_for_zod', variables, commands);
  });

  it('observes chat changes only while its operation lasts', async () => {
    const tavern = installTavern();
    const host = connectTavernHost(window);
    const scope = createHostOperationScope({ operation: 'creator session' });
    const listener = vi.fn();
    host.onChatChanged(scope, listener);
    await tavern.events.emit('chat_id_changed');
    scope.end('disposed');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(tavern.events.count('chat_id_changed')).toBe(0);
  });
});

describe('exclusive Tavern operations', () => {
  it('shares a running operation with callers from any frame', async () => {
    installTavern();
    const running = deferred();
    const scope = createHostOperationScope({ operation: 'opening start' });
    const first = connectTavernHost(window).exclusive(scope, 'chat-one', () => running.promise);
    const joiner = createHostOperationScope({ operation: 'opening start' });
    expect(connectTavernHost(window).exclusive(joiner, 'chat-one', async () => undefined)).toBe(first);
    expect(joiner.ended).toBe(true);
    running.resolve();
    await first;
  });

  it('releases the key as its operation settles when no write is pending', async () => {
    installTavern();
    const host = connectTavernHost(window);
    await host.exclusive(createHostOperationScope({ operation: 'opening start' }), 'chat-one', async () => undefined);
    const next = vi.fn(async () => undefined);
    await host.exclusive(createHostOperationScope({ operation: 'maintenance' }), 'chat-one', next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('keeps the key across frames until a write whose wait expired settles', async () => {
    vi.useFakeTimers();
    const tavern = installTavern();
    const save = deferred();
    tavern.context.saveChat.mockReturnValueOnce(save.promise);
    const host = connectTavernHost(window, { writeTimeoutMs: 50 });
    const scope = createHostOperationScope({ operation: 'opening start' });
    const first = host.exclusive(scope, 'chat-one', () => host.saveChat(scope));
    const timedOut = expect(first).rejects.toMatchObject({ reason: 'host-operation-timeout', writeTarget: 'chat-save' });
    await vi.advanceTimersByTimeAsync(50);
    await timedOut;

    // Another script frame of the same Tavern window shares the key, and
    // learns that a write is unconfirmed instead of the finished outcome.
    const other = connectTavernHost(window);
    const joiner = createHostOperationScope({ operation: 'opening resume' });
    const blocked = vi.fn(async () => undefined);
    await expect(other.exclusive(joiner, 'chat-one', blocked)).rejects.toMatchObject({
      reason: 'host-operation-timeout', message: expect.stringContaining('still unconfirmed'),
    });
    expect(joiner.ended).toBe(true);
    expect(blocked).not.toHaveBeenCalled();

    save.resolve();
    await vi.advanceTimersByTimeAsync(0);
    const next = vi.fn(async () => undefined);
    await other.exclusive(createHostOperationScope({ operation: 'opening resume' }), 'chat-one', next);
    expect(next).toHaveBeenCalledOnce();
    expect(tavern.context.saveChat).toHaveBeenCalledOnce();
  });

  it('never aborts a submitted write when its operation ends', async () => {
    const tavern = installTavern();
    const save = deferred();
    tavern.context.saveChat.mockReturnValueOnce(save.promise);
    const host = connectTavernHost(window);
    const scope = createHostOperationScope({ operation: 'opening start' });
    const write = host.saveChat(scope);
    await Promise.resolve();
    scope.end('superseded');
    let settled = false;
    void write.then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    save.resolve();
    await write;
    await expect(host.saveChat(scope)).rejects.toMatchObject({ ending: 'superseded' });
  });
});

describe('host state waits', () => {
  it('returns the first observed state and releases its timer when its operation ends', async () => {
    vi.useFakeTimers();
    const scope = createHostOperationScope({ operation: 'opening start' });
    let polls = 0;
    const ready = waitForHostState(scope, { hostOperation: 'waitForMvuReply' }, () => (++polls === 3 ? 'parsed' : undefined));
    await vi.advanceTimersByTimeAsync(200);
    await expect(ready).resolves.toBe('parsed');

    const waiting = waitForHostState(scope, { hostOperation: 'waitForMvuReply' }, () => undefined);
    scope.end('cancelled');
    await expect(waiting).rejects.toMatchObject({ ending: 'cancelled' });
    expect(vi.getTimerCount()).toBe(0);
  });
});
