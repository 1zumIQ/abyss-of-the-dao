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
import { registerWorkshopOpenButtonEvent } from './open-button-event';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { resolveWorkshopTavernCharacterRefresh } from './character-refresh';
import { registerWorkshopSlashCommand } from './slash-command';
import { createHostOperationScope } from '../host-operations/scope';
import { workshopTavernFailureReporter } from '../runtime/console-diagnostics';
import { showWorkshopBootstrapFailure } from './bootstrap-notice';

const CONTROLLER_READY_TIMEOUT_MS = 20_000;
const CONTROLLER_READY_POLL_MS = 50;
const CONTROLLER_LOAD_KEY = Symbol.for('@daoyuan/workshop/tavern/controller-load');
const BRIDGE_REGISTRATION_KEY = Symbol.for('@daoyuan/workshop/tavern/bridge-registration');

type ControllerLoad = Readonly<{
  owner: 'daoyuan-workshop';
  registration: WorkshopTavernRuntimeRegistration;
  completion: Promise<DaoyuanWorkshopRuntime>;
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

async function waitForHostApi(
  targetWindow: Window,
  registration: WorkshopTavernRuntimeRegistration,
): Promise<DaoyuanWorkshopRuntime> {
  const deadline = Date.now() + CONTROLLER_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const runtime = hostRuntime(targetWindow, registration);
    if (runtime) return runtime;
    await new Promise((resolve) => setTimeout(resolve, CONTROLLER_READY_POLL_MS));
  }
  throw new WorkshopBootstrapError('controller-timeout', 'DaoYuan Workshop controller did not become ready');
}

async function waitForPendingController(
  completion: Promise<DaoyuanWorkshopRuntime>,
): Promise<DaoyuanWorkshopRuntime> {
  // The initiating iframe can disappear with its polling timers. Every joining
  // runner needs its own deadline; the uncertain parent load must stay occupied.
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      completion,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          reject(new WorkshopRuntimeAdmissionError('incomplete'));
        }, CONTROLLER_READY_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

function loadController(
  target: Window,
  options: BootstrapOptions,
  registration: WorkshopTavernRuntimeRegistration,
): Promise<DaoyuanWorkshopRuntime> {
  // The load belongs to the host, including its Promise realm. Independent
  // script iframes must be able to recognize and await the exact same load.
  const HostPromise = (target as Window & { Promise: PromiseConstructor }).Promise;
  const completion = HostPromise.resolve().then(async () => {
    if (readWorkshopTavernGlobal(target, CONTROLLER_LOAD_KEY) !== record) {
      throw new WorkshopRuntimeAdmissionError('foreign');
    }
    const resident = hostRuntime(target, registration);
    if (resident) return resident;
    if (readWorkshopTavernGlobal(target, WORKSHOP_TAVERN_BRIDGE_KEY) !== undefined) {
      throw new WorkshopRuntimeAdmissionError('incomplete');
    }
    const characterRefresh = await resolveWorkshopTavernCharacterRefresh(options.sourceWindow, target);
    if (readWorkshopTavernGlobal(target, CONTROLLER_LOAD_KEY) !== record
      || hostRuntime(target, registration)
      || readWorkshopTavernGlobal(target, WORKSHOP_TAVERN_BRIDGE_KEY) !== undefined) {
      throw new WorkshopRuntimeAdmissionError('incomplete');
    }
    const bridge = createWorkshopTavernOwnerBridge(options.sourceWindow, characterRefresh);
    Reflect.set(target, WORKSHOP_TAVERN_BRIDGE_KEY, bridge);
    await injectWindowModule(
      target,
      `import { installWorkshopTavernController } from ${JSON.stringify(options.moduleUrl)}; installWorkshopTavernController();`,
      { daoyuanWorkshopController: '' },
    );
    return waitForHostApi(target, registration);
  }).then((runtime) => {
    if (Object.getOwnPropertyDescriptor(target, CONTROLLER_LOAD_KEY)?.value === record) {
      Reflect.deleteProperty(target, CONTROLLER_LOAD_KEY);
    }
    return runtime;
  });
  const record: ControllerLoad = Object.freeze({ owner: 'daoyuan-workshop', registration, completion });
  try {
    Object.defineProperty(target, CONTROLLER_LOAD_KEY, { value: record, configurable: true });
  } catch (error) {
    // Observe the scheduled load's rejection when acquiring the slot itself fails.
    void completion.catch(() => undefined);
    throw error;
  }
  // Keep rejected records: an import may still evaluate after the ready timeout.
  // A later bootstrap must not create another controller in that uncertain page.
  return completion;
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

  const loading = pendingLoad(targetWindow);
  if (loading && !sameWorkshopTavernRegistration(loading.registration, registration)) {
    throw new WorkshopRuntimeAdmissionError('different-release');
  }
  let runtime = loading
    ? await waitForPendingController(loading.completion)
    : hostRuntime(targetWindow, registration);
  if (loading && !runtime) throw new WorkshopRuntimeAdmissionError('incompatible');
  if (!runtime) {
    if (readWorkshopTavernGlobal(targetWindow, WORKSHOP_TAVERN_BRIDGE_KEY) !== undefined) {
      throw new WorkshopRuntimeAdmissionError('incomplete');
    }
    runtime = await loadController(targetWindow, options, registration);
  }
  if (hostRuntime(targetWindow, registration) !== runtime) {
    throw new WorkshopRuntimeAdmissionError('foreign');
  }
  const attempt = Symbol();
  Object.defineProperty(targetWindow, BRIDGE_REGISTRATION_KEY, { value: attempt, configurable: true });
  try {
    const characterRefresh = await resolveWorkshopTavernCharacterRefresh(options.sourceWindow, targetWindow);
    // Native module resolution yields. Only the newest runner may replace the
    // bridge; an older completion must not terminate its successor's session.
    if (hostRuntime(targetWindow, registration) !== runtime) {
      throw new WorkshopRuntimeAdmissionError('foreign');
    }
    if (readWorkshopTavernGlobal(targetWindow, BRIDGE_REGISTRATION_KEY) !== attempt) return runtime;
    const bridge = createWorkshopTavernOwnerBridge(options.sourceWindow, characterRefresh);
    Reflect.set(targetWindow, WORKSHOP_TAVERN_BRIDGE_KEY, bridge);
    runtime.registerBridge(registration);
    publishPublicApi(targetWindow, runtime, initializeGlobal);
    return runtime;
  } finally {
    if (readWorkshopTavernGlobal(targetWindow, BRIDGE_REGISTRATION_KEY) === attempt) {
      Reflect.deleteProperty(targetWindow, BRIDGE_REGISTRATION_KEY);
    }
  }
}

/** Both controls share the same initialization and stale-runtime admission. */
export function runWorkshopTavernBootstrap(options: BootstrapOptions): void {
  const ready = bootstrapWorkshopTavern(options);
  const failed = (error: unknown): void => {
    // Each attempt to open is its own operation; one rejection seen by both
    // paths is still reported once.
    createHostOperationScope({ operation: 'bootstrap', reporter: workshopTavernFailureReporter }).fail(error);
    showWorkshopBootstrapFailure(options.sourceWindow, error);
  };
  const open = (): void => {
    void ready.then((runtime) => {
      const target = findParent(options.sourceWindow);
      if (!target || hostRuntime(target, options.registration) !== runtime) {
        throw new WorkshopRuntimeAdmissionError('incomplete');
      }
      runtime.open();
    }).catch(failed);
  };
  for (const register of [registerWorkshopSlashCommand, registerWorkshopOpenButtonEvent]) {
    try {
      register(options.sourceWindow, open);
    } catch (error) {
      failed(error);
    }
  }
  void ready.catch(failed);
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
