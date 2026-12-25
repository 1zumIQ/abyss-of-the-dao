import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DAOYUAN_WORKSHOP_PUBLIC_API_KEY,
  WORKSHOP_TAVERN_BRIDGE_KEY,
  WORKSHOP_TAVERN_RUNTIME_KEY,
  type DaoyuanWorkshopRuntime,
} from '../runtime/contracts';
import { WORKSHOP_ENTRY_INDEX_STATE_EVENT } from '@daoyuan/domain/entry-index/state-event';
import {
  WindowModuleLoadError,
  importWindowModule,
  type WindowModuleOutcome,
} from '@daoyuan/embed/host/window-module';
import { createObservedTimers } from '../host-operations/__fixtures__/observed-timers';
import { registerHostLifecycle } from '../runtime/host-lifecycle';
import { resolveWorkshopTavernCharacterRefresh } from './character-refresh';
import { registerWorkshopOpenButtonEvent } from './open-button-event';

import {
  bootstrapWorkshopTavern,
  controllerUrlForBootstrap,
  runWorkshopTavernBootstrap,
} from './bootstrap';

// jsdom evaluates no modules; tests deliver the parent page's import outcome.
vi.mock('@daoyuan/embed/host/window-module', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/embed/host/window-module')>(),
  importWindowModule: vi.fn(),
}));

function settleControllerImport(outcome: WindowModuleOutcome): void {
  const [, , { onSettled }] = vi.mocked(importWindowModule).mock.calls.at(-1)!;
  onSettled(outcome);
}

vi.mock('./character-refresh', () => ({
  resolveWorkshopTavernCharacterRefresh: vi.fn(async () => async () => undefined),
}));

vi.mock('./open-button-event', () => ({
  registerWorkshopOpenButtonEvent: vi.fn(),
}));

const createBridge = vi.fn((sourceWindow: Window) => Object.freeze({ sourceWindow }));

function registration() {
  return {
    releaseId: 'release-1',
    channel: 'preview' as const,
    workshopOrigin: window.location.origin,
  };
}

function sourceWindow(): Window {
  return Object.assign(new EventTarget(), { parent: window }) as unknown as Window;
}

function ownedRuntime(): DaoyuanWorkshopRuntime {
  const open = vi.fn();
  const api = Object.freeze({
    open,
    getEntry: vi.fn(),
    getImages: vi.fn(),
  });
  return Object.freeze({
    api,
    lifecycle: Object.freeze({ owner: 'daoyuan-workshop', version: 1, registration: Object.freeze(registration()), getState: () => 'active' as const }),
    characters: Object.freeze({
      rand: vi.fn(),
      randLegacy: vi.fn(),
    }),
    registerBridge: vi.fn(),
    open,
    close: vi.fn(),
    uninstall: vi.fn(),
  });
}

function mountRuntime(runtime: DaoyuanWorkshopRuntime): void {
  registerHostLifecycle(window, { runtime, createBridge, retireBridge: vi.fn(), installSlashCommand: vi.fn() });
  (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_RUNTIME_KEY
  ] = runtime;
}

afterEach(() => {
  document.body.replaceChildren();
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_RUNTIME_KEY
  ];
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_BRIDGE_KEY
  ];
  delete (window as unknown as Record<string, unknown>)[
    DAOYUAN_WORKSHOP_PUBLIC_API_KEY
  ];
  Reflect.deleteProperty(window, Symbol.for('@daoyuan/workshop/tavern/controller-load'));
  Reflect.deleteProperty(window, Symbol.for('@daoyuan/workshop/tavern/host-lifecycle'));
  Reflect.deleteProperty(window, Symbol.for('@daoyuan/workshop/tavern/runners'));
  vi.clearAllMocks();
});

describe('Workshop Tavern bootstrap URL', () => {
  it.each([
    [
      'https://cdn.example.com/scripts/prod/latest/daoyuan-workshop.js',
      'https://cdn.example.com/scripts/prod/latest/daoyuan-workshop-controller.js',
    ],
    [
      'https://cdn.example.com/scripts/preview/latest/daoyuan-workshop.min.js',
      'https://cdn.example.com/scripts/preview/latest/daoyuan-workshop-controller.min.js',
    ],
    [
      'https://cdn.example.com/scripts/prod/releases/release-1/daoyuan-workshop.min.js',
      'https://cdn.example.com/scripts/prod/releases/release-1/daoyuan-workshop-controller.min.js',
    ],
  ])('keeps bootstrap and controller on the same channel/release', (input, expected) => {
    expect(controllerUrlForBootstrap(input)).toBe(expected);
  });

  it('rejects a non-Workshop bootstrap URL', () => {
    expect(() => controllerUrlForBootstrap(
      'https://cdn.example.com/scripts/prod/latest/other.js',
    )).toThrow('not canonical');
  });

  it('reports a rejected bootstrap promise at the entrypoint owner', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    try {
      runWorkshopTavernBootstrap({
        sourceWindow: window,
        moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
        registration: registration(),
        initializeGlobal: undefined,
      });

      await vi.waitFor(() => {
        expect(consoleError).toHaveBeenCalledWith(
          expect.stringContaining('bootstrap'),
          expect.objectContaining({ reason: 'helper-api-missing', message: 'JS-Slash-Runner initializeGlobal is unavailable' }),
        );
      });
    } finally {
      consoleError.mockRestore();
    }
  });

  it('reports one rejection once and copies its ID from each recovery notice', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let open!: () => void;
    vi.mocked(registerWorkshopOpenButtonEvent).mockImplementationOnce((_source, listener) => {
      open = listener;
      return () => undefined;
    });
    const toastError = vi.fn();
    const writeText = vi.fn(async (_report: string) => {});
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    Reflect.set(window, 'toastr', { error: toastError, success: vi.fn() });

    try {
      runWorkshopTavernBootstrap({
        sourceWindow: window,
        moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
        registration: registration(),
        initializeGlobal: undefined,
      });
      await vi.waitFor(() => expect(toastError).toHaveBeenCalledOnce());
      open();
      open();
      await vi.waitFor(() => expect(toastError).toHaveBeenCalledTimes(3));

      const bootstrapLines = consoleError.mock.calls.filter(([line]) => String(line).includes('bootstrap'));
      expect(bootstrapLines).toHaveLength(1);
      const failureId = /[0-9a-f]{32}/.exec(String(bootstrapLines[0]![0]))?.[0];
      expect(failureId).toBeDefined();
      for (const [message, , options] of toastError.mock.calls) {
        expect(String(message)).not.toContain(failureId);
        options.onclick();
      }
      expect(writeText).toHaveBeenCalledTimes(3);
      for (const [report] of writeText.mock.calls) expect(report).toContain(failureId);
    } finally {
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
      Reflect.deleteProperty(window, 'toastr');
      consoleError.mockRestore();
    }
  });
});

describe('Workshop Tavern global discovery', () => {
  it.each(['older-first', 'newer-first'] as const)(
    'keeps the newest runner bridge when overlapping refreshes finish %s', async (order) => {
      document.body.innerHTML = '<main id="chat"></main>';
      const runtime = ownedRuntime();
      mountRuntime(runtime);
      const existingBridge = Object.freeze({ source: 'resident' });
      const frames = [sourceWindow(), sourceWindow()];
      const currentRunner = () => (Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY) as { sourceWindow?: Window }).sourceWindow;
      Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, existingBridge);
      const completions: ((refresh: (avatar: string) => unknown) => void)[] = [];
      for (let index = 0; index < 2; index++) {
        vi.mocked(resolveWorkshopTavernCharacterRefresh).mockImplementationOnce(() => (
          new Promise((resolve) => { completions.push(resolve); })
        ));
      }
      const attempts = frames.map((frame) => bootstrapWorkshopTavern({
        sourceWindow: frame, moduleUrl: 'https://cdn.example.com/controller.js',
        registration: registration(), initializeGlobal: (name: string, value: unknown) => Reflect.set(window, name, value),
      }));
      const first = order === 'older-first' ? 0 : 1;
      completions[first]!(async () => undefined);
      await attempts[first];
      expect(currentRunner()).toBe(frames[first]);
      completions[1 - first]!(async () => undefined);
      await attempts[1 - first];
      expect(currentRunner()).toBe(frames[1]);
      expect(Reflect.get(window, DAOYUAN_WORKSHOP_PUBLIC_API_KEY)).toBe(runtime.api);
    },
  );

  it('preserves a bridge installed while the first native refresh load is pending', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    let finish!: (refresh: (avatar: string) => unknown) => void;
    let started!: () => void;
    const loading = new Promise<void>((resolve) => { started = resolve; });
    vi.mocked(resolveWorkshopTavernCharacterRefresh).mockImplementationOnce(() => (
      new Promise((resolve) => { finish = resolve; started(); })
    ));
    const initializeGlobal = vi.fn();
    const pending = bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(), moduleUrl: 'https://cdn.example.com/controller.js',
      registration: registration(), initializeGlobal,
    });
    await loading;
    const otherBridge = Object.freeze({ existing: true });
    Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, otherBridge);
    finish(async () => undefined);
    await expect(pending).rejects.toMatchObject({ reason: 'incomplete' });
    expect(Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY)).toBe(otherBridge);
    expect(initializeGlobal).not.toHaveBeenCalled();
    expect(importWindowModule).not.toHaveBeenCalled();
  });

  it('preserves a replacement runtime while native refresh resolution is pending', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    mountRuntime(runtime);
    let finish!: (refresh: (avatar: string) => unknown) => void;
    vi.mocked(resolveWorkshopTavernCharacterRefresh).mockImplementationOnce(() => (
      new Promise((resolve) => { finish = resolve; })
    ));
    const initializeGlobal = vi.fn();
    const pending = bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(), moduleUrl: 'https://cdn.example.com/controller.js',
      registration: registration(), initializeGlobal,
    });
    const replacement = ownedRuntime();
    mountRuntime(replacement);
    finish(async () => undefined);
    await expect(pending).rejects.toMatchObject({ reason: 'foreign' });
    expect(Reflect.get(window, WORKSHOP_TAVERN_RUNTIME_KEY)).toBe(replacement);
    expect(Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY)).toBeUndefined();
    expect(initializeGlobal).not.toHaveBeenCalled();
  });

  it('publishes the exact owned facade through initializeGlobal', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    mountRuntime(runtime);
    const initializeGlobal = vi.fn((name: string, value: unknown) => {
      (window as unknown as Record<string, unknown>)[name] = value;
    });
    const bootstrapSourceWindow = sourceWindow();
    const observedPublicApis: unknown[] = [];
    const onEntryState = () => {
      observedPublicApis.push((window as unknown as Record<string, unknown>)[
        DAOYUAN_WORKSHOP_PUBLIC_API_KEY
      ]);
    };
    window.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);

    let result: DaoyuanWorkshopRuntime;
    let repeated: DaoyuanWorkshopRuntime;
    try {
      result = await bootstrapWorkshopTavern({
        sourceWindow: bootstrapSourceWindow,
        moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
        registration: registration(),
        initializeGlobal,
      });
      repeated = await bootstrapWorkshopTavern({
        sourceWindow: bootstrapSourceWindow,
        moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
        registration: registration(),
        initializeGlobal,
      });
    } finally {
      window.removeEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);
    }

    expect(result).toBe(runtime);
    expect(repeated).toBe(runtime);
    expect(runtime.registerBridge).toHaveBeenCalledTimes(2);
    expect(initializeGlobal).toHaveBeenCalledWith(
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY,
      runtime.api,
    );
    expect(initializeGlobal).toHaveBeenCalledTimes(2);
    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBe(runtime.api);
    expect(observedPublicApis).toEqual([runtime.api]);

  });

  it('preserves a matching historical controller that cannot retire runner ownership', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const old = ownedRuntime();
    Reflect.set(window, WORKSHOP_TAVERN_RUNTIME_KEY, old);
    const residentBridge = {};
    Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, residentBridge);
    await expect(bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(), moduleUrl: 'https://cdn.example.com/controller.js',
      registration: registration(), initializeGlobal: vi.fn(),
    })).rejects.toMatchObject({ reason: 'incompatible' });
    expect(Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY)).toBe(residentBridge);
    expect(old.registerBridge).not.toHaveBeenCalled();
  });

  it('rejects a different release before changing the resident bridge or public API', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    mountRuntime(runtime);
    const residentBridge = Object.freeze({ existing: true });
    Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, residentBridge);
    Reflect.set(window, DAOYUAN_WORKSHOP_PUBLIC_API_KEY, runtime.api);
    await expect(bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(), moduleUrl: 'https://cdn.example.com/release-2/controller.js',
      registration: { ...registration(), releaseId: 'release-2' }, initializeGlobal: vi.fn(),
    })).rejects.toMatchObject({ reason: 'different-release' });
    expect(Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY)).toBe(residentBridge);
    expect(Reflect.get(window, DAOYUAN_WORKSHOP_PUBLIC_API_KEY)).toBe(runtime.api);
    expect(runtime.registerBridge).not.toHaveBeenCalled();
  });

  it('rejects an engine without required features before loading the controller', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const structuredClone = Object.getOwnPropertyDescriptor(window, 'structuredClone');
    const messageChannel = Object.getOwnPropertyDescriptor(window, 'MessageChannel');
    Reflect.deleteProperty(window, 'structuredClone');
    Reflect.deleteProperty(window, 'MessageChannel');
    try {
      await expect(bootstrapWorkshopTavern({ sourceWindow: sourceWindow(),
        moduleUrl: 'https://cdn.example.com/controller.js', registration: registration(), initializeGlobal: vi.fn(),
      })).rejects.toMatchObject({
        reason: 'browser-capabilities-missing',
        capability: 'structuredClone, MessageChannel',
      });
    } finally {
      if (structuredClone) Object.defineProperty(window, 'structuredClone', structuredClone);
      if (messageChannel) Object.defineProperty(window, 'MessageChannel', messageChannel);
    }
    expect(importWindowModule).not.toHaveBeenCalled();
    expect(Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY)).toBeUndefined();
  });

  it('preserves an orphaned historical bridge instead of starting another controller', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const bridge = Object.freeze({ oldWriterMayStillBeSettling: true });
    Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, bridge);
    await expect(bootstrapWorkshopTavern({ sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/controller.js', registration: registration(), initializeGlobal: vi.fn(),
    })).rejects.toMatchObject({ reason: 'incomplete' });
    expect(Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY)).toBe(bridge);
    expect(importWindowModule).not.toHaveBeenCalled();
  });

  it('keeps a timed-out load blocked even if its module later installs a runtime', async () => {
    const timers = createObservedTimers();
    document.body.innerHTML = '<main id="chat"></main>';
    const options = { sourceWindow: sourceWindow(), moduleUrl: 'https://cdn.example.com/controller.js',
      registration: registration(), initializeGlobal: vi.fn(), timers: timers.port,
    };
    const loading = timers.armed();
    const outcome = bootstrapWorkshopTavern(options).catch((error: unknown) => error);
    await loading;
    timers.advance(20_000);
    const failure = await outcome;
    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).toContain('did not become ready');
    const runtime = ownedRuntime();
    mountRuntime(runtime);
    await expect(bootstrapWorkshopTavern(options)).rejects.toBe(failure);
    expect(importWindowModule).toHaveBeenCalledOnce();
    expect(options.initializeGlobal).not.toHaveBeenCalled();
    expect(runtime.registerBridge).not.toHaveBeenCalled();
  });

  it.each(['module first', 'join timeout first'] as const)(
    'retains a late import after the initiating frame loses its timers (%s)', async (order) => {
      document.body.innerHTML = '<main id="chat"></main>';
      const timers = createObservedTimers();
      // The page clock can read past a deadline before the timer that marks it is delivered.
      let clockLead = 0;
      const page: TimerPort = { ...timers.port, now: () => timers.port.now() + clockLead };
      // Blink can drop every timer scheduled by the removed iframe, even on the parent window.
      const lost: TimerPort = { ...page, setTimeout: () => undefined, clearTimeout: () => undefined };
      const start = (frame: Window, frameTimers = page) => bootstrapWorkshopTavern({
        sourceWindow: frame, moduleUrl: 'https://cdn.example.com/controller.js',
        registration: registration(), initializeGlobal: vi.fn(), timers: frameTimers,
      });
      const first = sourceWindow();
      const original = start(first, lost).catch((error: unknown) => error);
      await vi.waitFor(() => expect(importWindowModule).toHaveBeenCalledOnce());
      const key = Symbol.for('@daoyuan/workshop/tavern/controller-load');
      const load: unknown = Reflect.get(window, key);
      first.dispatchEvent(new Event('pagehide'));
      timers.advance(12_000);

      const joiningFrame = sourceWindow();
      const rejected = vi.fn();
      const joined = timers.armed();
      void start(joiningFrame).catch(rejected);
      await joined;
      const install = vi.fn(ownedRuntime);
      // Deliver the import on either side of the host-clock deadline, independently of timer delivery.
      if (order === 'join timeout first') {
        timers.advance(8_000);
        await vi.waitFor(() => expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ reason: 'controller-timeout' })));
        clockLead = -1;
      } else {
        clockLead = 8_001;
      }
      settleControllerImport({
        evaluated: true,
        module: { installWorkshopTavernController: install, createWorkshopTavernOwnerBridge: createBridge },
      });
      expect(install).not.toHaveBeenCalled();
      expect(Reflect.get(window, key)).toBe(load);
      await expect(start(sourceWindow())).rejects.toMatchObject({ reason: 'controller-timeout' });
      expect(importWindowModule).toHaveBeenCalledOnce();
      await original;
    },
  );

  it('resolves once the evaluated controller has registered its runtime', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    const initializeGlobal = vi.fn((name: string, value: unknown) => Reflect.set(window, name, value));
    const started = bootstrapWorkshopTavern({ sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/controller.js', registration: registration(), initializeGlobal,
    });
    await vi.waitFor(() => expect(importWindowModule).toHaveBeenCalledOnce());
    settleControllerImport({ evaluated: true, module: {
      installWorkshopTavernController: () => { mountRuntime(runtime); return runtime; },
      createWorkshopTavernOwnerBridge: createBridge,
    } });
    await expect(started).resolves.toBe(runtime);
    expect(Reflect.get(window, DAOYUAN_WORKSHOP_PUBLIC_API_KEY)).toBe(runtime.api);
  });

  const loadError = new WindowModuleLoadError('https://cdn.example.com/controller.js');
  it.each([
    ['cannot load', { evaluated: false, error: loadError }, { reason: 'controller-load-failed', cause: loadError }],
    ['lacks this release’s entry points', { evaluated: true, module: {} }, { reason: 'incompatible' }],
  ] as const)('fails the controller step at once when the module %s', async (_case, outcome, failure) => {
    const timers = createVirtualTimers();
    document.body.innerHTML = '<main id="chat"></main>';
    const initializeGlobal = vi.fn();
    const started = bootstrapWorkshopTavern({ sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/controller.js', registration: registration(), initializeGlobal,
      timers: timers.port,
    }).catch((error: unknown) => error);
    await vi.waitFor(() => expect(importWindowModule).toHaveBeenCalledOnce());
    settleControllerImport(outcome);
    // No time passes: the failure does not wait for the ready deadline.
    await expect(started).resolves.toMatchObject(failure);
    expect(timers.pending()).toBe(0);
    expect(initializeGlobal).not.toHaveBeenCalled();
    expect(Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY)).toBeUndefined();
  });

  it('fails with the host refusal when the controller script cannot be inserted', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const refusal = new DOMException('The operation would yield an incorrect node tree.', 'HierarchyRequestError');
    vi.mocked(importWindowModule).mockImplementationOnce(() => { throw refusal; });
    await expect(bootstrapWorkshopTavern({ sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/controller.js', registration: registration(), initializeGlobal: vi.fn(),
    })).rejects.toBe(refusal);
  });

  it('rejects a missing publisher before creating host side effects', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    mountRuntime(runtime);

    await expect(bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
      registration: registration(),
      initializeGlobal: undefined,
    })).rejects.toThrow('initializeGlobal');

    expect(createBridge).not.toHaveBeenCalled();
    expect(runtime.registerBridge).not.toHaveBeenCalled();
    expect((window as unknown as Record<string, unknown>)[
      WORKSHOP_TAVERN_BRIDGE_KEY
    ]).toBeUndefined();
  });

  it('rejects a foreign public name before registering the bridge', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    const foreignApi = Object.freeze({ open: vi.fn() });
    mountRuntime(runtime);
    (window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ] = foreignApi;
    const initializeGlobal = vi.fn();

    await expect(bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
      registration: registration(),
      initializeGlobal,
    })).rejects.toMatchObject({ reason: 'foreign' });

    expect(createBridge).not.toHaveBeenCalled();
    expect(runtime.registerBridge).not.toHaveBeenCalled();
    expect(initializeGlobal).not.toHaveBeenCalled();
    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBe(foreignApi);
  });

  it('removes only a failed first publication exact value', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    mountRuntime(runtime);
    const publicationError = new TypeError('publisher failed');
    const initializeGlobal = vi.fn((name: string, value: unknown) => {
      (window as unknown as Record<string, unknown>)[name] = value;
      throw publicationError;
    });
    const onEntryState = vi.fn();
    window.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);

    try {
      await expect(bootstrapWorkshopTavern({
        sourceWindow: sourceWindow(),
        moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
        registration: registration(),
        initializeGlobal,
      })).rejects.toBe(publicationError);
    } finally {
      window.removeEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);
    }

    expect((window as unknown as Record<string, unknown>)[
      WORKSHOP_TAVERN_RUNTIME_KEY
    ]).toBe(runtime);
    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBeUndefined();
    expect(onEntryState).not.toHaveBeenCalled();
  });

  it('does not remove a foreign replacement after publisher failure', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    const foreignApi = Object.freeze({ open: vi.fn() });
    mountRuntime(runtime);
    const publicationError = new TypeError('publisher failed');
    const initializeGlobal = vi.fn((name: string) => {
      (window as unknown as Record<string, unknown>)[name] = foreignApi;
      throw publicationError;
    });

    await expect(bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
      registration: registration(),
      initializeGlobal,
    })).rejects.toBe(publicationError);

    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBe(foreignApi);
  });
});
