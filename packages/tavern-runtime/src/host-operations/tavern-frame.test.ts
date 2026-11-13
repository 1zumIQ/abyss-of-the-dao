// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import type { HostEventListener } from './events';
import {
  connectTavernFrame,
  readTavernStreamingMessageId,
  readTavernVersions,
  snapshotTavernMemory,
} from './tavern-frame';

type HostRecord = Record<string, unknown>;

const unavailable = (name: string) => expect.objectContaining({
  reason: 'host-capability-unavailable',
  message: `Tavern ${name} is unavailable`,
});

/** A script frame whose SillyTavern context is `context`; `getContext` counts its calls. */
function tavernFrame(context: HostRecord | null = {}, globals: HostRecord = {}) {
  const getContext = vi.fn(() => context);
  const frame: HostRecord = { SillyTavern: { getContext }, ...globals };
  return { frame, window: frame as unknown as Window, getContext };
}

function jsonResponse(data: unknown) {
  return { ok: true, status: 200, json: async (): Promise<unknown> => data };
}

describe('Tavern frame capabilities', () => {
  it('probes fetch, context members and Helper functions by kind', () => {
    const { window } = tavernFrame(
      { saveWorldInfo: vi.fn(), extensionPrompts: {}, loadWorldInfo: 'not a function' },
      { fetch: vi.fn(), eventOn: vi.fn(), getScriptTrees: {} },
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
    const frame = connectTavernFrame(tavernFrame(null, { fetch: vi.fn(), eventOn: vi.fn() }).window);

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
    const { window, getContext } = tavernFrame({}, {});
    const frame = connectTavernFrame(window);

    expect(frame.window).toBe(window);
    expect(getContext).not.toHaveBeenCalled();
  });
});

describe('Tavern frame SillyTavern memory', () => {
  it('reads characters and chat from one context each', () => {
    const characters = [{ avatar: 'a.png' }];
    const chat = [{ mes: 'hello' }];
    const { window, getContext } = tavernFrame({ characterId: 0, characters, chat, extensionSettings: { regex: [] } });
    const frame = connectTavernFrame(window);

    expect(frame.readCharacters()).toEqual({ characterId: 0, characters });
    expect(getContext).toHaveBeenCalledOnce();
    expect(frame.readChat()).toEqual({ characterId: 0, chat });
    expect(frame.readExtensionSettings()).toEqual({ regex: [] });
    expect(getContext).toHaveBeenCalledTimes(3);
  });

  it('reloads the Worldbook list through the context, or reports the capability as unavailable', async () => {
    const context: HostRecord = {};
    context.updateWorldInfoList = vi.fn(async function (this: unknown) {
      if (this !== context) throw new Error('called with the wrong this');
    });
    const frame = connectTavernFrame(tavernFrame(context).window);

    expect(frame.has('updateWorldInfoList')).toBe(true);
    await expect(frame.reloadWorldbookNames()).resolves.toBeUndefined();
    expect(context.updateWorldInfoList).toHaveBeenCalledExactlyOnceWith();

    const older = connectTavernFrame(tavernFrame({}).window);
    expect(older.has('updateWorldInfoList')).toBe(false);
    await expect(older.reloadWorldbookNames()).rejects.toEqual(unavailable('updateWorldInfoList'));
  });

  it('calls context methods with the context as this', async () => {
    const calls: unknown[][] = [];
    const context: HostRecord = {};
    const record = (name: string) => vi.fn(function (this: unknown, ...args: unknown[]) {
      calls.push([name, this, ...args]);
      return name === 'getCurrentChatId' ? 'chat-one' : name === 'loadWorldInfo' ? { entries: {} } : undefined;
    });
    for (const name of [
      'getCurrentChatId', 'setExtensionPrompt', 'selectCharacterById', 'reloadCurrentChat',
      'saveSettingsDebounced', 'loadWorldInfo',
    ]) context[name] = record(name);
    const frame = connectTavernFrame(tavernFrame(context).window);

    expect(frame.readCurrentChatId()).toBe('chat-one');
    frame.writeExtensionPrompt('key', 'text', -1, 0, true);
    await frame.selectCharacter('3');
    await frame.reloadChat();
    frame.scheduleSettingsSave();
    await expect(frame.loadWorldbook('book')).resolves.toEqual({ entries: {} });

    expect(calls).toEqual([
      ['getCurrentChatId', context],
      ['setExtensionPrompt', context, 'key', 'text', -1, 0, true],
      ['selectCharacterById', context, '3', { switchMenu: false }],
      ['reloadCurrentChat', context],
      ['saveSettingsDebounced', context],
      ['loadWorldInfo', context, 'book'],
    ]);
  });

  it('looks up every context function per call', async () => {
    const context: HostRecord = { reloadCurrentChat: vi.fn() };
    const frame = connectTavernFrame(tavernFrame(context).window);
    const replacement = vi.fn();
    context.reloadCurrentChat = replacement;

    await frame.reloadChat();
    expect(replacement).toHaveBeenCalledOnce();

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
    context.getOneCharacter = vi.fn(async function (this: unknown, avatar: string) { return [this, avatar]; });
    const { window, getContext } = tavernFrame(context);
    const state = connectTavernFrame(window).readCharacterRefresh();

    expect(getContext).toHaveBeenCalledOnce();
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
        getSelectedPresetName: vi.fn(function (this: unknown) { return this === manager ? 'Default' : 'wrong this'; }),
        readPresetExtensionField: vi.fn(function (this: unknown, options: unknown) { return [this, options]; }),
      };
      context.getPresetManager = vi.fn(function (this: unknown) { return this === context ? manager : null; });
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
    const order: string[] = [];
    const context: HostRecord = {};
    const saveWorldInfo = vi.fn(async function (this: unknown) {
      order.push(this === context ? 'save' : 'save with wrong this');
    });
    context.saveWorldInfo = saveWorldInfo;
    const frame = connectTavernFrame(tavernFrame(context).window);
    const onSubmissionStarted = vi.fn(() => { order.push('submitted'); });

    await frame.saveWorldbook('book', { entries: {} }, { onSubmissionStarted });

    expect(order).toEqual(['submitted', 'save']);
    expect(onSubmissionStarted).toHaveBeenCalledOnce();
    expect(saveWorldInfo.mock.calls).toEqual([['book', { entries: {} }]]);
  });

  it('proves nothing was submitted when saveWorldInfo or the context is missing', async () => {
    const onSubmissionStarted = vi.fn();

    await expect(connectTavernFrame(tavernFrame({}).window).saveWorldbook('book', {}, { onSubmissionStarted }))
      .rejects.toEqual(unavailable('saveWorldInfo'));
    await expect(connectTavernFrame(tavernFrame(null).window).saveWorldbook('book', {}, { onSubmissionStarted }))
      .rejects.toThrow('SillyTavern context is unavailable');
    expect(onSubmissionStarted).not.toHaveBeenCalled();
  });

  it('propagates a save failure after the hook', async () => {
    const failure = new Error('disk full');
    const context = { saveWorldInfo: vi.fn(async () => { throw failure; }) };
    const onSubmissionStarted = vi.fn();

    await expect(connectTavernFrame(tavernFrame(context).window).saveWorldbook('book', {}, { onSubmissionStarted }))
      .rejects.toBe(failure);
    expect(onSubmissionStarted).toHaveBeenCalledOnce();
  });

  it('requests an editor reload as best effort', async () => {
    const context: HostRecord = {};
    const reloadWorldInfoEditor = vi.fn(function (this: unknown) { return this; });
    context.reloadWorldInfoEditor = reloadWorldInfoEditor;
    connectTavernFrame(tavernFrame(context).window).requestWorldbookEditorReload('book');
    expect(reloadWorldInfoEditor).toHaveBeenCalledExactlyOnceWith('book');
    expect(reloadWorldInfoEditor.mock.results[0]?.value).toBe(context);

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
    const calls: unknown[][] = [];
    const globals: HostRecord = {};
    const { window } = tavernFrame({}, globals);
    for (const name of [
      'getTavernHelperVersion', 'getCurrentCharacterId', 'getCurrentCharacterName', 'getCharWorldbookNames',
      'getWorldbookNames', 'getScriptTrees', 'replaceScriptTrees', 'getButtonEvent', 'eventRemoveListener',
    ]) {
      Object.assign(window, {
        [name]: vi.fn(function (this: unknown, ...args: unknown[]) { calls.push([name, this === window, ...args]); return name; }),
      });
    }
    const frame = connectTavernFrame(window);
    const listener = vi.fn();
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

    expect(calls).toEqual([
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
    const order: string[] = [];
    const { window } = tavernFrame({});
    const setCurrentCharLorebooks = vi.fn(async function (this: unknown) {
      order.push(this === window ? 'set' : 'set with wrong this');
    });
    Object.assign(window, { setCurrentCharLorebooks });

    await connectTavernFrame(window).setCharacterAdditionalWorldbooks(['a', 'b'], {
      onSubmissionStarted: () => { order.push('submitted'); },
    });

    expect(order).toEqual(['submitted', 'set']);
    expect(setCurrentCharLorebooks.mock.calls).toEqual([[{ additional: ['a', 'b'] }]]);
  });

  it('writes a Worldbook once after the hook and resolves with the raw result', async () => {
    const order: string[] = [];
    const { window } = tavernFrame({});
    const createOrReplaceWorldbook = vi.fn(async function (this: unknown) {
      order.push(this === window ? 'write' : 'write with wrong this');
      return { raw: true };
    });
    Object.assign(window, { createOrReplaceWorldbook });
    const onSubmissionStarted = vi.fn(() => { order.push('submitted'); });

    await expect(connectTavernFrame(window).writeWorldbook('book', [{ uid: 1 }], { render: 'debounced' }, {
      onSubmissionStarted,
    })).resolves.toEqual({ raw: true });

    expect(order).toEqual(['submitted', 'write']);
    expect(onSubmissionStarted).toHaveBeenCalledOnce();
    expect(createOrReplaceWorldbook.mock.calls).toEqual([['book', [{ uid: 1 }], { render: 'debounced' }]]);
  });

  it('proves nothing was submitted when a Helper writer vanished', async () => {
    const frame = connectTavernFrame(tavernFrame({}).window);
    const onSubmissionStarted = vi.fn();

    await expect(frame.writeWorldbook('book', [], {}, { onSubmissionStarted }))
      .rejects.toEqual(unavailable('createOrReplaceWorldbook'));
    await expect(frame.setCharacterAdditionalWorldbooks([], { onSubmissionStarted }))
      .rejects.toEqual(unavailable('setCurrentCharLorebooks'));
    expect(onSubmissionStarted).not.toHaveBeenCalled();
  });

  it('registers the listener unwrapped and removes it with the remover found at subscribe', () => {
    const { window } = tavernFrame({});
    const eventOn = vi.fn(function (this: unknown) { return this; });
    const eventRemoveListener = vi.fn(function (this: unknown) { return this; });
    Object.assign(window, { eventOn, eventRemoveListener });
    const frame = connectTavernFrame(window);
    const listener: HostEventListener = vi.fn();

    const remove = frame.events('worldinfo_updated', listener);
    const later = vi.fn();
    Object.assign(window, { eventRemoveListener: later });
    remove();

    expect(eventOn).toHaveBeenCalledExactlyOnceWith('worldinfo_updated', listener);
    expect(eventOn.mock.results[0]?.value).toBe(window);
    expect(eventRemoveListener).toHaveBeenCalledExactlyOnceWith('worldinfo_updated', listener);
    expect(eventRemoveListener.mock.results[0]?.value).toBe(window);
    expect(later).not.toHaveBeenCalled();
  });

  it('registers first-delivery listeners with eventMakeFirst and removes them by identity', () => {
    const { window } = tavernFrame({});
    const eventOn = vi.fn();
    const eventMakeFirst = vi.fn(function (this: unknown) { return this; });
    const eventRemoveListener = vi.fn();
    Object.assign(window, { eventOn, eventMakeFirst, eventRemoveListener });
    const frame = connectTavernFrame(window);
    const listener: HostEventListener = vi.fn();

    frame.firstEvents('worldinfo_updated', listener)();

    expect(eventMakeFirst).toHaveBeenCalledExactlyOnceWith('worldinfo_updated', listener);
    expect(eventMakeFirst.mock.results[0]?.value).toBe(window);
    expect(eventOn).not.toHaveBeenCalled();
    expect(eventRemoveListener).toHaveBeenCalledExactlyOnceWith('worldinfo_updated', listener);
  });

  it('falls back to eventOn for first-delivery listeners on a Helper without eventMakeFirst', () => {
    const { window } = tavernFrame({});
    const eventOn = vi.fn();
    const eventRemoveListener = vi.fn();
    Object.assign(window, { eventOn, eventRemoveListener });
    const frame = connectTavernFrame(window);
    const listener: HostEventListener = vi.fn();

    frame.firstEvents('settings_updated', listener)();

    expect(eventOn).toHaveBeenCalledExactlyOnceWith('settings_updated', listener);
    expect(eventRemoveListener).toHaveBeenCalledExactlyOnceWith('settings_updated', listener);
  });

  it('subscribes nothing when either event function is missing', () => {
    const { window } = tavernFrame({});
    const eventOn = vi.fn();
    Object.assign(window, { eventOn });
    const frame = connectTavernFrame(window);

    expect(() => frame.events('worldinfo_updated', vi.fn())).toThrow(unavailable('eventRemoveListener'));
    expect(eventOn).not.toHaveBeenCalled();
    Reflect.deleteProperty(window, 'eventOn');
    Object.assign(window, { eventRemoveListener: vi.fn() });
    expect(() => frame.events('worldinfo_updated', vi.fn())).toThrow(unavailable('eventOn'));
  });
});

describe('Tavern frame SillyTavern globals', () => {
  function slashCommandHost(registers = true, created: unknown = { command: true }) {
    const parser: HostRecord = { commands: {} as HostRecord };
    parser.addCommandObject = vi.fn(function (this: unknown, command: unknown) {
      if (this === parser && registers) (parser.commands as HostRecord).dymod = command;
    });
    const factory: HostRecord = {};
    factory.fromProps = vi.fn(function (this: unknown) { return this === factory ? created : null; });
    return { parser, factory, window: tavernFrame({}).window };
  }
  const command = { name: 'dymod', callback: () => '', helpString: 'Open DaoYuan Workshop.' };

  it('registers a slash command through the command factory and parser', () => {
    const host = slashCommandHost();
    Object.assign(Reflect.get(host.window, 'SillyTavern') as HostRecord, {
      SlashCommandParser: host.parser, SlashCommand: host.factory,
    });

    expect(connectTavernFrame(host.window).registerSlashCommand(command)).toBe('registered');
    expect(host.factory.fromProps).toHaveBeenCalledExactlyOnceWith(command);
    expect(host.parser.addCommandObject).toHaveBeenCalledExactlyOnceWith({ command: true });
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
    const toastr: HostRecord = {};
    toastr.error = vi.fn(function (this: unknown) { return this; });
    const options = { timeOut: 0, escapeHtml: true };
    const { window } = tavernFrame({}, { toastr });

    connectTavernFrame(window).toast('error', 'message', 'title', options);
    expect(toastr.error).toHaveBeenCalledExactlyOnceWith('message', 'title', options);
    expect((toastr.error as ReturnType<typeof vi.fn>).mock.results[0]?.value).toBe(toastr);
    expect(() => connectTavernFrame(window).toast('warning', 'm', 't', {})).toThrow(unavailable('warning'));
    expect(() => connectTavernFrame(tavernFrame({}).window).toast('error', 'm', 't', {})).toThrow(unavailable('toastr'));
  });
});

describe('Tavern frame HTTP', () => {
  function httpFrame(response: unknown = jsonResponse({ ok: 1 })) {
    const context: HostRecord = {};
    context.getRequestHeaders = vi.fn(function (this: unknown) {
      return this === context ? { 'X-CSRF-Token': 'token' } : {};
    });
    const { window } = tavernFrame(context);
    const fetch = vi.fn(async function (this: unknown, _path: string, _init: RequestInit) {
      if (this !== window) throw new Error('fetch called with the wrong this');
      return response;
    });
    Object.assign(window, { fetch });
    return { window, fetch, context, frame: connectTavernFrame(window) };
  }

  it.each([
    ['fetchCharacter', '/api/characters/get', { avatar_url: 'a.png' }],
    ['fetchSettings', '/api/settings/get', {}],
    ['fetchWorldbook', '/api/worldinfo/get', { name: 'book' }],
  ] as const)('%s posts to %s through the fetch of a frame that is the Tavern window', async (method, path, body) => {
    const { frame, fetch } = httpFrame();
    const signal = new AbortController().signal;
    const onResponse = vi.fn();
    const read = method === 'fetchCharacter'
      ? frame.fetchCharacter('a.png', { signal, onResponse })
      : method === 'fetchSettings'
        ? frame.fetchSettings({ signal, onResponse })
        : frame.fetchWorldbook('book', { signal, onResponse });

    await expect(read).resolves.toEqual({ ok: 1 });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(path, {
      method: 'POST',
      headers: { 'X-CSRF-Token': 'token' },
      body: JSON.stringify(body),
      cache: 'no-cache',
      signal,
    });
    expect(onResponse).toHaveBeenCalledOnce();
  });

  /**
   * A script frame inside a Tavern page. Like TauriTavern, the page serves the
   * API from its own fetch, and the frame's fetch reaches the app shell.
   */
  function framedPage(parentOf: (page: HostRecord) => unknown = (page) => page) {
    const context: HostRecord = { getRequestHeaders: () => ({ 'X-CSRF-Token': 'token' }) };
    const sillyTavern = { getContext: () => context };
    const page: HostRecord = { SillyTavern: sillyTavern };
    page.parent = page;
    page.document = { defaultView: page };
    const pageFetch = vi.fn(async function (this: unknown, _path: string, _init: RequestInit) {
      if (this !== page) throw new Error('fetch called with the wrong this');
      return jsonResponse({ entries: {} });
    });
    page.fetch = pageFetch;
    const appShell = { ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } };
    const frameFetch = vi.fn(async () => appShell);
    const script: HostRecord = { SillyTavern: sillyTavern, fetch: frameFetch };
    script.parent = parentOf(page);
    return { page, pageFetch, frameFetch, script, frame: connectTavernFrame(script as unknown as Window) };
  }

  it('requests through the Tavern page, not the script frame', async () => {
    const { frame, pageFetch, frameFetch } = framedPage();
    const data = { extensions: {} };

    await expect(frame.fetchWorldbook('book')).resolves.toEqual({ entries: {} });
    await expect(frame.fetchCharacter('a.png')).resolves.toEqual({ entries: {} });
    await expect(frame.fetchSettings()).resolves.toEqual({ entries: {} });
    await frame.mergeCharacterAttributes('a.png', data);

    expect(pageFetch.mock.calls.map(([path]) => path)).toEqual([
      '/api/worldinfo/get', '/api/characters/get', '/api/settings/get', '/api/characters/merge-attributes',
    ]);
    expect(frameFetch).not.toHaveBeenCalled();
  });

  it('requests through the page behind a proxied parent', async () => {
    // Tavern Helper's cleanup protector answers `parent` with a Proxy of the page.
    const { frame, pageFetch, frameFetch } = framedPage((page) => {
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
    expect(pageFetch).toHaveBeenCalledOnce();
    expect(frameFetch).not.toHaveBeenCalled();
  });

  it('probes fetch on the Tavern page', () => {
    const { frame, page, script } = framedPage();

    Reflect.deleteProperty(script, 'fetch');
    expect(frame.has('fetch')).toBe(true);
    Reflect.deleteProperty(page, 'fetch');
    expect(frame.has('fetch')).toBe(false);
  });

  it('reads without a signal or observer', async () => {
    const { frame, fetch } = httpFrame();

    await expect(frame.fetchSettings()).resolves.toEqual({ ok: 1 });
    expect(fetch.mock.calls[0]?.[1]).not.toHaveProperty('signal');
  });

  it('merges character attributes after the submission hook', async () => {
    const order: string[] = [];
    const { frame, fetch } = httpFrame({ ok: true, status: 200 });
    fetch.mockImplementationOnce(async () => { order.push('fetch'); return { ok: true, status: 200 }; });
    const data = { extensions: { regex_scripts: [] } };

    await frame.mergeCharacterAttributes('a.png', data, { onSubmissionStarted: () => { order.push('submitted'); } });

    expect(order).toEqual(['submitted', 'fetch']);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/characters/merge-attributes');
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ body: JSON.stringify({ avatar: 'a.png', data }) });
    expect(fetch.mock.calls[0]?.[1]).not.toHaveProperty('signal');
  });

  it('proves a merge was not submitted when fetch is missing', async () => {
    const { window, frame } = httpFrame();
    Reflect.deleteProperty(window, 'fetch');
    const onSubmissionStarted = vi.fn();

    await expect(frame.mergeCharacterAttributes('a.png', {}, { onSubmissionStarted }))
      .rejects.toMatchObject({ reason: 'host-capability-unavailable' });
    expect(onSubmissionStarted).not.toHaveBeenCalled();
  });

  it('looks up the context and fetch per request', async () => {
    const { window, frame } = httpFrame();
    const replacement = vi.fn(async () => jsonResponse('replaced'));
    Object.assign(window, { fetch: replacement });

    await expect(frame.fetchSettings()).resolves.toBe('replaced');
    expect(replacement).toHaveBeenCalledOnce();
  });

  it('rejects reads without a context, except a Worldbook read, which throws', async () => {
    const frame = connectTavernFrame(tavernFrame(null, { fetch: vi.fn() }).window);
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
    const { window, getContext } = tavernFrame(context);
    const snapshot = snapshotTavernMemory(window);
    const preset = snapshot?.readPresetManager();

    expect(snapshot).toMatchObject({
      characterId: '1', characters: context.characters, chat: [], settings: { regex: [] },
    });
    expect(preset).toMatchObject({ status: 'present', apiId: 'openai', selectedName: 'Default' });
    if (preset?.status !== 'present') throw new Error('expected a preset');
    expect(preset.readExtensionField?.('regex_scripts')).toEqual(['regex']);
    expect(getContext).toHaveBeenCalledOnce();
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
    helper.getTavernVersion = vi.fn(function (this: unknown) { return this === helper ? '1.13.0' : 'wrong'; });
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
