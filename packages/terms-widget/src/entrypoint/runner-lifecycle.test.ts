import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostEventListener } from '@daoyuan/tavern-runtime/host-operations';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { loadTermWidget } from './loader-core';
import type { TavernBridge } from './runtime';

const runtimeUrl = 'https://cdn.example.org/daoyuan-term-widget.runtime.js';
const eventTypes = { MESSAGE_EDITED: 'message_edited' };
const index = {
  schemaVersion: 2,
  sourceVersion: 'v55',
  generatedAt: '2026-07-06T00:00:00.000Z',
  appOrigin: 'https://daoyuan.mayuworld.com',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  records: [{
    id: 'lore:snow', kind: 'lore', title: 'Snow', terms: ['Snow'], summary: 'Winter',
    embedHref: 'https://daoyuan.mayuworld.com/embed/v55/lore/snow', href: 'https://daoyuan.mayuworld.com/v55/lore/snow', priority: 1,
  }],
};
const indexResponse = () => Response.json(index);

function events() {
  const listeners = new Set<HostEventListener>();
  return {
    on: vi.fn((_event: string, listener: HostEventListener) => { listeners.add(listener); }),
    removeListener: vi.fn((_event: string, listener: HostEventListener) => { listeners.delete(listener); }),
    emit: () => { for (const listener of listeners) listener(1); },
    listeners,
  };
}

function runner(scriptId: string, bridge?: TavernBridge, timers?: TimerPort) {
  const frame = document.createElement('iframe');
  frame.name = scriptId;
  document.body.append(frame);
  const sourceWindow = frame.contentWindow!;
  Object.assign(sourceWindow, bridge);
  const installed = loadTermWidget({ sourceWindow, runtimeUrl, timers });
  return {
    installed,
    hide(persisted = false) {
      sourceWindow.dispatchEvent(new PageTransitionEvent('pagehide', { persisted }));
      if (!persisted) frame.remove();
    },
    show() { sourceWindow.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); },
  };
}

describe('default Wiki widget runner ownership', () => {
  beforeEach(async () => {
    document.body.innerHTML = '<main id="chat"><div class="mes" mesid="0"><div class="mes_text">Snow</div></div><div class="mes" mesid="1"><div class="mes_text">Snow</div></div></main>';
    vi.stubGlobal('fetch', vi.fn(async () => indexResponse()));
    await import('./runtime');
  });
  afterEach(() => {
    window.DaoYuanTermWidget.uninstall();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('gives an older runtime its runner bridge if it replaces the current window API', async () => {
    const instance = { id: 'legacy', refresh: vi.fn(), uninstall: vi.fn() };
    vi.stubGlobal('DaoYuanTermWidget', {
      ...window.DaoYuanTermWidget,
      autoInstall: async () => instance,
    });
    const legacy = runner('legacy', { tavern_events: eventTypes });
    expect((await legacy.installed).instance).toBe(instance);
    expect(Reflect.get(window, '__DaoYuanTermWidgetTavernBridge__')).toMatchObject({ tavern_events: eventTypes });
    legacy.hide();
    expect(instance.uninstall).toHaveBeenCalledOnce();
    expect(Reflect.get(window, '__DaoYuanTermWidgetTavernBridge__')).toBeUndefined();
  });

  it.each(['global', 'character'] as const)('keeps the same highlights and native event subscription across a %s runner reload', async (removed) => {
    const source = events();
    const chat = [{ is_user: false }, { is_user: true }];
    vi.stubGlobal('SillyTavern', { getContext: () => ({ eventSource: source, event_types: eventTypes, chat }) });
    const runners = { global: runner('global'), character: runner('character') };
    const [first, second] = await Promise.all([runners.global.installed, runners.character.installed]);
    expect(first.instance?.id).toBe(second.instance?.id);
    const term = document.querySelector('dao-term');
    expect(document.querySelectorAll('dao-term')).toHaveLength(1);

    runners[removed].hide();
    const replacement = runner(removed);
    await replacement.installed;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(document.querySelector('dao-term')).toBe(term);
    expect(source.on).toHaveBeenCalledTimes(1);
    chat[1].is_user = false;
    source.emit();
    await vi.waitFor(() => expect(document.querySelectorAll('dao-term')).toHaveLength(2));

    runners[removed === 'global' ? 'character' : 'global'].hide();
    replacement.hide();
    expect(source.listeners.size).toBe(0);
    document.querySelector('.mes_text')!.append(' Snow');
    await Promise.resolve();
    expect(document.querySelector('dao-term')).toBeNull();
  });

  it.each(['direct', 'loader'] as const)('releases only the calling owner when the %s handle uninstalls in a mixed installation', async (first) => {
    const direct = await window.DaoYuanTermWidget.autoInstall();
    const { instance: loader } = await runner('character').installed;
    const handles = { direct: direct!, loader: loader! };
    handles[first].uninstall();
    expect(document.querySelector('dao-term')).not.toBeNull();
    handles[first === 'direct' ? 'loader' : 'direct'].uninstall();
    expect(document.querySelector('dao-term')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('hands an outstanding index read to the surviving runner across runtime re-evaluation', async () => {
    let respond!: (response: Response) => void;
    const fetchIndex = vi.fn(() => new Promise<Response>((resolve) => { respond = resolve; }));
    vi.stubGlobal('fetch', fetchIndex);
    const first = runner('global');
    vi.resetModules();
    await import('./runtime');
    const second = runner('character');
    await vi.waitFor(() => expect(fetchIndex).toHaveBeenCalledOnce());
    first.hide();
    respond(indexResponse());

    expect((await first.installed).instance).toBeUndefined();
    expect((await second.installed).instance).toBeDefined();
    expect(document.querySelector('dao-term')?.textContent).toBe('Snow');
    second.hide();
    expect(document.querySelector('dao-term')).toBeNull();
  });

  it('aborts the index read and releases the deadline when the last waiter leaves', async () => {
    const clock = createVirtualTimers();
    const fetchIndex = vi.fn((_url: unknown, _options: RequestInit) => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetchIndex);
    const only = runner('global', undefined, clock.port);
    await vi.waitFor(() => expect(fetchIndex).toHaveBeenCalledOnce());
    expect(clock.pending()).toBe(1);
    only.hide();
    expect(fetchIndex.mock.calls[0][1].signal?.aborted).toBe(true);
    expect((await only.installed).instance).toBeUndefined();
    expect(clock.pending()).toBe(0);
  });

  it('detaches the exact Helper 4.12 callback and reads subsequent edits through the surviving runner', async () => {
    const makeRunner = (id: string) => {
      const source = events();
      let hidden = true;
      const instance = runner(id, {
        tavern_events: eventTypes,
        eventOn(event, listener) { source.on(event, listener); return { stop: () => {} }; },
        eventRemoveListener: source.removeListener,
        getChatMessages: (id) => [{ role: 'assistant', is_hidden: id === 1 && hidden }],
      });
      return { ...instance, source, unhide: () => { hidden = false; } };
    };
    const first = makeRunner('global');
    const second = makeRunner('character');
    await Promise.all([first.installed, second.installed]);
    const registered = first.source.on.mock.calls[0][1];
    first.hide();
    expect(first.source.removeListener).toHaveBeenCalledWith(eventTypes.MESSAGE_EDITED, registered);
    expect(second.source.listeners.size).toBe(1);
    second.unhide();
    registered(1);
    await Promise.resolve();
    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
    second.source.emit();
    await vi.waitFor(() => expect(document.querySelectorAll('dao-term')).toHaveLength(2));
    second.hide();
    expect(second.source.listeners.size).toBe(0);
  });

  it('reacquires a suspended document exactly once and treats a final pagehide as permanent', async () => {
    const first = runner('global');
    await first.installed;
    first.hide(true);
    expect(document.querySelector('dao-term')).toBeNull();
    first.show();
    first.show();
    await vi.waitFor(() => expect(document.querySelector('dao-term')).not.toBeNull());
    first.hide();
    first.show();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(document.querySelector('dao-term')).toBeNull();
  });
});
