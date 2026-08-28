import {
  findAccessibleParentWindow,
  injectWindowModule,
} from '@/platform/embedded/loader';
import {
  WORKSHOP_TAVERN_BRIDGE_KEY,
  DAOYUAN_WORKSHOP_PUBLIC_API_KEY,
  WORKSHOP_TAVERN_RUNTIME_KEY,
  readOwnedDaoyuanWorkshopRuntime,
  type DaoyuanWorkshopRuntime,
  type WorkshopTavernRuntimeRegistration,
} from '../runtime/contracts';
import { notifyWorkshopEntryIndexStateChanged } from '../runtime/entry-index-state';
import { registerWorkshopOpenButtonEvent } from './open-button-event';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { registerWorkshopSlashCommand } from './slash-command';
import { reportWorkshopTavernFailure } from '../runtime/console-diagnostics';

const CONTROLLER_READY_TIMEOUT_MS = 20_000;
const CONTROLLER_READY_POLL_MS = 50;

type BootstrapOptions = Readonly<{
  sourceWindow: Window;
  moduleUrl: string;
  registration: WorkshopTavernRuntimeRegistration;
  initializeGlobal: unknown;
}>;

type InitializeGlobal = (name: string, value: unknown) => void;

function findParent(sourceWindow: Window): Window | undefined {
  return findAccessibleParentWindow(
    sourceWindow,
    (candidate) => candidate.document?.querySelector('#chat') !== null,
  );
}

function requireInitializeGlobal(value: unknown): InitializeGlobal {
  if (typeof value !== 'function') {
    throw new TypeError('JS-Slash-Runner initializeGlobal is unavailable');
  }
  return value as InitializeGlobal;
}

function hostRuntime(targetWindow: Window): DaoyuanWorkshopRuntime | undefined {
  const target = targetWindow as Window & Record<string, unknown>;
  const value = target[WORKSHOP_TAVERN_RUNTIME_KEY];
  if (value === undefined) return undefined;
  const runtime = readOwnedDaoyuanWorkshopRuntime(value);
  if (runtime === null) {
    throw new TypeError('Workshop runtime global is already owned');
  }
  return runtime;
}

function assertPublicApiOwnership(
  targetWindow: Window,
  runtime: DaoyuanWorkshopRuntime | undefined,
): void {
  const existing = (targetWindow as Window & Record<string, unknown>)[
    DAOYUAN_WORKSHOP_PUBLIC_API_KEY
  ];
  if (existing !== undefined && existing !== runtime?.api) {
    throw new TypeError('Workshop public API is already owned');
  }
}

function publishPublicApi(
  targetWindow: Window,
  runtime: DaoyuanWorkshopRuntime,
  initializeGlobal: InitializeGlobal,
): void {
  const target = targetWindow as Window & Record<string, unknown>;
  const previous = target[DAOYUAN_WORKSHOP_PUBLIC_API_KEY];
  if (previous !== undefined && previous !== runtime.api) {
    throw new TypeError('Workshop public API is already owned');
  }
  const firstPublication = previous === undefined;
  try {
    initializeGlobal(DAOYUAN_WORKSHOP_PUBLIC_API_KEY, runtime.api);
    if (target[DAOYUAN_WORKSHOP_PUBLIC_API_KEY] !== runtime.api) {
      throw new TypeError('Workshop public API publication failed');
    }
    if (firstPublication) {
      notifyWorkshopEntryIndexStateChanged(targetWindow);
    }
  } catch (error) {
    if (
      firstPublication
      && target[DAOYUAN_WORKSHOP_PUBLIC_API_KEY] === runtime.api
    ) {
      delete target[DAOYUAN_WORKSHOP_PUBLIC_API_KEY];
    }
    throw error;
  }
}

async function waitForHostApi(
  targetWindow: Window,
): Promise<DaoyuanWorkshopRuntime> {
  const deadline = Date.now() + CONTROLLER_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const runtime = hostRuntime(targetWindow);
    if (runtime) return runtime;
    await new Promise((resolve) => setTimeout(resolve, CONTROLLER_READY_POLL_MS));
  }
  throw new Error('DaoYuan Workshop controller did not become ready');
}

export async function bootstrapWorkshopTavern(
  options: BootstrapOptions,
): Promise<DaoyuanWorkshopRuntime> {
  const initializeGlobal = requireInitializeGlobal(options.initializeGlobal);
  const targetWindow = findParent(options.sourceWindow);
  if (!targetWindow) {
    throw new TypeError('Accessible SillyTavern parent window was not found');
  }
  const existing = hostRuntime(targetWindow);
  assertPublicApiOwnership(targetWindow, existing);
  (targetWindow as Window & Record<string, unknown>)[WORKSHOP_TAVERN_BRIDGE_KEY] =
    createWorkshopTavernOwnerBridge(options.sourceWindow);

  existing?.registerBridge(options.registration);
  const runtime = existing
    ?? await (async () => {
      await injectWindowModule(
        targetWindow,
        `import { installWorkshopTavernController } from ${JSON.stringify(options.moduleUrl)}; installWorkshopTavernController();`,
        { daoyuanWorkshopController: '' },
      );
      return waitForHostApi(targetWindow);
    })();
  publishPublicApi(targetWindow, runtime, initializeGlobal);
  registerWorkshopSlashCommand(options.sourceWindow, runtime.open);
  registerWorkshopOpenButtonEvent(options.sourceWindow, runtime.open);
  return runtime;
}

/** Entrypoint-owned bootstrap: rejected setup is terminal and must stay visible locally. */
export function runWorkshopTavernBootstrap(options: BootstrapOptions): void {
  void bootstrapWorkshopTavern(options).catch((error: unknown) => {
    reportWorkshopTavernFailure('bootstrap', error);
  });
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
