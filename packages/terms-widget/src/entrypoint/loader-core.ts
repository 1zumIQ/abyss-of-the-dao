import {
  createHostOperationScope,
  createSurfaceFailureReporter,
  readHostFailure,
  snapshotTavernHelperGlobals,
  waitForHostState,
  type HostOperationScope,
} from '@daoyuan/tavern-runtime/host-operations';
import { findAccessibleParentWindow, isTavernChatWindow } from '@daoyuan/embed/host/parent-window';
import { importWindowModule } from '@daoyuan/embed/host/window-module';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import {
  DEFAULT_OWNER_KEY,
  clearInstalledTavernBridge,
  installTavernBridge,
  type TavernBridge,
} from '../adapters/silly-tavern/tavern-window-bridge';
import type {
  AutoInstallOptions,
  DaoYuanTermWidgetApi,
  WidgetInstance,
} from './runtime';

const DEFAULT_RUNTIME_READY_TIMEOUT_MS = 20_000;
/** Loader failures, such as a runtime that never registers, print and report one trace. */
const loaderFailureReporter = createSurfaceFailureReporter({
  label: 'DaoYuan Term Widget',
  start: () => globalThis.window,
});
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

export type TermWidgetLoaderDependencies = {
  findParentWindow(sourceWindow: Window): Window | undefined;
  createBridge(sourceWindow: Window): TavernBridge | undefined;
  installBridge(targetWindow: Window, bridge: TavernBridge | undefined): void;
  importRuntime(runtimeUrl: string): Promise<RuntimeModule>;
  /**
   * Imports the runtime into the Tavern page. Settles when the module has
   * evaluated, or rejects when it cannot load; its API registration is
   * observed separately.
   */
  injectRuntime(targetWindow: Window, runtimeUrl: string): Promise<void>;
  /** Polls until the injected runtime exposes its API; the wait ends with `scope`. */
  waitForRuntimeApi(scope: HostOperationScope, targetWindow: Window, timeoutMs: number): Promise<DaoYuanTermWidgetApi>;
};

type LoadTermWidgetOptions = {
  sourceWindow: Window;
  runtimeUrl: string;
  observer?: TermWidgetLoaderObserver;
  runtimeReadyTimeoutMs?: number;
  dependencies?: Partial<TermWidgetLoaderDependencies>;
  /**
   * Deadlines and polls of the load and of the install it starts; tests pass
   * virtual timers. Defaults to the system's, and the runtime then keeps its
   * own defaults.
   */
  timers?: TimerPort;
};

type FrameLoad = Required<Pick<LoadTermWidgetOptions, 'sourceWindow' | 'runtimeUrl' | 'runtimeReadyTimeoutMs'>>
  & Pick<LoadTermWidgetOptions, 'observer' | 'timers'>;

const defaultDependencies: TermWidgetLoaderDependencies = {
  findParentWindow: (sourceWindow) => findAccessibleParentWindow(sourceWindow, isTavernChatWindow),
  createBridge: snapshotTavernHelperGlobals,
  installBridge: installTavernBridge,
  importRuntime: async (runtimeUrl) => (
    import(/* webpackIgnore: true */ runtimeUrl) as Promise<RuntimeModule>
  ),
  injectRuntime: (targetWindow, runtimeUrl) => new Promise((resolve, reject) => {
    importWindowModule(targetWindow, runtimeUrl, {
      dataset: { daoyuanTermWidgetRuntime: '' },
      onSettled: (outcome) => {
        if (outcome.evaluated) resolve();
        else reject(outcome.error);
      },
    });
  }),
  waitForRuntimeApi,
};

/**
 * Loads the runtime for a script frame and installs the default instance. The
 * load lasts as long as the frame: a pagehide at any step ends it, rejecting a
 * pending step with the `disposed` ending, and uninstalls an instance it owns.
 */
export async function loadTermWidget({
  sourceWindow,
  runtimeUrl,
  observer,
  runtimeReadyTimeoutMs = DEFAULT_RUNTIME_READY_TIMEOUT_MS,
  dependencies: dependencyOverrides,
  timers,
}: LoadTermWidgetOptions): Promise<TermWidgetLoaderResult> {
  const dependencies = {
    ...defaultDependencies,
    ...dependencyOverrides,
  };
  const lifetime = createHostOperationScope({ operation: 'term widget loader', reporter: loaderFailureReporter, timers });
  const endWithFrame = (event: PageTransitionEvent): void => {
    lifetime.end('disposed');
    if (!event.persisted) return;

    const frame = sourceWindow.frameElement;
    const suspendedDocument = sourceWindow.document;
    sourceWindow.addEventListener('pageshow', (shown) => {
      if (!shown.persisted || sourceWindow.document !== suspendedDocument || frame?.isConnected === false) return;
      void loadTermWidget({ sourceWindow, runtimeUrl, observer, runtimeReadyTimeoutMs, dependencies, timers })
        .catch((error: unknown) => notify(observer, { type: 'install-failed', error }));
    }, { once: true });
  };
  sourceWindow.addEventListener('pagehide', endWithFrame, { once: true });
  lifetime.defer(() => {
    sourceWindow.removeEventListener('pagehide', endWithFrame);
  });
  try {
    return await loadInFrame(lifetime, dependencies, { sourceWindow, runtimeUrl, observer, runtimeReadyTimeoutMs, timers });
  } catch (error) {
    lifetime.fail(error);
    throw error;
  }
}

async function loadInFrame(
  lifetime: HostOperationScope,
  dependencies: TermWidgetLoaderDependencies,
  {
    sourceWindow,
    runtimeUrl,
    observer,
    runtimeReadyTimeoutMs,
    timers,
  }: FrameLoad,
): Promise<TermWidgetLoaderResult> {
  const parent = dependencies.findParentWindow(sourceWindow);
  const parentWindow = parent?.document?.defaultView ?? parent;
  const targetWindow = parentWindow ?? sourceWindow;
  const target: TermWidgetLoaderTarget = parentWindow ? 'parent-tavern' : 'current-window';
  notify(observer, {
    type: 'target-resolved',
    target,
    targetWindow,
  });

  const bridge = parentWindow ? dependencies.createBridge(sourceWindow) : undefined;
  const bridgeKeys = bridge ? Object.keys(bridge) : [];
  const existingApi = runtimeApiFrom(targetWindow);
  // Independently released older runtimes read the bridge from their window.
  if (parentWindow && !getDefaultOwnerCoordinator(parentWindow, existingApi)) {
    dependencies.installBridge(parentWindow, bridge);
    lifetime.defer(() => clearInstalledTavernBridge(parentWindow, bridge));
  }
  notify(observer, { type: 'bridge-installed', keys: bridgeKeys });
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
    const evaluated = dependencies.injectRuntime(parentWindow, runtimeUrl);
    const registered = dependencies.waitForRuntimeApi(lifetime, parentWindow, runtimeReadyTimeoutMs);
    // Registration is readiness. A runtime that cannot load ends the wait at
    // once; one whose evaluation is never reported meets the same deadline.
    runtimeApi = await Promise.race([registered, evaluated.then(() => registered)]);
  } else {
    runtimeMode = 'dynamic-import';
    notify(observer, {
      type: 'runtime-load-started',
      mode: runtimeMode,
      runtimeUrl,
    });
    const runtime = await dependencies.importRuntime(runtimeUrl);
    lifetime.throwIfEnded();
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
  lifetime.throwIfEnded();
  const lease = getDefaultOwnerCoordinator(targetWindow, runtimeApi)?.acquire(bridge);
  if (lease) lifetime.defer(lease.release);
  notify(observer, { type: 'install-started' });
  lifetime.throwIfEnded();
  const options: AutoInstallOptions = {
    ...(observer ? {
      onInstallFailure: (error: unknown) => {
        if (!lifetime.ended) notify(observer, { type: 'install-failed', error });
      },
    } : {}),
    // Only timers the caller chose cross into the runtime; by default it keeps its own.
    ...(timers ? { timers } : {}),
  };
  const installed = await (lease ?? runtimeApi).autoInstall(Object.keys(options).length > 0 ? options : undefined);
  let instance: WidgetInstance | undefined;
  if (!lease) {
    instance = adopt(lifetime, installed);
  } else if (installed && !lifetime.ended) {
    instance = {
      id: installed.id,
      refresh: () => { if (!lifetime.ended) installed.refresh(); },
      uninstall: () => lifetime.end('disposed'),
    };
  }
  if (!instance) lifetime.end('completed');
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

/**
 * Ties an installed instance to the frame's lifetime. An instance that
 * arrives after the frame ended is uninstalled at once.
 */
function adopt(lifetime: HostOperationScope, instance: WidgetInstance | undefined): WidgetInstance | undefined {
  if (!instance) return undefined;
  if (lifetime.ended) {
    instance.uninstall();
    return undefined;
  }
  lifetime.defer(() => {
    instance.uninstall();
  });
  return instance;
}

async function waitForRuntimeApi(
  scope: HostOperationScope,
  targetWindow: Window,
  timeoutMs: number,
): Promise<DaoYuanTermWidgetApi> {
  try {
    return await waitForHostState(
      scope,
      { hostOperation: 'termWidgetRuntime', timeoutMs, intervalMs: RUNTIME_READY_POLL_INTERVAL_MS },
      () => runtimeApiFrom(targetWindow),
    );
  } catch (error) {
    if (readHostFailure(error)?.reason !== 'host-operation-timeout') {
      throw error;
    }
    throw new Error(`DaoYuan Term Widget runtime was not ready within ${timeoutMs}ms.`, { cause: error });
  }
}

function runtimeApiFrom(targetWindow: Window): DaoYuanTermWidgetApi | undefined {
  const api = targetWindow.DaoYuanTermWidget;
  return typeof api?.autoInstall === 'function' ? api : undefined;
}

function getDefaultOwnerCoordinator(targetWindow: Window, api: DaoYuanTermWidgetApi | undefined) {
  // An older runtime can replace the public API without clearing this key.
  const coordinator = targetWindow[DEFAULT_OWNER_KEY];
  return coordinator?.api === api ? coordinator : undefined;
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
