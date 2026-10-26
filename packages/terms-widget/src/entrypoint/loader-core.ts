import { injectWindowModule } from '@daoyuan/ui/embed/window-module';
import {
  createTavernBridgeFromWindow,
  findAccessibleParentTavernWindow,
  installTavernBridge,
} from '../adapters/silly-tavern/tavern-window-bridge';
import type { TavernBridge } from '../adapters/silly-tavern/scan-eligibility';
import type {
  DaoYuanTermWidgetApi,
  WidgetInstance,
} from './runtime';

const DEFAULT_RUNTIME_READY_TIMEOUT_MS = 20_000;
const RUNTIME_READY_POLL_INTERVAL_MS = 50;

export type TermWidgetLoaderTarget = 'current-window' | 'parent-tavern';
export type TermWidgetRuntimeLoadMode = 'existing' | 'dynamic-import' | 'parent-injection';

export type TermWidgetLoaderEvent =
  | {
    type: 'target-resolved';
    target: TermWidgetLoaderTarget;
    targetWindow: Window;
  }
  | {
    type: 'bridge-installed';
    keys: string[];
  }
  | {
    type: 'runtime-load-started';
    mode: TermWidgetRuntimeLoadMode;
    runtimeUrl: string;
  }
  | {
    type: 'runtime-ready';
    mode: TermWidgetRuntimeLoadMode;
  }
  | {
    type: 'install-started';
  }
  | {
    type: 'install-failed';
    /** Why `autoInstall()` resolved without an instance; older runtimes never report it. */
    error: unknown;
  }
  | {
    type: 'install-completed';
    instance: WidgetInstance | undefined;
  };

export type TermWidgetLoaderObserver = (event: TermWidgetLoaderEvent) => void;

type TermWidgetLoaderResult = {
  target: TermWidgetLoaderTarget;
  targetWindow: Window;
  bridgeKeys: string[];
  runtimeMode: TermWidgetRuntimeLoadMode;
  instance: WidgetInstance | undefined;
};

type RuntimeModule = {
  autoInstall?: DaoYuanTermWidgetApi['autoInstall'];
};

type SourceWindowLifecycle = {
  adopt(instance: WidgetInstance | undefined): WidgetInstance | undefined;
  release(): void;
};

export type TermWidgetLoaderDependencies = {
  findParentWindow(sourceWindow: Window): Window | undefined;
  createBridge(sourceWindow: Window): TavernBridge | undefined;
  installBridge(targetWindow: Window, bridge: TavernBridge | undefined): void;
  importRuntime(runtimeUrl: string): Promise<RuntimeModule>;
  injectRuntime(targetWindow: Window, source: string): Promise<void>;
  waitForRuntimeApi(targetWindow: Window, timeoutMs: number): Promise<DaoYuanTermWidgetApi>;
};

type LoadTermWidgetOptions = {
  sourceWindow: Window;
  runtimeUrl: string;
  observer?: TermWidgetLoaderObserver;
  runtimeReadyTimeoutMs?: number;
  dependencies?: Partial<TermWidgetLoaderDependencies>;
};

const defaultDependencies: TermWidgetLoaderDependencies = {
  findParentWindow: findAccessibleParentTavernWindow,
  createBridge: createTavernBridgeFromWindow,
  installBridge: installTavernBridge,
  importRuntime: async (runtimeUrl) => (
    import(/* webpackIgnore: true */ runtimeUrl) as Promise<RuntimeModule>
  ),
  injectRuntime: (targetWindow, source) => injectWindowModule(targetWindow, source, {
    daoyuanTermWidgetRuntime: '',
  }),
  waitForRuntimeApi,
};

export async function loadTermWidget({
  sourceWindow,
  runtimeUrl,
  observer,
  runtimeReadyTimeoutMs = DEFAULT_RUNTIME_READY_TIMEOUT_MS,
  dependencies: dependencyOverrides,
}: LoadTermWidgetOptions): Promise<TermWidgetLoaderResult> {
  const dependencies = {
    ...defaultDependencies,
    ...dependencyOverrides,
  };
  const parentWindow = dependencies.findParentWindow(sourceWindow);
  const targetWindow = parentWindow ?? sourceWindow;
  const target: TermWidgetLoaderTarget = parentWindow ? 'parent-tavern' : 'current-window';
  notify(observer, {
    type: 'target-resolved',
    target,
    targetWindow,
  });

  const bridge = parentWindow ? dependencies.createBridge(sourceWindow) : undefined;
  const bridgeKeys = bridge ? Object.keys(bridge) : [];
  if (parentWindow) {
    dependencies.installBridge(parentWindow, bridge);
  }
  notify(observer, {
    type: 'bridge-installed',
    keys: bridgeKeys,
  });

  const existingApi = runtimeApiFrom(targetWindow);
  let runtimeMode: TermWidgetRuntimeLoadMode;
  let runtimeApi: DaoYuanTermWidgetApi;

  if (existingApi) {
    runtimeMode = 'existing';
    notify(observer, {
      type: 'runtime-load-started',
      mode: runtimeMode,
      runtimeUrl,
    });
    runtimeApi = existingApi;
  } else if (parentWindow) {
    runtimeMode = 'parent-injection';
    notify(observer, {
      type: 'runtime-load-started',
      mode: runtimeMode,
      runtimeUrl,
    });
    await dependencies.injectRuntime(parentWindow, `
      import ${JSON.stringify(runtimeUrl)};
    `);
    runtimeApi = await dependencies.waitForRuntimeApi(parentWindow, runtimeReadyTimeoutMs);
  } else {
    runtimeMode = 'dynamic-import';
    notify(observer, {
      type: 'runtime-load-started',
      mode: runtimeMode,
      runtimeUrl,
    });
    const runtime = await dependencies.importRuntime(runtimeUrl);
    const importedAutoInstall = runtime.autoInstall;
    const api = runtimeApiFrom(sourceWindow);
    if (!importedAutoInstall && !api) {
      throw new Error('DaoYuan Term Widget runtime did not expose autoInstall().');
    }
    runtimeApi = api ?? runtimeApiForAutoInstall(importedAutoInstall!);
  }

  notify(observer, {
    type: 'runtime-ready',
    mode: runtimeMode,
  });
  const sourceLifecycle = createSourceWindowLifecycle(sourceWindow);
  let instance: WidgetInstance | undefined;
  try {
    notify(observer, { type: 'install-started' });
    instance = sourceLifecycle.adopt(await runtimeApi.autoInstall(observer ? {
      onInstallFailure: (error) => notify(observer, { type: 'install-failed', error }),
    } : undefined));
  } catch (error) {
    sourceLifecycle.release();
    throw error;
  }
  notify(observer, {
    type: 'install-completed',
    instance,
  });

  return {
    target,
    targetWindow,
    bridgeKeys,
    runtimeMode,
    instance,
  };
}

function createSourceWindowLifecycle(sourceWindow: Window): SourceWindowLifecycle {
  let ended = false;
  let listening = true;
  let ownedInstance: WidgetInstance | undefined;

  const handlePageHide = (): void => {
    ended = true;
    listening = false;
    ownedInstance?.uninstall();
    ownedInstance = undefined;
  };
  const removeListener = (): void => {
    if (!listening) {
      return;
    }
    listening = false;
    sourceWindow.removeEventListener('pagehide', handlePageHide);
  };

  sourceWindow.addEventListener('pagehide', handlePageHide, { once: true });

  return {
    adopt(instance) {
      if (!instance) {
        removeListener();
        return undefined;
      }
      if (ended) {
        instance.uninstall();
        return undefined;
      }
      ownedInstance = instance;
      return instance;
    },
    release() {
      ownedInstance = undefined;
      removeListener();
    },
  };
}

async function waitForRuntimeApi(
  targetWindow: Window,
  timeoutMs: number,
): Promise<DaoYuanTermWidgetApi> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const api = runtimeApiFrom(targetWindow);
    if (api) {
      return api;
    }
    await new Promise((resolve) => setTimeout(resolve, RUNTIME_READY_POLL_INTERVAL_MS));
  }
  throw new Error(`DaoYuan Term Widget runtime was not ready within ${timeoutMs}ms.`);
}

function runtimeApiFrom(targetWindow: Window): DaoYuanTermWidgetApi | undefined {
  const api = targetWindow.DaoYuanTermWidget;
  return typeof api?.autoInstall === 'function' ? api : undefined;
}

function runtimeApiForAutoInstall(
  autoInstall: DaoYuanTermWidgetApi['autoInstall'],
): DaoYuanTermWidgetApi {
  return {
    autoInstall,
    install: async () => {
      throw new Error('The imported runtime module did not expose install().');
    },
    uninstall: () => undefined,
  };
}

function notify(observer: TermWidgetLoaderObserver | undefined, event: TermWidgetLoaderEvent): void {
  if (!observer) {
    return;
  }
  try {
    observer(event);
  } catch (error) {
    console.warn('[daoyuan-term-widget] Loader observer failed.', error);
  }
}
