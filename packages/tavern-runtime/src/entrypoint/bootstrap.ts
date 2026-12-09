import type { TimerPort } from '@daoyuan/effect-kit/timer-port';

import { WorkshopBootstrapError } from './bootstrap-error';
import {
  findAccessibleParentWindow,
  isTavernChatWindow,
} from '@daoyuan/embed/host/parent-window';
import {
  importWindowModule,
  type WindowModuleOutcome,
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
import type { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { resolveWorkshopTavernCharacterRefresh, type WorkshopTavernCharacterRefresh } from './character-refresh';
import { createHostOperationScope } from '../host-operations/scope';
import { workshopTavernFailureReporter } from '../runtime/console-diagnostics';
import { showWorkshopBootstrapFailure } from './bootstrap-notice';
import { pageTimers } from './page-timers';

const CONTROLLER_READY_TIMEOUT_MS = 20_000;
const CONTROLLER_LOAD_KEY = Symbol.for('@daoyuan/workshop/tavern/controller-load');
const RUNNERS = Symbol.for('@daoyuan/workshop/tavern/runners');
type Runner = {
  sourceWindow: Window;
  refresh?: WorkshopTavernCharacterRefresh;
  bridge?: Readonly<Record<string, unknown>>;
  runtime?: DaoyuanWorkshopRuntime;
  publish(runtime: DaoyuanWorkshopRuntime): void;
};
type WorkshopPage = Window & { [RUNNERS]?: Runner[] };
type ControllerInstaller = () => DaoyuanWorkshopRuntime;
type ControllerModule = Extract<WindowModuleOutcome, { evaluated: true }>['module'];

type ControllerLoad = Readonly<{
  owner: 'daoyuan-workshop';
  registration: WorkshopTavernRuntimeRegistration;
  completion: Promise<DaoyuanWorkshopRuntime>;
  /** On the Tavern page's `performance.now()` clock, which every runner shares. */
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
  const HostPromise = (target as Window & { Promise: PromiseConstructor }).Promise;
  if (owner !== 'daoyuan-workshop' || !(completion instanceof HostPromise)) {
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
  /**
   * The clock of the controller-ready deadline; tests pass virtual timers.
   * Defaults to the Tavern page's own timers, whose clock the shared load
   * record's deadline is on.
   */
  timers?: TimerPort;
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

function installedHost(
  target: Window,
  registration: WorkshopTavernRuntimeRegistration,
) {
  const inspection = inspectDaoyuanWorkshopRuntime(
    readWorkshopTavernGlobal(target, WORKSHOP_TAVERN_RUNTIME_KEY),
    readWorkshopTavernGlobal(target, DAOYUAN_WORKSHOP_PUBLIC_API_KEY),
  );
  if (inspection.kind === 'absent') return undefined;
  if (inspection.kind !== 'current') throw new WorkshopRuntimeAdmissionError(inspection.kind);
  requireMatchingWorkshopRuntime(inspection.runtime, registration);
  const lifecycle = getHostLifecycle(target, inspection.runtime);
  if (!lifecycle) throw new WorkshopRuntimeAdmissionError('incompatible');
  return lifecycle;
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
  timers: TimerPort,
): ControllerLoad {
  const HostPromise = (page as Window & { Promise: PromiseConstructor }).Promise;
  let resolve!: (runtime: DaoyuanWorkshopRuntime) => void;
  let reject!: (error: unknown) => void;
  const completion = new HostPromise<DaoyuanWorkshopRuntime>((onReady, onFailure) => {
    resolve = onReady;
    reject = onFailure;
  });
  const deadline = timers.now() + CONTROLLER_READY_TIMEOUT_MS;
  let expired = false;
  const expire = (error: unknown = new WorkshopBootstrapError('controller-timeout', 'DaoYuan Workshop controller did not become ready')) => {
    expired = true;
    reject(error);
  };
  const complete = (controller: ControllerModule) => {
    if (expired || readWorkshopTavernGlobal(page, CONTROLLER_LOAD_KEY) !== record) return;
    // A detached runner's timeout may never fire. The parent clock survives it.
    if (timers.now() >= deadline) {
      expire();
      return;
    }
    try {
      // A controller of another release may lack this release's entry points.
      if (
        typeof controller.installWorkshopTavernController !== 'function'
        || typeof controller.createWorkshopTavernOwnerBridge !== 'function'
      ) {
        throw new WorkshopRuntimeAdmissionError('incompatible');
      }
      const install = controller.installWorkshopTavernController as ControllerInstaller;
      const createBridge = controller.createWorkshopTavernOwnerBridge as typeof createWorkshopTavernOwnerBridge;
      // The initiating document can leave while the parent imports. Only a live
      // runner may supply the controller's initial bridge.
      if (readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_BRIDGE_KEY) !== undefined || installedHost(page, registration)) {
        throw new WorkshopRuntimeAdmissionError('incomplete');
      }
      let initialFailure: unknown = new WorkshopRuntimeAdmissionError('disposed');
      const runner = runners.find((candidate) => {
        if (!candidate.refresh || candidate.runtime) return false;
        try {
          candidate.bridge = createBridge(candidate.sourceWindow, candidate.refresh);
          return true;
        } catch (error) {
          // A runner without the required Helper APIs cannot block another live runner.
          initialFailure = error;
          return false;
        }
      });
      if (!runner) {
        Reflect.deleteProperty(page, CONTROLLER_LOAD_KEY);
        throw initialFailure;
      }
      Reflect.set(page, WORKSHOP_TAVERN_BRIDGE_KEY, runner.bridge);
      const runtime = install();
      runner.runtime = runtime;
      if (installedHost(page, registration)?.runtime !== runtime) throw new WorkshopRuntimeAdmissionError('foreign');
      Reflect.deleteProperty(page, CONTROLLER_LOAD_KEY);
      resolve(runtime);
    } catch (error) {
      reject(error);
    }
  };
  const record = Object.freeze({ owner: 'daoyuan-workshop' as const, registration, completion, deadline, expire });
  Object.defineProperty(page, CONTROLLER_LOAD_KEY, { value: record, configurable: true });
  const timeout = timers.setTimeout(() => { expire(); }, CONTROLLER_READY_TIMEOUT_MS);
  void completion.then(() => timers.clearTimeout(timeout), () => timers.clearTimeout(timeout));
  try {
    // The outcome arrives from the parent's own task, so it settles the shared
    // load even after the initiating runner has left. A controller that cannot
    // load fails this step now, not at the ready deadline.
    importWindowModule(page, moduleUrl, {
      dataset: { daoyuanWorkshopController: '' },
      onSettled: (outcome) => {
        if (outcome.evaluated) {
          complete(outcome.module);
          return;
        }
        expire(new WorkshopBootstrapError(
          'controller-load-failed',
          'DaoYuan Workshop controller module failed to load',
          undefined,
          { cause: outcome.error },
        ));
      },
    });
  } catch (error) {
    expire(error);
  }
  return record;
}

/** Each live runner enforces the shared deadline, or its own wait limit for a historical load. */
async function joinControllerLoad(load: ControllerLoad, timers: TimerPort): Promise<DaoyuanWorkshopRuntime> {
  const remaining = load.deadline === undefined ? CONTROLLER_READY_TIMEOUT_MS : load.deadline - timers.now();
  let timeout: unknown;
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
        else timeout = timers.setTimeout(expire, Math.ceil(remaining));
      }),
    ]);
  } finally {
    if (timeout !== undefined) timers.clearTimeout(timeout);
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
  const timers = options.timers ?? pageTimers(page);
  const inspectPage = () => {
    const load = pendingLoad(page);
    if (load && !sameWorkshopTavernRegistration(load.registration, registration)) {
      throw new WorkshopRuntimeAdmissionError('different-release');
    }
    const runtime = installedHost(page, registration)?.runtime;
    if (!runtime && !load && readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_BRIDGE_KEY) !== undefined) {
      throw new WorkshopRuntimeAdmissionError('incomplete');
    }
    return { runtime, load };
  };
  const { runtime: resident } = inspectPage();
  const runners = page[RUNNERS] ??= [];
  const runner: Runner = {
    sourceWindow: options.sourceWindow,
    publish: (runtime) => publishPublicApi(page, runtime, initializeGlobal),
  };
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
      try {
        if (previous?.bridge && readWorkshopTavernGlobal(page, WORKSHOP_TAVERN_BRIDGE_KEY) === runner.bridge) {
          Reflect.set(page, WORKSHOP_TAVERN_BRIDGE_KEY, previous.bridge);
          runtime.registerBridge(registration);
          if (readWorkshopTavernGlobal(page, DAOYUAN_WORKSHOP_PUBLIC_API_KEY) === undefined) previous.publish(runtime);
        }
      } finally {
        // Retire the departing writer even if restoring its predecessor's API fails.
        lifecycle.retireBridge(runner.bridge);
      }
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
    const refresh = await resolveWorkshopTavernCharacterRefresh(options.sourceWindow, page, timers);
    requireLive();
    let { runtime, load } = inspectPage();
    if (resident && runtime !== resident) throw new WorkshopRuntimeAdmissionError('foreign');
    runner.refresh = refresh;
    if (!runtime && !load) load = loadController(page, options.moduleUrl, registration, runners, timers);
    if (load) runtime = await joinControllerLoad(load, timers);
    requireLive();
    const lifecycle = runtime && installedHost(page, registration);
    if (!lifecycle || lifecycle.runtime !== runtime) throw new WorkshopRuntimeAdmissionError('foreign');
    // A bridge's functions execute in the controller's realm. Only its
    // runner-specific Helper capabilities belong to the source window.
    const bridge = runner.bridge ??= lifecycle.createBridge(runner.sourceWindow, refresh);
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
  // One rejection seen by both paths keeps the trace it was reported under, so
  // its notice shows the failure ID that resolves to its record.
  const traces = new WeakMap<object, string>();
  const failed = (error: unknown): void => {
    if (!live) return;
    const known = typeof error === 'object' && error !== null ? traces.get(error) : undefined;
    // Each attempt to open is its own operation. A rejected `ready` reaches the
    // slash-command path and every Open click, but the Workshop reporter
    // delivers each thrown object once, so repeats only show the notice again.
    const scope = createHostOperationScope({
      operation: 'bootstrap',
      reporter: workshopTavernFailureReporter,
      ...(known === undefined ? {} : { traceId: known }),
    });
    if (typeof error === 'object' && error !== null) traces.set(error, scope.traceId);
    scope.fail(error);
    showWorkshopBootstrapFailure(options.sourceWindow, error, {
      failureId: scope.traceId,
      releaseId: options.registration.releaseId,
    });
  };
  const open = (): void => {
    void ready.then((runtime) => {
      if (!live) return;
      const target = findParent(options.sourceWindow);
      if (!target || installedHost(target, options.registration)?.runtime !== runtime) {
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
