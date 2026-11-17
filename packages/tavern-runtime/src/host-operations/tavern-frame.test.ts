// @vitest-environment node

import { describe, expect, it } from 'vitest';

import type { HostEventListener } from './events';
import {
  connectTavernFrame,
  readTavernStreamingMessageId,
  readTavernVersions,
  snapshotTavernMemory,
} from './tavern-frame';

type HostRecord = Record<string, unknown>;
type HostCall = Readonly<{ name: string; receiver: unknown; args: readonly unknown[] }>;

const unavailable = (name: string) => expect.objectContaining({
  reason: 'host-capability-unavailable',
  message: `Tavern ${name} is unavailable`,
});

/**
 * The calls a frame makes into the Tavern host, in order, each with its
 * receiver: what a host function sees is the contract this adapter keeps.
 */
function hostLog() {
  const calls: HostCall[] = [];
  return {
    calls,
    /** A host function that records each call and answers with `answer`. */
    fn(name: string, answer: (...args: unknown[]) => unknown = () => undefined) {
      return function (this: unknown, ...args: unknown[]): unknown {
        calls.push({ name, receiver: this, args });
        return answer(...args);
      };
    },
    names: () => calls.map((call) => call.name),
  };
}

/** A script frame whose SillyTavern context is `context`, counting context reads. */
function tavernFrame(context: HostRecord | null = {}, globals: HostRecord = {}) {
  let contextReads = 0;
  const frame: HostRecord = {
    SillyTavern: {
      getContext: () => {
        contextReads += 1;
        return context;
      },
    },
    ...globals,
  };
  return { frame, window: frame as unknown as Window, contextReads: () => contextReads };
}

function jsonResponse(data: unknown) {
  return { ok: true, status: 200, json: async (): Promise<unknown> => data };
}

const noop = () => undefined;

describe('Tavern frame capabilities', () => {
  it('probes fetch, context members and Helper functions by kind', () => {
    const { window } = tavernFrame(
      { saveWorldInfo: noop, extensionPrompts: {}, loadWorldInfo: 'not a function' },
      { fetch: noop, eventOn: noop, getScriptTrees: {} },
    );
    const frame = connectTavernFrame(window);

    expect(frame.has('fetch')).toBe(true);
    expect(frame.has('saveWorldInfo')).toBe(true);
    expect(frame.has('extensionPrompts')).toBe(true);
    expect(frame.has('loadWorldInfo')).toBe(false);
    expect(frame.has('reloadCurrentChat')).toBe(false);
    expect(frame.has('eventOn')).toBe(true);
    expect(frame.has('getScriptTrees')).toBe(false);
    expect(frame.has('eventRemoveListener')).toBe(false);
  });

  it('treats non-record extension prompts as absent', () => {
    const frame = connectTavernFrame(tavernFrame({ extensionPrompts: [] }).window);

    expect(frame.has('extensionPrompts')).toBe(false);
  });

  it('throws for a context member without a context, but probes the frame without one', () => {
    const frame = connectTavernFrame(tavernFrame(null, { fetch: noop, eventOn: noop }).window);

    expect(() => frame.has('saveWorldInfo')).toThrow(new TypeError('SillyTavern context is unavailable'));
    expect(frame.has('fetch')).toBe(true);
    expect(frame.has('eventOn')).toBe(true);
  });

  it('reads a missing context as a refresh state and propagates a throwing getContext', () => {
    const noContext = { status: 'no-context' };
    expect(connectTavernFrame(tavernFrame(null).window).readCharacterRefresh()).toEqual(noContext);
    expect(connectTavernFrame({} as unknown as Window).readCharacterRefresh()).toEqual(noContext);
    const failure = new Error('host failure');
    const throwing = { SillyTavern: { getContext: () => { throw failure; } } } as unknown as Window;
    expect(() => connectTavernFrame(throwing).readCharacterRefresh()).toThrow(failure);
  });

  it('looks up nothing when it connects', () => {
    const { window, contextReads } = tavernFrame({}, {});
    const frame = connectTavernFrame(window);

    expect(frame.window).toBe(window);
    expect(contextReads()).toBe(0);
  });
});

describe('Tavern frame SillyTavern memory', () => {
  it('reads characters and chat from one context each', () => {
    const characters = [{ avatar: 'a.png' }];
    const chat = [{ mes: 'hello' }];
    const { window, contextReads } = tavernFrame({ characterId: 0, characters, chat, extensionSettings: { regex: [] } });
    const frame = connectTavernFrame(window);

    expect(frame.readCharacters()).toEqual({ characterId: 0, characters });
    expect(contextReads()).toBe(1);
    expect(frame.readChat()).toEqual({ characterId: 0, chat });
    expect(frame.readExtensionSettings()).toEqual({ regex: [] });
    expect(contextReads()).toBe(3);
  });

  it('reloads the Worldbook list through the context, or reports the capability as unavailable', async () => {
    const log = hostLog();
    const context: HostRecord = { updateWorldInfoList: log.fn('updateWorldInfoList', async () => undefined) };
    const frame = connectTavernFrame(tavernFrame(context).window);

    expect(frame.has('updateWorldInfoList')).toBe(true);
    await expect(frame.reloadWorldbookNames()).resolves.toBeUndefined();
    expect(log.calls).toEqual([{ name: 'updateWorldInfoList', receiver: context, args: [] }]);

    const older = connectTavernFrame(tavernFrame({}).window);
    expect(older.has('updateWorldInfoList')).toBe(false);
    await expect(older.reloadWorldbookNames()).rejects.toEqual(unavailable('updateWorldInfoList'));
  });

  it('calls context methods with the context as this', async () => {
    const log = hostLog();
    const context: HostRecord = {};
    const answers: HostRecord = { getCurrentChatId: 'chat-one', loadWorldInfo: { entries: {} } };
    for (const name of [
      'getCurrentChatId', 'setExtensionPrompt', 'selectCharacterById', 'reloadCurrentChat',
      'saveSettingsDebounced', 'loadWorldInfo',
    ]) context[name] = log.fn(name, () => answers[name]);
    const frame = connectTavernFrame(tavernFrame(context).window);

    expect(frame.readCurrentChatId()).toBe('chat-one');
    frame.writeExtensionPrompt('key', 'text', -1, 0, true);
    await frame.selectCharacter('3');
    await frame.reloadChat();
    frame.scheduleSettingsSave();
    await expect(frame.loadWorldbook('book')).resolves.toEqual({ entries: {} });

    expect(log.calls.map(({ name, receiver, args }) => [name, receiver, ...args])).toEqual([
      ['getCurrentChatId', context],
      ['setExtensionPrompt', context, 'key', 'text', -1, 0, true],
      ['selectCharacterById', context, '3', { switchMenu: false }],
      ['reloadCurrentChat', context],
      ['saveSettingsDebounced', context],
      ['loadWorldInfo', context, 'book'],
    ]);
  });

  it('looks up every context function per call', async () => {
    const log = hostLog();
    const context: HostRecord = { reloadCurrentChat: log.fn('original') };
    const frame = connectTavernFrame(tavernFrame(context).window);
    context.reloadCurrentChat = log.fn('replacement');

    await frame.reloadChat();
    expect(log.names()).toEqual(['replacement']);

    delete context.reloadCurrentChat;
    await expect(frame.reloadChat()).rejects.toEqual(unavailable('reloadCurrentChat'));
    expect(() => frame.scheduleSettingsSave()).toThrow(unavailable('saveSettingsDebounced'));
  });

  it('rejects a missing loadWorldInfo instead of throwing', async () => {
    const frame = connectTavernFrame(tavernFrame({}).window);

    const load = frame.loadWorldbook('book');
    await expect(load).rejects.toEqual(unavailable('loadWorldInfo'));
  });

  it('removes one extension prompt from the live record', () => {
    const extensionPrompts: HostRecord = { mine: { value: 'x' }, other: { value: 'y' } };
    const frame = connectTavernFrame(tavernFrame({ extensionPrompts }).window);

    frame.removeExtensionPrompt('mine');
    expect(extensionPrompts).toEqual({ other: { value: 'y' } });
    expect(() => connectTavernFrame(tavernFrame({}).window).removeExtensionPrompt('mine'))
      .toThrow(unavailable('extensionPrompts'));
  });

  it('returns getOneCharacter bound to its context from one getContext()', async () => {
    const context: HostRecord = {};
    context.getOneCharacter = async function (this: unknown, avatar: string) { return [this, avatar]; };
    const { window, contextReads } = tavernFrame(context);
    const state = connectTavernFrame(window).readCharacterRefresh();

    expect(contextReads()).toBe(1);
    expect(state.status).toBe('present');
    await expect(state.status === 'present' ? state.refresh('a.png') : null).resolves.toEqual([context, 'a.png']);
    expect(connectTavernFrame(tavernFrame({}).window).readCharacterRefresh()).toEqual({ status: 'unavailable' });
  });

  describe('preset manager', () => {
    it.each([
      ['no getPresetManager', {}],
      ['a manager that is not a record', { getPresetManager: () => ['manager'] }],
      ['a manager without getSelectedPresetName', { getPresetManager: () => ({ apiId: 'openai' }) }],
    ])('is unavailable with %s', (_label, context) => {
      expect(connectTavernFrame(tavernFrame(context).window).readPresetManager()).toEqual({ status: 'unavailable' });
    });

    it.each([null, undefined])('is none when getPresetManager returns %s', (manager) => {
      const context = { getPresetManager: () => manager };
      expect(connectTavernFrame(tavernFrame(context).window).readPresetManager()).toEqual({ status: 'none' });
    });

    it('reads the active preset with the manager as this', () => {
      const context: HostRecord = {};
      const manager: HostRecord = {
        apiId: 'openai',
        getSelectedPresetName(this: unknown) { return this === manager ? 'Default' : 'wrong this'; },
        readPresetExtensionField(this: unknown, options: unknown) { return [this, options]; },
      };
      context.getPresetManager = function (this: unknown) { return this === context ? manager : null; };
      const state = connectTavernFrame(tavernFrame(context).window).readPresetManager();

      expect(state).toMatchObject({ status: 'present', apiId: 'openai', selectedName: 'Default' });
      if (state.status !== 'present') throw new Error('expected a preset');
      expect(state.readExtensionField?.('regex_scripts')).toEqual([manager, { path: 'regex_scripts' }]);
    });

    it('has no extension field reader when the manager has none', () => {
      const context = { getPresetManager: () => ({ apiId: 'openai', getSelectedPresetName: () => '' }) };
      expect(connectTavernFrame(tavernFrame(context).window).readPresetManager())
        .toEqual({ status: 'present', apiId: 'openai', selectedName: '', readExtensionField: null });
    });
  });
});

describe('Tavern frame Worldbook writer', () => {
  it('saves with exactly the name and data after the submission hook', async () => {
    const log = hostLog();
    const context: HostRecord = { saveWorldInfo: log.fn('saveWorldInfo', async () => undefined) };
    const frame = connectTavernFrame(tavernFrame(context).window);

    await frame.saveWorldbook('book', { entries: {} }, { onSubmissionStarted: log.fn('submitted') });

    expect(log.calls).toMatchObject([
      { name: 'submitted' },
      { name: 'saveWorldInfo', receiver: context, args: ['book', { entries: {} }] },
    ]);
  });

  it('proves nothing was submitted when saveWorldInfo or the context is missing', async () => {
    const log = hostLog();
    const onSubmissionStarted = log.fn('submitted');

    await expect(connectTavernFrame(tavernFrame({}).window).saveWorldbook('book', {}, { onSubmissionStarted }))
      .rejects.toEqual(unavailable('saveWorldInfo'));
    await expect(connectTavernFrame(tavernFrame(null).window).saveWorldbook('book', {}, { onSubmissionStarted }))
      .rejects.toThrow('SillyTavern context is unavailable');
    expect(log.calls).toEqual([]);
  });

  it('propagates a save failure after the hook', async () => {
    const failure = new Error('disk full');
    const log = hostLog();
    const context = { saveWorldInfo: log.fn('saveWorldInfo', async () => { throw failure; }) };

    await expect(connectTavernFrame(tavernFrame(context).window).saveWorldbook('book', {}, {
      onSubmissionStarted: log.fn('submitted'),
    })).rejects.toBe(failure);
    expect(log.names()).toEqual(['submitted', 'saveWorldInfo']);
  });

  it('requests an editor reload as best effort', async () => {
    const log = hostLog();
    const context: HostRecord = { reloadWorldInfoEditor: log.fn('reloadWorldInfoEditor') };
    connectTavernFrame(tavernFrame(context).window).requestWorldbookEditorReload('book');
    expect(log.calls).toEqual([{ name: 'reloadWorldInfoEditor', receiver: context, args: ['book'] }]);

    const throwing = { reloadWorldInfoEditor: () => { throw new Error('editor closed'); } };
    expect(() => connectTavernFrame(tavernFrame(throwing).window).requestWorldbookEditorReload('book')).not.toThrow();
    const rejecting = { reloadWorldInfoEditor: async () => { throw new Error('editor closed'); } };
    expect(() => connectTavernFrame(tavernFrame(rejecting).window).requestWorldbookEditorReload('book')).not.toThrow();
    expect(() => connectTavernFrame(tavernFrame({}).window).requestWorldbookEditorReload('book')).not.toThrow();
    expect(() => connectTavernFrame(tavernFrame(null).window).requestWorldbookEditorReload('book')).not.toThrow();
    // An unobserved rejection would fail the run here.
    await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  });
});

describe('Tavern frame Helper functions', () => {
  it('calls Helper functions with the frame as this', () => {
    const log = hostLog();
    const { window } = tavernFrame({});
    for (const name of [
      'getTavernHelperVersion', 'getCurrentCharacterId', 'getCurrentCharacterName', 'getCharWorldbookNames',
      'getWorldbookNames', 'getScriptTrees', 'replaceScriptTrees', 'getButtonEvent', 'eventRemoveListener',
    ]) Object.assign(window, { [name]: log.fn(name, () => name) });
    const frame = connectTavernFrame(window);
    const listener = noop;
    const trees = [{ id: 'script' }];

    expect(frame.readTavernHelperVersion()).toBe('getTavernHelperVersion');
    expect(frame.readCurrentCharacterId()).toBe('getCurrentCharacterId');
    expect(frame.readCurrentCharacterName()).toBe('getCurrentCharacterName');
    expect(frame.readCharacterWorldbooks()).toBe('getCharWorldbookNames');
    expect(frame.readWorldbookNames()).toBe('getWorldbookNames');
    expect(frame.readScriptTrees('preset')).toBe('getScriptTrees');
    expect(frame.replaceCharacterScriptTrees(trees)).toBe('replaceScriptTrees');
    expect(frame.readButtonEvent('道渊工坊')).toBe('getButtonEvent');
    frame.releaseEventListener('button_event', listener);

    expect(log.calls.map(({ name, receiver, args }) => [name, receiver === window, ...args])).toEqual([
      ['getTavernHelperVersion', true],
      ['getCurrentCharacterId', true],
      ['getCurrentCharacterName', true],
      ['getCharWorldbookNames', true, 'current'],
      ['getWorldbookNames', true],
      ['getScriptTrees', true, { type: 'preset' }],
      ['replaceScriptTrees', true, trees, { type: 'character' }],
      ['getButtonEvent', true, '道渊工坊'],
      ['eventRemoveListener', true, 'button_event', listener],
    ]);
  });

  it('looks up Helper functions per call', () => {
    const { window } = tavernFrame({});
    const frame = connectTavernFrame(window);

    expect(() => frame.readCurrentCharacterId()).toThrow(unavailable('getCurrentCharacterId'));
    Object.assign(window, { getCurrentCharacterId: () => '1' });
    expect(frame.readCurrentCharacterId()).toBe('1');
    Object.assign(window, { getCurrentCharacterId: () => '2' });
    expect(frame.readCurrentCharacterId()).toBe('2');
  });

  it('submits additional character bindings after the hook', async () => {
    const log = hostLog();
    const { window } = tavernFrame({});
    Object.assign(window, { setCurrentCharLorebooks: log.fn('setCurrentCharLorebooks', async () => undefined) });

    await connectTavernFrame(window).setCharacterAdditionalWorldbooks(['a', 'b'], {
      onSubmissionStarted: log.fn('submitted'),
    });

    expect(log.calls).toMatchObject([
      { name: 'submitted' },
      { name: 'setCurrentCharLorebooks', receiver: window, args: [{ additional: ['a', 'b'] }] },
    ]);
  });

  it('writes a Worldbook once after the hook and resolves with the raw result', async () => {
    const log = hostLog();
    const { window } = tavernFrame({});
    Object.assign(window, { createOrReplaceWorldbook: log.fn('createOrReplaceWorldbook', async () => ({ raw: true })) });

    await expect(connectTavernFrame(window).writeWorldbook('book', [{ uid: 1 }], { render: 'debounced' }, {
      onSubmissionStarted: log.fn('submitted'),
    })).resolves.toEqual({ raw: true });

    expect(log.calls).toMatchObject([
      { name: 'submitted' },
      { name: 'createOrReplaceWorldbook', receiver: window, args: ['book', [{ uid: 1 }], { render: 'debounced' }] },
    ]);
  });

  it('proves nothing was submitted when a Helper writer vanished', async () => {
    const frame = connectTavernFrame(tavernFrame({}).window);
    const log = hostLog();
    const onSubmissionStarted = log.fn('submitted');

    await expect(frame.writeWorldbook('book', [], {}, { onSubmissionStarted }))
      .rejects.toEqual(unavailable('createOrReplaceWorldbook'));
    await expect(frame.setCharacterAdditionalWorldbooks([], { onSubmissionStarted }))
      .rejects.toEqual(unavailable('setCurrentCharLorebooks'));
    expect(log.calls).toEqual([]);
  });

  it('registers the listener unwrapped and removes it with the remover found at subscribe', () => {
    const log = hostLog();
    const { window } = tavernFrame({});
    Object.assign(window, { eventOn: log.fn('eventOn'), eventRemoveListener: log.fn('eventRemoveListener') });
    const frame = connectTavernFrame(window);
    const listener: HostEventListener = noop;

    const remove = frame.events('worldinfo_updated', listener);
    Object.assign(window, { eventRemoveListener: log.fn('laterRemover') });
    remove();

    expect(log.calls).toEqual([
      { name: 'eventOn', receiver: window, args: ['worldinfo_updated', listener] },
      { name: 'eventRemoveListener', receiver: window, args: ['worldinfo_updated', listener] },
    ]);
  });

  it('registers first-delivery listeners with eventMakeFirst and removes them by identity', () => {
    const log = hostLog();
    const { window } = tavernFrame({});
    Object.assign(window, {
      eventOn: log.fn('eventOn'), eventMakeFirst: log.fn('eventMakeFirst'), eventRemoveListener: log.fn('eventRemoveListener'),
    });
    const frame = connectTavernFrame(window);
    const listener: HostEventListener = noop;

    frame.firstEvents('worldinfo_updated', listener)();

    expect(log.calls).toEqual([
      { name: 'eventMakeFirst', receiver: window, args: ['worldinfo_updated', listener] },
      { name: 'eventRemoveListener', receiver: window, args: ['worldinfo_updated', listener] },
    ]);
  });

  it('falls back to eventOn for first-delivery listeners on a Helper without eventMakeFirst', () => {
    const log = hostLog();
    const { window } = tavernFrame({});
    Object.assign(window, { eventOn: log.fn('eventOn'), eventRemoveListener: log.fn('eventRemoveListener') });
    const frame = connectTavernFrame(window);
    const listener: HostEventListener = noop;

    frame.firstEvents('settings_updated', listener)();

    expect(log.calls.map(({ name, args }) => [name, ...args])).toEqual([
      ['eventOn', 'settings_updated', listener],
      ['eventRemoveListener', 'settings_updated', listener],
    ]);
  });

  it('subscribes nothing when either event function is missing', () => {
    const log = hostLog();
    const { window } = tavernFrame({});
    Object.assign(window, { eventOn: log.fn('eventOn') });
    const frame = connectTavernFrame(window);

    expect(() => frame.events('worldinfo_updated', noop)).toThrow(unavailable('eventRemoveListener'));
    expect(log.calls).toEqual([]);
    Reflect.deleteProperty(window, 'eventOn');
    Object.assign(window, { eventRemoveListener: log.fn('eventRemoveListener') });
    expect(() => frame.events('worldinfo_updated', noop)).toThrow(unavailable('eventOn'));
  });
});

describe('Tavern frame SillyTavern globals', () => {
  /** SillyTavern's command parser and factory; the factory marks commands it creates. */
  function slashCommandHost(registers = true, created?: unknown) {
    const commands: HostRecord = {};
    const parser: HostRecord = { commands };
    parser.addCommandObject = function (this: unknown, command: unknown) {
      if (this === parser && registers) commands.dymod = command;
    };
    const factory: HostRecord = {};
    factory.fromProps = function (this: unknown, props: HostRecord) {
      if (this !== factory) return null;
      return created ?? { ...props, createdBy: 'factory' };
    };
    return { parser, factory, commands, window: tavernFrame({}).window };
  }
  const command = { name: 'dymod', callback: () => '', helpString: 'Open DaoYuan Workshop.' };

  it('registers a slash command through the command factory and parser', () => {
    const host = slashCommandHost();
    Object.assign(Reflect.get(host.window, 'SillyTavern') as HostRecord, {
      SlashCommandParser: host.parser, SlashCommand: host.factory,
    });

    expect(connectTavernFrame(host.window).registerSlashCommand(command)).toBe('registered');
    expect(host.commands).toEqual({ dymod: { ...command, createdBy: 'factory' } });
  });

  it('reports a command the parser did not keep as not registered', () => {
    const host = slashCommandHost(false);
    Object.assign(Reflect.get(host.window, 'SillyTavern') as HostRecord, {
      SlashCommandParser: host.parser, SlashCommand: host.factory,
    });

    expect(connectTavernFrame(host.window).registerSlashCommand(command)).toBe('not-registered');
  });

  it.each([
    ['no SillyTavern', () => ({} as unknown as Window)],
    ['no parser', () => tavernFrame({}, {}).window],
    ['no commands record', () => {
      const host = slashCommandHost();
      host.parser.commands = null;
      return Object.assign(host.window, { SillyTavern: { SlashCommandParser: host.parser, SlashCommand: host.factory } });
    }],
    ['no fromProps', () => {
      const host = slashCommandHost();
      return Object.assign(host.window, { SillyTavern: { SlashCommandParser: host.parser, SlashCommand: {} } });
    }],
    ['a factory that creates no command', () => {
      const host = slashCommandHost(true, 'not an object');
      return Object.assign(host.window, { SillyTavern: { SlashCommandParser: host.parser, SlashCommand: host.factory } });
    }],
  ])('reports the slash-command API as unavailable with %s', (_label, source) => {
    expect(connectTavernFrame(source()).registerSlashCommand(command)).toBe('unavailable');
  });

  it('shows a toast with toastr as this and throws without toastr', () => {
    const log = hostLog();
    const toastr: HostRecord = {};
    toastr.error = log.fn('error');
    const options = { timeOut: 0, escapeHtml: true };
    const { window } = tavernFrame({}, { toastr });

    connectTavernFrame(window).toast('error', 'message', 'title', options);
    expect(log.calls).toEqual([{ name: 'error', receiver: toastr, args: ['message', 'title', options] }]);
    expect(() => connectTavernFrame(window).toast('warning', 'm', 't', {})).toThrow(unavailable('warning'));
    expect(() => connectTavernFrame(tavernFrame({}).window).toast('error', 'm', 't', {})).toThrow(unavailable('toastr'));
  });
});

describe('Tavern frame HTTP', () => {
  /** A Tavern window whose fetch records requests; headers need the context as this. */
  function httpFrame(response: unknown = jsonResponse({ ok: 1 })) {
    const log = hostLog();
    const context: HostRecord = {};
    context.getRequestHeaders = function (this: unknown) {
      return this === context ? { 'X-CSRF-Token': 'token' } : {};
    };
    const { window } = tavernFrame(context);
    Object.assign(window, { fetch: log.fn('fetch', async () => response) });
    const requests = () => log.calls.filter((call) => call.name === 'fetch');
    return { window, log, requests, frame: connectTavernFrame(window) };
  }

  it.each([
    ['fetchCharacter', '/api/characters/get', { avatar_url: 'a.png' }],
    ['fetchSettings', '/api/settings/get', {}],
    ['fetchWorldbook', '/api/worldinfo/get', { name: 'book' }],
  ] as const)('%s posts to %s through the fetch of a frame that is the Tavern window', async (method, path, body) => {
    const { frame, window, log, requests } = httpFrame();
    const signal = new AbortController().signal;
    const onResponse = log.fn('onResponse');
    const read = method === 'fetchCharacter'
      ? frame.fetchCharacter('a.png', { signal, onResponse })
      : method === 'fetchSettings'
        ? frame.fetchSettings({ signal, onResponse })
        : frame.fetchWorldbook('book', { signal, onResponse });

    await expect(read).resolves.toEqual({ ok: 1 });
    expect(requests()).toEqual([{
      name: 'fetch',
      receiver: window,
      args: [path, {
        method: 'POST',
        headers: { 'X-CSRF-Token': 'token' },
        body: JSON.stringify(body),
        cache: 'no-cache',
        signal,
      }],
    }]);
    expect(log.names().filter((name) => name === 'onResponse')).toHaveLength(1);
  });

  /**
   * A script frame inside a Tavern page. Like TauriTavern, the page serves the
   * API from its own fetch, and the frame's fetch reaches the app shell.
   */
  function framedPage(parentOf: (page: HostRecord) => unknown = (page) => page) {
    const log = hostLog();
    const context: HostRecord = { getRequestHeaders: () => ({ 'X-CSRF-Token': 'token' }) };
    const sillyTavern = { getContext: () => context };
    const page: HostRecord = { SillyTavern: sillyTavern };
    page.parent = page;
    page.document = { defaultView: page };
    page.fetch = log.fn('page', async () => jsonResponse({ entries: {} }));
    const appShell = { ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } };
    const script: HostRecord = { SillyTavern: sillyTavern, fetch: log.fn('script frame', async () => appShell) };
    script.parent = parentOf(page);
    return { page, log, script, frame: connectTavernFrame(script as unknown as Window) };
  }

  it('requests through the Tavern page, not the script frame', async () => {
    const { frame, page, log } = framedPage();
    const data = { extensions: {} };

    await expect(frame.fetchWorldbook('book')).resolves.toEqual({ entries: {} });
    await expect(frame.fetchCharacter('a.png')).resolves.toEqual({ entries: {} });
    await expect(frame.fetchSettings()).resolves.toEqual({ entries: {} });
    await frame.mergeCharacterAttributes('a.png', data);

    expect(log.calls.map(({ name, receiver, args }) => [name, receiver === page, args[0]])).toEqual([
      ['page', true, '/api/worldinfo/get'],
      ['page', true, '/api/characters/get'],
      ['page', true, '/api/settings/get'],
      ['page', true, '/api/characters/merge-attributes'],
    ]);
  });

  it('requests through the page behind a proxied parent', async () => {
    // Tavern Helper's cleanup protector answers `parent` with a Proxy of the page.
    const { frame, log } = framedPage((page) => {
      const proxy: unknown = new Proxy(page, {
        get: (target, key) => {
          if (key === 'parent') return proxy;
          const value: unknown = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) as unknown : value;
        },
      });
      return proxy;
    });

    await expect(frame.fetchWorldbook('book')).resolves.toEqual({ entries: {} });
    expect(log.names()).toEqual(['page']);
  });

  it('probes fetch on the Tavern page', () => {
    const { frame, page, script } = framedPage();

    Reflect.deleteProperty(script, 'fetch');
    expect(frame.has('fetch')).toBe(true);
    Reflect.deleteProperty(page, 'fetch');
    expect(frame.has('fetch')).toBe(false);
  });

  it('reads without a signal or observer', async () => {
    const { frame, requests } = httpFrame();

    await expect(frame.fetchSettings()).resolves.toEqual({ ok: 1 });
    expect(requests()[0]?.args[1]).not.toHaveProperty('signal');
  });

  it('merges character attributes after the submission hook', async () => {
    const { frame, log } = httpFrame({ ok: true, status: 200 });
    const data = { extensions: { regex_scripts: [] } };

    await frame.mergeCharacterAttributes('a.png', data, { onSubmissionStarted: log.fn('submitted') });

    expect(log.names()).toEqual(['submitted', 'fetch']);
    const [path, init] = log.calls[1]?.args ?? [];
    expect(path).toBe('/api/characters/merge-attributes');
    expect(init).toMatchObject({ body: JSON.stringify({ avatar: 'a.png', data }) });
    expect(init).not.toHaveProperty('signal');
  });

  it('proves a merge was not submitted when fetch is missing', async () => {
    const { window, frame, log } = httpFrame();
    Reflect.deleteProperty(window, 'fetch');

    await expect(frame.mergeCharacterAttributes('a.png', {}, { onSubmissionStarted: log.fn('submitted') }))
      .rejects.toMatchObject({ reason: 'host-capability-unavailable' });
    expect(log.calls).toEqual([]);
  });

  it('looks up the context and fetch per request', async () => {
    const { window, frame, log } = httpFrame();
    Object.assign(window, { fetch: log.fn('replacement', async () => jsonResponse('replaced')) });

    await expect(frame.fetchSettings()).resolves.toBe('replaced');
    expect(log.names()).toEqual(['replacement']);
  });

  it('rejects reads without a context, except a Worldbook read, which throws', async () => {
    const frame = connectTavernFrame(tavernFrame(null, { fetch: noop }).window);
    const missing = new TypeError('SillyTavern context is unavailable');

    await expect(frame.fetchCharacter('a.png')).rejects.toEqual(missing);
    await expect(frame.fetchSettings()).rejects.toEqual(missing);
    expect(() => frame.fetchWorldbook('book')).toThrow(missing);
  });
});

describe('Tavern memory snapshot', () => {
  it('reads everything, preset included, from exactly one getContext', () => {
    const manager = {
      apiId: 'openai',
      getSelectedPresetName: () => 'Default',
      readPresetExtensionField: ({ path }: { path: string }) => (path === 'regex_scripts' ? ['regex'] : undefined),
    };
    const context = {
      characterId: '1',
      characters: { 1: { avatar: 'a.png' } },
      chat: [],
      extensionSettings: { regex: [] },
      getPresetManager: () => manager,
    };
    const { window, contextReads } = tavernFrame(context);
    const snapshot = snapshotTavernMemory(window);
    const preset = snapshot?.readPresetManager();

    expect(snapshot).toMatchObject({
      characterId: '1', characters: context.characters, chat: [], settings: { regex: [] },
    });
    expect(preset).toMatchObject({ status: 'present', apiId: 'openai', selectedName: 'Default' });
    if (preset?.status !== 'present') throw new Error('expected a preset');
    expect(preset.readExtensionField?.('regex_scripts')).toEqual(['regex']);
    expect(contextReads()).toBe(1);
  });

  it('is null without a context', () => {
    expect(snapshotTavernMemory(tavernFrame(null).window)).toBeNull();
    expect(snapshotTavernMemory({} as unknown as Window)).toBeNull();
  });

  it('reads a throwing getter as absent', () => {
    const context = {
      characterId: 0,
      get chat(): unknown { throw new Error('getter failure'); },
      get getPresetManager(): unknown { throw new Error('getter failure'); },
    };
    const snapshot = snapshotTavernMemory(tavernFrame(context).window);

    expect(snapshot?.chat).toBeUndefined();
    expect(snapshot?.characterId).toBe(0);
    expect(snapshot?.readPresetManager()).toEqual({ status: 'unavailable' });
  });
});

describe('Tavern versions', () => {
  it('reads both versions with the Helper as this', () => {
    const helper: HostRecord = {};
    helper.getTavernVersion = function (this: unknown) { return this === helper ? '1.13.0' : 'wrong'; };
    helper.getTavernHelperVersion = () => '4.11.2';

    expect(readTavernVersions({ TavernHelper: helper } as unknown as Window)).toEqual({
      helperAvailable: true, sillyTavernVersion: '1.13.0', jsSlashRunnerVersion: '4.11.2',
    });
  });

  it('never throws', () => {
    const throwingHelper = {
      getTavernVersion: () => { throw new Error('host failure'); },
      get getTavernHelperVersion(): unknown { throw new Error('getter failure'); },
    };
    const throwingWindow = { get TavernHelper(): unknown { throw new Error('getter failure'); } };

    expect(readTavernVersions({ TavernHelper: throwingHelper } as unknown as Window)).toEqual({
      helperAvailable: true, sillyTavernVersion: undefined, jsSlashRunnerVersion: undefined,
    });
    expect(readTavernVersions({ TavernHelper: { getTavernVersion: () => 1 } } as unknown as Window))
      .toMatchObject({ helperAvailable: true, sillyTavernVersion: undefined });
    expect(readTavernVersions(throwingWindow as unknown as Window)).toEqual({
      helperAvailable: false, sillyTavernVersion: undefined, jsSlashRunnerVersion: undefined,
    });
    expect(readTavernVersions({} as unknown as Window)).toMatchObject({ helperAvailable: false });
  });
});

describe('Tavern streaming message id', () => {
  it('reads streamingProcessor.messageId as host data', () => {
    expect(readTavernStreamingMessageId(tavernFrame({ streamingProcessor: { messageId: '7' } }).window)).toBe('7');
    expect(readTavernStreamingMessageId(tavernFrame({ streamingProcessor: null }).window)).toBeUndefined();
    expect(readTavernStreamingMessageId(tavernFrame(null).window)).toBeUndefined();
    expect(readTavernStreamingMessageId({} as unknown as Window)).toBeUndefined();
  });
});
