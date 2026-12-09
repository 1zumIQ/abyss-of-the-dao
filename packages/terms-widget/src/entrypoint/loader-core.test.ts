// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';
import { WindowModuleLoadError } from '@daoyuan/embed/host/window-module';
import type { TavernBridge } from '../adapters/silly-tavern/tavern-window-bridge';
import {
  loadTermWidget,
  type TermWidgetLoaderDependencies,
  type TermWidgetLoaderEvent,
} from './loader-core';
import type { DaoYuanTermWidgetApi, WidgetInstance } from './runtime';

const runtimeUrl = 'https://cdn.example.com/scripts/preview/latest/daoyuan-term-widget.runtime.min.js';

function windowTarget(properties: Partial<Window> = {}): Window {
  return Object.assign(new EventTarget(), properties) as unknown as Window;
}

function widgetInstance(id = 'dao-instance'): WidgetInstance {
  return {
    id,
    refresh: vi.fn(),
    uninstall: vi.fn(),
  };
}

function widgetApi(instance: WidgetInstance): DaoYuanTermWidgetApi {
  return {
    install: async () => instance,
    autoInstall: vi.fn(async () => instance),
    uninstall: () => undefined,
  };
}

function dependencies(
  overrides: Partial<TermWidgetLoaderDependencies>,
): TermWidgetLoaderDependencies {
  return {
    findParentWindow: () => undefined,
    createBridge: () => undefined,
    installBridge: () => undefined,
    importRuntime: async () => ({}),
    injectRuntime: async () => undefined,
    waitForRuntimeApi: async () => {
      throw new Error('runtime unavailable');
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

/** Overrides that inject into a Tavern parent and keep the real runtime wait. */
function parentInjection(parentWindow: Window): Partial<TermWidgetLoaderDependencies> {
  return {
    findParentWindow: () => parentWindow,
    createBridge: () => undefined,
    installBridge: () => undefined,
    injectRuntime: async () => undefined,
  };
}

describe('loadTermWidget', () => {
  it('imports and installs the runtime in the current window when no Tavern parent exists', async () => {
    const instance = widgetInstance();
    const autoInstall = vi.fn(async () => instance);
    const sourceWindow = windowTarget();
    const events: TermWidgetLoaderEvent[] = [];
    const importRuntime = vi.fn(async () => ({ autoInstall }));

    const result = await loadTermWidget({
      sourceWindow,
      runtimeUrl,
      observer: (event) => events.push(event),
      dependencies: dependencies({ importRuntime }),
    });

    expect(importRuntime).toHaveBeenCalledWith(runtimeUrl);
    expect(result).toMatchObject({
      target: 'current-window',
      bridgeKeys: [],
      runtimeMode: 'dynamic-import',
      instance,
    });
    expect(events.map((event) => event.type)).toEqual([
      'target-resolved',
      'bridge-installed',
      'runtime-load-started',
      'runtime-ready',
      'install-started',
      'install-completed',
    ]);
  });

  it('injects and installs on the real Tavern document behind Helper’s parent proxy', async () => {
    const instance = widgetInstance('parent-instance');
    const api = widgetApi(instance);
    const bridge: TavernBridge = {
      eventOn: vi.fn(),
      tavern_events: { CHARACTER_MESSAGE_RENDERED: 'character_message_rendered' },
    };
    const sourceWindow = windowTarget();
    const parentWindow = windowTarget();
    const helperParent = windowTarget({ document: { defaultView: parentWindow } as Document });
    const installBridge = vi.fn();
    const injectRuntime: TermWidgetLoaderDependencies['injectRuntime'] = async (target) => {
      target.DaoYuanTermWidget = api;
    };
    const waitForRuntimeApi = vi.fn(async () => api);

    const result = await loadTermWidget({
      sourceWindow,
      runtimeUrl,
      dependencies: dependencies({
        findParentWindow: () => helperParent,
        createBridge: () => bridge,
        installBridge,
        injectRuntime,
        waitForRuntimeApi,
      }),
    });

    expect(installBridge).toHaveBeenCalledWith(parentWindow, bridge);
    expect(parentWindow.DaoYuanTermWidget).toBe(api);
    expect(result).toMatchObject({
      target: 'parent-tavern',
      targetWindow: parentWindow,
      bridgeKeys: ['eventOn', 'tavern_events'],
      runtimeMode: 'parent-injection',
      instance,
    });
  });

  it('reuses an existing parent runtime without injecting a second module', async () => {
    const instance = widgetInstance('existing-instance');
    const api = widgetApi(instance);
    const sourceWindow = windowTarget();
    const parentWindow = windowTarget({ DaoYuanTermWidget: api });
    const injectRuntime = vi.fn(async () => undefined);

    const result = await loadTermWidget({
      sourceWindow,
      runtimeUrl,
      dependencies: dependencies({
        findParentWindow: () => parentWindow,
        injectRuntime,
      }),
    });

    expect(injectRuntime).not.toHaveBeenCalled();
    expect(result.instance).toBe(instance);
    expect(result.runtimeMode).toBe('existing');
  });

  it('uninstalls the parent instance once when the source script window ends', async () => {
    const instance = widgetInstance('parent-instance');
    const api = widgetApi(instance);
    const sourceWindow = windowTarget();
    const parentWindow = windowTarget({ DaoYuanTermWidget: api });

    await loadTermWidget({
      sourceWindow,
      runtimeUrl,
      dependencies: dependencies({
        findParentWindow: () => parentWindow,
      }),
    });

    sourceWindow.dispatchEvent(new Event('pagehide'));
    sourceWindow.dispatchEvent(new Event('pagehide'));

    expect(instance.uninstall).toHaveBeenCalledOnce();
  });

  it('uninstalls a late instance before returning when the source ends during installation', async () => {
    const instance = widgetInstance('late-instance');
    let completeInstall: ((instance: WidgetInstance) => void) | undefined;
    const autoInstall = vi.fn(() => new Promise<WidgetInstance>((resolve) => {
      completeInstall = resolve;
    }));
    const sourceWindow = windowTarget();
    const loading = loadTermWidget({
      sourceWindow,
      runtimeUrl,
      dependencies: dependencies({
        importRuntime: vi.fn(async () => ({ autoInstall })),
      }),
    });

    await vi.waitFor(() => {
      expect(autoInstall).toHaveBeenCalledOnce();
    });
    sourceWindow.dispatchEvent(new Event('pagehide'));
    completeInstall?.(instance);

    await expect(loading).resolves.toMatchObject({ instance: undefined });
    expect(instance.uninstall).toHaveBeenCalledOnce();
  });

  it('reports why the runtime resolved without an instance', async () => {
    const failure = new Error('term index unavailable');
    const autoInstall: DaoYuanTermWidgetApi['autoInstall'] = vi.fn(async (options) => {
      options?.onInstallFailure?.(failure);
      return undefined;
    });
    const events: TermWidgetLoaderEvent[] = [];

    const result = await loadTermWidget({
      sourceWindow: windowTarget(),
      runtimeUrl,
      observer: (event) => events.push(event),
      dependencies: dependencies({ importRuntime: vi.fn(async () => ({ autoInstall })) }),
    });

    expect(result.instance).toBeUndefined();
    expect(events.slice(-2)).toEqual([
      { type: 'install-failed', error: failure },
      { type: 'install-completed', instance: undefined },
    ]);
  });

  it('propagates installation failures to the loader caller', async () => {
    // Each failure prints its traced report line.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new Error('install failed');

    await expect(loadTermWidget({
      sourceWindow: windowTarget(),
      runtimeUrl,
      dependencies: dependencies({
        importRuntime: vi.fn(async () => ({
          autoInstall: vi.fn(async () => {
            throw failure;
          }),
        })),
      }),
    })).rejects.toBe(failure);

  });

  it('stops waiting for the injected runtime when the source window ends', async () => {
    vi.useFakeTimers();
    const sourceWindow = windowTarget();
    const loading = loadTermWidget({
      sourceWindow,
      runtimeUrl,
      dependencies: parentInjection(windowTarget()),
    });
    const rejection = expect(loading).rejects.toMatchObject({ ending: 'disposed' });

    await vi.advanceTimersByTimeAsync(1_000);
    sourceWindow.dispatchEvent(new Event('pagehide'));

    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['evaluates without registering its API', async () => undefined],
    ['never reports evaluation', () => new Promise<void>(() => undefined)],
  ])('fails when the injected runtime %s in time', async (_case, injectRuntime) => {
    vi.useFakeTimers();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const loading = loadTermWidget({
      sourceWindow: windowTarget(),
      runtimeUrl,
      dependencies: { ...parentInjection(windowTarget()), injectRuntime },
    });
    const rejection = expect(loading).rejects.toMatchObject({ cause: expect.objectContaining({ reason: 'host-operation-timeout' }) });

    await vi.advanceTimersByTimeAsync(20_000);

    await rejection;
    expect(vi.getTimerCount()).toBe(0);
    // Production loaders print the failure ID the controller's report carries.
    expect(errors).toHaveBeenCalledWith(expect.stringMatching(/term widget loader failed \[trace=[0-9a-f]{32}\]/u), expect.anything());
  });

  it('fails at once with the load error when the injected runtime cannot load', async () => {
    // Each failure prints its traced report line.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.useFakeTimers();
    const failure = new WindowModuleLoadError(runtimeUrl);
    const events: TermWidgetLoaderEvent[] = [];

    // No timer advances: the failure does not wait for the registration deadline.
    await expect(loadTermWidget({
      sourceWindow: windowTarget(),
      runtimeUrl,
      observer: (event) => events.push(event),
      dependencies: { ...parentInjection(windowTarget()), injectRuntime: () => Promise.reject(failure) },
    })).rejects.toBe(failure);
    expect(events.map((event) => event.type)).not.toContain('runtime-ready');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports the runtime ready only once its API registers after evaluation', async () => {
    vi.useFakeTimers();
    const instance = widgetInstance('late-registration');
    const parentWindow = windowTarget();
    const events: TermWidgetLoaderEvent[] = [];
    const loading = loadTermWidget({
      sourceWindow: windowTarget(),
      runtimeUrl,
      observer: (event) => events.push(event),
      dependencies: parentInjection(parentWindow),
    });

    await vi.advanceTimersByTimeAsync(200);
    expect(events.map((event) => event.type)).not.toContain('runtime-ready');
    parentWindow.DaoYuanTermWidget = widgetApi(instance);
    await vi.advanceTimersByTimeAsync(100);

    await expect(loading).resolves.toMatchObject({ runtimeMode: 'parent-injection', instance });
  });
});
