import { describe, expect, it, vi } from 'vitest';
import type { TavernBridge } from '../adapters/silly-tavern/scan-eligibility';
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

function widgetApi(instance: WidgetInstance | undefined): DaoYuanTermWidgetApi {
  return {
    install: vi.fn(async () => {
      if (!instance) {
        throw new Error('missing instance');
      }
      return instance;
    }),
    autoInstall: vi.fn(async () => instance),
    uninstall: vi.fn(),
  };
}

function dependencies(
  overrides: Partial<TermWidgetLoaderDependencies>,
): TermWidgetLoaderDependencies {
  return {
    findParentWindow: () => undefined,
    createBridge: () => undefined,
    installBridge: vi.fn(),
    importRuntime: vi.fn(async () => ({})),
    injectRuntime: vi.fn(async () => undefined),
    waitForRuntimeApi: vi.fn(async () => {
      throw new Error('runtime unavailable');
    }),
    ...overrides,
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
    expect(autoInstall).toHaveBeenCalledOnce();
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

  it('injects the runtime into the Tavern parent and installs through the parent API', async () => {
    const instance = widgetInstance('parent-instance');
    const api = widgetApi(instance);
    const bridge: TavernBridge = {
      eventOn: vi.fn(),
      tavern_events: { CHARACTER_MESSAGE_RENDERED: 'character_message_rendered' },
    };
    const sourceWindow = windowTarget();
    const parentWindow = windowTarget();
    const installBridge = vi.fn();
    const injectRuntime = vi.fn<TermWidgetLoaderDependencies['injectRuntime']>(async () => undefined);
    const waitForRuntimeApi = vi.fn(async () => api);

    const result = await loadTermWidget({
      sourceWindow,
      runtimeUrl,
      dependencies: dependencies({
        findParentWindow: () => parentWindow,
        createBridge: () => bridge,
        installBridge,
        injectRuntime,
        waitForRuntimeApi,
      }),
    });

    expect(installBridge).toHaveBeenCalledWith(parentWindow, bridge);
    expect(injectRuntime).toHaveBeenCalledWith(
      parentWindow,
      expect.stringContaining(`import ${JSON.stringify(runtimeUrl)}`),
    );
    expect(injectRuntime.mock.calls[0]?.[1]).not.toContain('autoInstall');
    expect(waitForRuntimeApi).toHaveBeenCalledWith(parentWindow, 20_000);
    expect(api.autoInstall).toHaveBeenCalledOnce();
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
    expect(api.autoInstall).toHaveBeenCalledOnce();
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

  it('releases the source lifecycle listener when installation fails', async () => {
    const sourceWindow = windowTarget();
    const addEventListener = vi.spyOn(sourceWindow, 'addEventListener');
    const removeEventListener = vi.spyOn(sourceWindow, 'removeEventListener');
    const failure = new Error('install failed');

    await expect(loadTermWidget({
      sourceWindow,
      runtimeUrl,
      dependencies: dependencies({
        importRuntime: vi.fn(async () => ({
          autoInstall: vi.fn(async () => {
            throw failure;
          }),
        })),
      }),
    })).rejects.toBe(failure);

    const pageHideListener = addEventListener.mock.calls
      .find(([type]) => type === 'pagehide')?.[1];

    expect(pageHideListener).toEqual(expect.any(Function));
    expect(addEventListener).toHaveBeenCalledWith('pagehide', pageHideListener, { once: true });
    expect(removeEventListener).toHaveBeenCalledWith('pagehide', pageHideListener);
  });
});
