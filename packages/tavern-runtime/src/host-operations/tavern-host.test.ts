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
    generate: vi.fn(async (): Promise<unknown> => 'first turn'),
    stopGenerationById: vi.fn(),
  };
  const eventEmit = vi.fn(async () => undefined);
  const fetch = vi.fn((_path: string, _init: RequestInit): Promise<Response> => new Promise(() => undefined));
  Object.assign(page, { SillyTavern: { getContext: () => context }, TavernHelper: helper, eventEmit, fetch });
  return { context, helper, eventEmit, fetch, events };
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

  it('honors a failed target check even on the poll that first finds MVU ready', async () => {
    vi.useFakeTimers();
    installTavern();
    const host = connectTavernHost(window);
    const lost = new Error('Target changed');
    let active = true;
    const ready = expect(host.waitForMvu(createHostOperationScope({ operation: 'opening start' }), {
      assertTarget: () => { if (!active) throw lost; },
    })).rejects.toBe(lost);
    active = false;
    Object.assign(window, { Mvu: {} });
    await vi.advanceTimersByTimeAsync(100);
    await ready;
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
