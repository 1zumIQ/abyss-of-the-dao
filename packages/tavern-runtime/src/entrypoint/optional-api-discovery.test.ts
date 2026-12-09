import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const guide = readFileSync('../../docs/guides/daoyuan-workshop-api.md', 'utf8');
const section = guide.split('### Optional discovery (cancellable)')[1]!;
const example = section.split('```javascript\n')[1]!.split('\n```')[0]!;
const ready = 'global_DaoyuanWorkshopAPI_initialized';
const chat = 'chat_id_changed';

type Listener = () => unknown;

// Helper 4.12.2 (src/function/event.ts and global.ts). Its per-frame map is keyed
// by the original callback. Native once adds another callback around the wrapper.
// Each floor frame's own timers are `timers`, the clock the example waits on.
function tavern(timers: TimerPort = createVirtualTimers().port) {
  const events = new Map<string, Listener[]>();
  const emitter = {
    on(event: string, listener: Listener) {
      events.set(event, [...events.get(event) ?? [], listener]);
    },
    removeListener(event: string, listener: Listener) {
      events.set(event, (events.get(event) ?? []).filter((entry) => entry !== listener));
    },
    once(event: string, listener: Listener) {
      const once = () => {
        emitter.removeListener(event, once);
        listener();
      };
      emitter.on(event, once);
    },
    emit(event: string) { return [...events.get(event) ?? []].map((listener) => listener()); },
  };
  Object.assign(window, { SillyTavern: { getContext: () => ({ eventSource: emitter }) } });
  function floor() {
    const iframe = document.createElement('iframe');
    document.body.append(iframe);
    const frame = iframe.contentWindow!;
    const wrappers = new Map<string, Map<Listener, Listener>>();
    const remove = (event: string, listener: Listener) => {
      const listeners = wrappers.get(event);
      const wrapper = listeners?.get(listener);
      if (wrapper) {
        listeners!.delete(listener);
        emitter.removeListener(event, wrapper);
      }
    };
    const register = (event: string, listener: Listener, once = false) => {
      const listeners = wrappers.get(event) ?? new Map<Listener, Listener>();
      wrappers.set(event, listeners);
      const wrapped: Listener = listeners.get(listener) ?? (() => {
        if (!listeners.has(listener)) return emitter.removeListener(event, wrapped);
        const result = listener();
        if (once) remove(event, listener);
        return result;
      });
      listeners.set(listener, wrapped);
      emitter[once ? 'once' : 'on'](event, wrapped);
      return { stop: () => remove(event, wrapped) };
    };
    Object.assign(frame, {
      setTimeout: (callback: () => void, delayMs: number) => timers.setTimeout(callback, delayMs),
      clearTimeout: (handle: unknown) => { timers.clearTimeout(handle); },
      eventOn: register,
      eventOnce: (event: string, listener: Listener) => register(event, listener, true),
      eventRemoveListener: remove,
      waitGlobalInitialized: async (name: string) => {
        const expose = () => Object.defineProperty(frame, name, { configurable: true, get: () => Reflect.get(window, name) });
        if (Reflect.has(window, name)) { expose(); return; }
        await new Promise<void>((resolve) => register(`global_${name}_initialized`, () => { expose(); resolve(); }, true));
      },
    });
    frame.addEventListener('pagehide', () => {
      for (const [event, listeners] of wrappers) for (const listener of listeners.keys()) remove(event, listener);
      wrappers.clear();
    });
    return {
      frame, leave() { frame.dispatchEvent(new Event('pagehide')); iframe.remove(); },
    };
  }
  return { floor, emitter, count: (event: string) => events.get(event)?.length ?? 0 };
}

function mount(owner: Window) {
  const output = owner.document.createElement('output');
  output.id = 'card-images';
  output.textContent = 'Using bundled images';
  owner.document.body.append(output);
  runInNewContext(example, { window: owner, document: owner.document });
  return output;
}

beforeEach(() => { document.body.innerHTML = '<main id="chat"></main>'; });
afterEach(() => {
  Reflect.deleteProperty(window, 'SillyTavern');
  Reflect.deleteProperty(window, 'DaoyuanWorkshopAPI');
  document.body.replaceChildren();
});

describe('optional Workshop discovery example', () => {
  it('releases each absent-provider floor on expiry, chat replacement or frame removal', async () => {
    const timers = createVirtualTimers();
    const host = tavern(timers.port);
    const floors = Array.from({ length: 12 }, () => host.floor());
    for (const { frame } of floors) {
      expect(mount(frame).textContent).toBe('Using bundled images');
      // The component's init hook can run twice on the same mounted element.
      runInNewContext(example, { window: frame, document: frame.document });
    }
    expect(host.count(ready)).toBe(floors.length);
    floors.slice(0, 6).forEach((floor) => floor.leave());
    expect(host.count(ready)).toBe(6);
    expect(timers.pending()).toBe(6);
    timers.advance(3000);
    expect(host.count(ready)).toBe(0);
    expect(timers.pending()).toBe(0);
    expect(host.count(chat)).toBe(0);
    mount(host.floor().frame);
    expect(host.emitter.emit(chat)).toEqual([undefined]);
    expect(host.count(ready)).toBe(0);
    const getImages = vi.fn();
    Object.assign(window, { DaoyuanWorkshopAPI: { getImages } });
    host.emitter.emit(ready);
    expect(getImages).not.toHaveBeenCalled();
  });

  it.each(['host', 'helper'] as const)('closes the lookup/subscribe race on the %s', async (realm) => {
    const host = tavern();
    const owner = realm === 'host' ? window : host.floor().frame;
    const getImages = vi.fn(async () => ({ data: { entities: { Peach: {} } } }));
    const on = host.emitter.on.bind(host.emitter);
    host.emitter.on = (event, listener) => {
      if (event === ready) {
        Object.assign(window, { DaoyuanWorkshopAPI: { getImages } });
        host.emitter.emit(ready); // Published just before this listener is registered.
      }
      on(event, listener);
    };
    const output = mount(owner);
    await vi.waitFor(() => expect(output.textContent).toBe('Peach'));
    host.emitter.emit(ready);
    expect(getImages).toHaveBeenCalledOnce();
    expect(host.count(ready)).toBe(0);
    host.emitter.emit(chat);
    expect(output.textContent).toBe('Using bundled images');
    expect(host.count(chat)).toBe(0);
  });

  it('discards an old chat read and discovers the re-enabled provider in the new owner', async () => {
    const host = tavern();
    const first = host.floor();
    const output = mount(first.frame);
    let finish!: (result: unknown) => void;
    const old = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    Object.assign(window, { DaoyuanWorkshopAPI: { getImages: old } });
    expect(host.emitter.emit(ready)).toEqual([undefined]);
    Reflect.deleteProperty(window, 'DaoyuanWorkshopAPI');
    host.emitter.emit(chat);
    first.leave();
    finish({ data: { entities: { Old: {} } } });
    const replacement = host.floor();
    const next = mount(replacement.frame);
    const current = vi.fn(async () => ({ data: { entities: { New: {} } } }));
    Object.assign(window, { DaoyuanWorkshopAPI: { getImages: current } });
    host.emitter.emit(ready);
    await vi.waitFor(() => expect(next.textContent).toBe('New'));
    expect(output.textContent).toBe('Using bundled images');
    expect(old).toHaveBeenCalledOnce();
    expect(current).toHaveBeenCalledOnce();
    replacement.leave();
    expect(host.count(chat) + host.count(ready)).toBe(0);
  });
});
