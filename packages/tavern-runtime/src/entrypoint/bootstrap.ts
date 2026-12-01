import { WorkshopBootstrapError } from './bootstrap-error';
import {
  findAccessibleParentWindow,
  isTavernChatWindow,
} from '@daoyuan/embed/host/parent-window';
import {
  injectWindowModule,
} from '@daoyuan/embed/host/window-module';
import {
  listMissingEmbedCapabilities,
  readEmbedCapabilities,
} from '@daoyuan/embed/host/capabilities';
import { WORKSHOP_TAVERN_REQUIRED_CAPABILITIES } from '../runtime/browser-requirements';
import {
  WORKSHOP_TAVERN_BRIDGE_KEY,
  DAOYUAN_WORKSHOP_PUBLIC_API_KEY,
  WORKSHOP_TAVERN_RUNTIME_KEY,
  inspectDaoyuanWorkshopRuntime,
  readWorkshopTavernGlobal,
  normalizeWorkshopTavernRegistration,
  requireMatchingWorkshopRuntime,
  sameWorkshopTavernRegistration,
  WorkshopRuntimeAdmissionError,
  type DaoyuanWorkshopRuntime,
  type WorkshopTavernRuntimeRegistration,
} from '../runtime/contracts';
import { notifyWorkshopEntryIndexStateChanged } from '../runtime/entry-index-state';
import { getHostLifecycle } from '../runtime/host-lifecycle';
import { registerWorkshopOpenButtonEvent } from './open-button-event';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { resolveWorkshopTavernCharacterRefresh } from './character-refresh';
import { createHostOperationScope } from '../host-operations/scope';
import { workshopTavernFailureReporter } from '../runtime/console-diagnostics';
import { showWorkshopBootstrapFailure } from './bootstrap-notice';

const CONTROLLER_READY_TIMEOUT_MS = 20_000;
const CONTROLLER_LOAD_KEY = Symbol.for('@daoyuan/workshop/tavern/controller-load');
const RUNNERS = Symbol.for('@daoyuan/workshop/tavern/runners');
type Runner = {
  bridge?: Readonly<Record<string, unknown>>;
  runtime?: DaoyuanWorkshopRuntime;
  publish(runtime: DaoyuanWorkshopRuntime): void;
};
type WorkshopPage = Window & { [RUNNERS]?: Runner[] };
type ControllerInstaller = () => DaoyuanWorkshopRuntime;

type ControllerLoad = Readonly<{
  owner: 'daoyuan-workshop';
  registration: WorkshopTavernRuntimeRegistration;
  completion: Promise<DaoyuanWorkshopRuntime>;
  deadline?: number;
  expire?(error: Error): void;
}>;

function pendingLoad(target: Window): ControllerLoad | undefined {
  const value = readWorkshopTavernGlobal(target, CONTROLLER_LOAD_KEY);
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null || !Object.isFrozen(value)) {
    throw new WorkshopRuntimeAdmissionError('foreign');
  }
  const owner: unknown = Object.getOwnPropertyDescriptor(value, 'owner')?.value;
  const registration: unknown = Object.getOwnPropertyDescriptor(value, 'registration')?.value;
  const completion: unknown = Object.getOwnPropertyDescriptor(value, 'completion')?.value;
  const deadline = readWorkshopTavernGlobal(value, 'deadline');
  const expire = readWorkshopTavernGlobal(value, 'expire');
  const HostPromise = (target as Window & { Promise: PromiseConstructor }).Promise;
  if (owner !== 'daoyuan-workshop' || !(completion instanceof HostPromise)
    || (deadline !== undefined && (typeof deadline !== 'number' || !Number.isFinite(deadline)))
    || (expire !== undefined && typeof expire !== 'function')) {
    throw new WorkshopRuntimeAdmissionError('incompatible');
  }
  normalizeWorkshopTavernRegistration(registration);
  return value as ControllerLoad;
}

type BootstrapOptions = Readonly<{
  sourceWindow: Window;
  moduleUrl: string;
  registration: WorkshopTavernRuntimeRegistration;
  initializeGlobal: unknown;
}>;

type InitializeGlobal = (name: string, value: unknown) => void;

function findParent(sourceWindow: Window): Window | undefined {
  const parent = findAccessibleParentWindow(sourceWindow, isTavernChatWindow);
  // Tavern Helper proxies window.parent, binding constructors and reverting
  // runner-owned writes on pagehide. The controller belongs to the host page.
  return parent?.document.defaultView ?? undefined;
}

function requireInitializeGlobal(value: unknown): InitializeGlobal {
  if (typeof value !== 'function') {
    throw new WorkshopBootstrapError('helper-api-missing', 'JS-Slash-Runner initializeGlobal is unavailable');
  }
  return value as InitializeGlobal;
}

function hostRuntime(
  target: Window,
  registration: WorkshopTavernRuntimeRegistration,
): DaoyuanWorkshopRuntime | undefined {
  const inspection = inspectDaoyuanWorkshopRuntime(
    readWorkshopTavernGlobal(target, WORKSHOP_TAVERN_RUNTIME_KEY),
    readWorkshopTavernGlobal(target, DAOYUAN_WORKSHOP_PUBLIC_API_KEY),
  );
  if (inspection.kind === 'absent') return undefined;
  if (inspection.kind !== 'current') throw new WorkshopRuntimeAdmissionError(inspection.kind);
  requireMatchingWorkshopRuntime(inspection.runtime, registration);
  if (!getHostLifecycle(target, inspection.runtime)) {
    throw new WorkshopRuntimeAdmissionError('incompatible');
  }
  return inspection.runtime;
}

function publishPublicApi(
  targetWindow: Window,
  runtime: DaoyuanWorkshopRuntime,
  initializeGlobal: InitializeGlobal,
): void {
  const target = targetWindow as Window & Record<string, unknown>;
  const previous = readWorkshopTavernGlobal(targetWindow, DAOYUAN_WORKSHOP_PUBLIC_API_KEY);
  if (previous !== undefined && previous !== runtime.api) {
    throw new WorkshopBootstrapError('public-api-conflict', 'Workshop public API is already owned');
  }
  const firstPublication = previous === undefined;
  try {
    initializeGlobal(DAOYUAN_WORKSHOP_PUBLIC_API_KEY, runtime.api);
    if (readWorkshopTavernGlobal(targetWindow, DAOYUAN_WORKSHOP_PUBLIC_API_KEY) !== runtime.api) {
      throw new WorkshopBootstrapError('public-api-publication-failed', 'Workshop public API publication failed');
    }
    if (firstPublication) {
      notifyWorkshopEntryIndexStateChanged(targetWindow);
    }
  } catch (error) {
    if (
      firstPublication
      && Object.getOwnPropertyDescriptor(target, DAOYUAN_WORKSHOP_PUBLIC_API_KEY)?.value === runtime.api
    ) {
      Reflect.deleteProperty(target, DAOYUAN_WORKSHOP_PUBLIC_API_KEY);
    }
    throw error;
  }
}

function loadController(
  page: WorkshopPage,
  moduleUrl: string,
  registration: WorkshopTavernRuntimeRegistration,
  runners: Runner[],
): ControllerLoad {
  const HostPromise = (page as Window & { Promise: PromiseConstructor }).Promise;
  let resolve!: (runtime: DaoyuanWorkshopRuntime) => void;
  let reject!: (error: unknown) => void;
  const completion = new HostPromise<DaoyuanWorkshopRuntime>((onReady, onFailure) => {
    resolve = onReady;
    reject = onFailure;
  });
  const deadline = page.performance.now() + CONTROLLER_READY_TIMEOUT_MS;
  let expired = false;
  const expire = (error: Error = new WorkshopBootstrapError('controller-timeout', 'DaoYuan Workshop controller did not become ready')) => {
    expired = true;
    reject(error);
  };
  const complete = (install: ControllerInstaller) => {
    if (expired || readWorkshopTavernGlobal(page, CONTROLLER_LOAD_KEY) !== record) return;
    // A detached runner's timeout may never fire. The parent clock survives it.
    if (page.performance.now() >= deadline) {
      expire();
      return;
    }
    try {
      // The initiating document can leave while the parent imports. Only a live
      // runner may supply the controller's initial bridge.
      const runner = runners.find((candidate) => candidate.bridge && !candidate.runtime);
      if (!runner) {
        Reflect.deleteProperty(page, CONTROLLER_LOAD_KEY);
        throw new WorkshopRuntimeAdmissionError('disposed');
      }
      if (readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_BRIDGE_KEY) !== undefined || hostRuntime(page, registration)) {
        throw new WorkshopRuntimeAdmissionError('incomplete');
      }
      Reflect.set(page, WORKSHOP_TAVERN_BRIDGE_KEY, runner.bridge);
      const runtime = install();
      runner.runtime = runtime;
      if (hostRuntime(page, registration) !== runtime) throw new WorkshopRuntimeAdmissionError('foreign');
      Reflect.deleteProperty(page, CONTROLLER_LOAD_KEY);
      resolve(runtime);
    } catch (error) {
      reject(error);
    }
  };
  const record = Object.freeze({ owner: 'daoyuan-workshop' as const, registration, completion, complete, deadline, expire });
  Object.defineProperty(page, CONTROLLER_LOAD_KEY, { value: record, configurable: true });
  const timeout = page.setTimeout(expire, CONTROLLER_READY_TIMEOUT_MS);
  void completion.then(() => page.clearTimeout(timeout), () => page.clearTimeout(timeout));
  void injectWindowModule(page,
    `import { installWorkshopTavernController } from ${JSON.stringify(moduleUrl)}; window[Symbol.for('@daoyuan/workshop/tavern/controller-load')].complete(installWorkshopTavernController);`,
    { daoyuanWorkshopController: '' },
  ).catch(reject);
  return record;
}

/** Each live runner enforces the shared deadline, or its own wait limit for a historical load. */
async function joinControllerLoad(page: Window, load: ControllerLoad): Promise<DaoyuanWorkshopRuntime> {
  const remaining = load.deadline === undefined ? CONTROLLER_READY_TIMEOUT_MS : load.deadline - page.performance.now();
  let timeout: number | undefined;
  try {
    return await Promise.race([
      load.completion,
      new Promise<never>((_resolve, reject) => {
        const expire = () => {
          const error = new WorkshopRuntimeAdmissionError('incomplete');
          load.expire?.(error);
          reject(error);
        };
        if (remaining <= 0) expire();
        else timeout = page.setTimeout(expire, Math.ceil(remaining));
      }),
    ]);
  } finally {
    page.clearTimeout(timeout);
  }
}

export async function bootstrapWorkshopTavern(
  options: BootstrapOptions,
): Promise<DaoyuanWorkshopRuntime> {
  const initializeGlobal = requireInitializeGlobal(options.initializeGlobal);
  const registration = normalizeWorkshopTavernRegistration(options.registration);
  const targetWindow = findParent(options.sourceWindow);
  if (!targetWindow) throw new WorkshopBootstrapError('host-unavailable', 'Accessible SillyTavern parent window was not found');
  // Report an unsupported engine when Tavern loads the script, before the user
  // opens Workshop and before a controller that would fail midway is loaded.
  const missingCapabilities = listMissingEmbedCapabilities(
    readEmbedCapabilities(targetWindow),
    WORKSHOP_TAVERN_REQUIRED_CAPABILITIES,
  ).join(', ');
  if (missingCapabilities !== '') {
    throw new WorkshopBootstrapError(
      'browser-capabilities-missing',
      `Browser lacks features required by Workshop: ${missingCapabilities}`,
      missingCapabilities,
    );
  }

  const page: WorkshopPage = targetWindow;
  const checkLoad = () => {
    const load = pendingLoad(page);
    if (load && !sameWorkshopTavernRegistration(load.registration, registration)) {
      throw new WorkshopRuntimeAdmissionError('different-release');
    }
    return load;
  };
  const initialLoad = checkLoad();
  const resident = hostRuntime(page, registration);
  if (!resident && readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_BRIDGE_KEY) !== undefined && !initialLoad) {
    throw new WorkshopRuntimeAdmissionError('incomplete');
  }
  const runners = page[RUNNERS] ??= [];
  const runner: Runner = { publish: (runtime) => publishPublicApi(page, runtime, initializeGlobal) };
  runners.unshift(runner);
  const release = () => {
    const index = runners.indexOf(runner);
    if (index < 0) return;
    runners.splice(index, 1);
    options.sourceWindow.removeEventListener('pagehide', release);
    if (!runner.bridge) return;
    const runtime = runner.runtime;
    const lifecycle = runtime && getHostLifecycle(page, runtime);
    if (runtime && lifecycle && readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_RUNTIME_KEY) === runtime) {
      const previous = runners.find((candidate) => candidate.runtime === runtime);
      if (previous?.bridge && readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_BRIDGE_KEY) === runner.bridge) {
        Reflect.set(page, WORKSHOP_TAVERN_BRIDGE_KEY, previous.bridge);
        runtime.registerBridge(registration);
        if (readWorkshopTavernGlobal(page, DAOYUAN_WORKSHOP_PUBLIC_API_KEY) === undefined) previous.publish(runtime);
        return;
      }
      lifecycle.retireBridge(runner.bridge);
    }
    if (readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_BRIDGE_KEY) === runner.bridge) {
      Reflect.deleteProperty(page, WORKSHOP_TAVERN_BRIDGE_KEY);
    }
  };
  options.sourceWindow.addEventListener('pagehide', release, { once: true });
  const requireLive = () => {
    if (!runners.includes(runner)) throw new WorkshopRuntimeAdmissionError('disposed');
  };
  try {
    const refresh = await resolveWorkshopTavernCharacterRefresh(options.sourceWindow, page);
    requireLive();
    let runtime = hostRuntime(page, registration);
    if (resident && runtime !== resident) throw new WorkshopRuntimeAdmissionError('foreign');
    let load = checkLoad();
    if (!runtime && !load && readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_BRIDGE_KEY) !== undefined) {
      throw new WorkshopRuntimeAdmissionError('incomplete');
    }
    const bridge = createWorkshopTavernOwnerBridge(options.sourceWindow, refresh);
    runner.bridge = bridge;
    if (!runtime && !load) load = loadController(page, options.moduleUrl, registration, runners);
    if (load) runtime = await joinControllerLoad(page, load);
    requireLive();
    if (!runtime || hostRuntime(page, registration) !== runtime) throw new WorkshopRuntimeAdmissionError('foreign');
    runner.runtime = runtime;
    // Start order decides precedence even if another frame resolved its native import first.
    if (runners.find((candidate) => candidate.runtime === runtime) === runner) {
      if (readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_BRIDGE_KEY) !== bridge) {
        Reflect.set(page, WORKSHOP_TAVERN_BRIDGE_KEY, bridge);
        runtime.registerBridge(registration);
      }
      runner.publish(runtime);
    }
    return runtime;
  } catch (error) {
    release();
    throw error;
  }
}

/** Both controls share the same initialization and stale-runtime admission. */
export function runWorkshopTavernBootstrap(options: BootstrapOptions): void {
  let live = true;
  let stopButton: (() => void) | undefined;
  options.sourceWindow.addEventListener('pagehide', () => {
    live = false;
    stopButton?.();
  }, { once: true });
  const ready = bootstrapWorkshopTavern(options);
  const failed = (error: unknown): void => {
    if (!live) return;
    // Each attempt to open is its own operation; one rejection seen by both
    // paths is still reported once.
    createHostOperationScope({ operation: 'bootstrap', reporter: workshopTavernFailureReporter }).fail(error);
    showWorkshopBootstrapFailure(options.sourceWindow, error);
  };
  const open = (): void => {
    void ready.then((runtime) => {
      if (!live) return;
      const target = findParent(options.sourceWindow);
      if (!target || hostRuntime(target, options.registration) !== runtime) {
        throw new WorkshopRuntimeAdmissionError('incomplete');
      }
      runtime.open();
    }).catch(failed);
  };
  try {
    stopButton = registerWorkshopOpenButtonEvent(options.sourceWindow, open);
  } catch (error) {
    failed(error);
  }
  void ready.then((runtime) => {
    const target = live && findParent(options.sourceWindow);
    if (target) getHostLifecycle(target, runtime)?.installSlashCommand();
  }).catch(failed);
}

export function controllerUrlForBootstrap(moduleUrl: string): string {
  const url = new URL(moduleUrl);
  const minified = url.pathname.endsWith('.min.js');
  url.pathname = url.pathname.replace(
    /daoyuan-workshop(?:\.min)?\.js$/u,
    minified
      ? 'daoyuan-workshop-controller.min.js'
      : 'daoyuan-workshop-controller.js',
  );
  if (
    !url.pathname.endsWith(
      minified
        ? '/daoyuan-workshop-controller.min.js'
        : '/daoyuan-workshop-controller.js',
    )
  ) {
    throw new TypeError('Workshop bootstrap URL is not canonical');
  }
  return url.toString();
}
