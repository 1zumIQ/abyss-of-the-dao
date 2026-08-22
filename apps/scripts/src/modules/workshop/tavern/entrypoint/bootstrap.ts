import {
  findAccessibleParentWindow,
  injectWindowModule,
} from '@/platform/embedded/loader';
import {
  WORKSHOP_TAVERN_BRIDGE_KEY,
  DAOYUAN_WORKSHOP_PUBLIC_API_KEY,
  WORKSHOP_TAVERN_RUNTIME_KEY,
  WORKSHOP_TAVERN_RUNTIME_PUBLIC_API_OWNER,
  type DaoyuanWorkshopRuntime,
  type WorkshopTavernRuntimeRegistration,
} from '../runtime/contracts';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { registerWorkshopOpenButton } from './open-button';
import { reportWorkshopTavernFailure } from '../runtime/console-diagnostics';

const CONTROLLER_READY_TIMEOUT_MS = 20_000;
const CONTROLLER_READY_POLL_MS = 50;

type BootstrapOptions = Readonly<{
  sourceWindow: Window;
  moduleUrl: string;
  registration: WorkshopTavernRuntimeRegistration;
}>;

function findParent(sourceWindow: Window): Window | undefined {
  return findAccessibleParentWindow(
    sourceWindow,
    (candidate) => candidate.document?.querySelector('#chat') !== null,
  );
}

function hostApi(targetWindow: Window): DaoyuanWorkshopRuntime | undefined {
  const target = targetWindow as Window & Record<string, unknown>;
  const value = target[WORKSHOP_TAVERN_RUNTIME_KEY];
  const publicApi = target[DAOYUAN_WORKSHOP_PUBLIC_API_KEY];
  if (
    typeof value !== 'object'
    || value === null
    || typeof publicApi !== 'object'
    || publicApi === null
    || !Object.isFrozen(value)
    || !Object.isFrozen(publicApi)
    || (value as Record<PropertyKey, unknown>)[
      WORKSHOP_TAVERN_RUNTIME_PUBLIC_API_OWNER
    ] !== publicApi
    || typeof (value as { registerBridge?: unknown }).registerBridge
      !== 'function'
  ) {
    return undefined;
  }
  return value as DaoyuanWorkshopRuntime;
}

async function waitForHostApi(
  targetWindow: Window,
): Promise<DaoyuanWorkshopRuntime> {
  const deadline = Date.now() + CONTROLLER_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const api = hostApi(targetWindow);
    if (api) return api;
    await new Promise((resolve) => setTimeout(resolve, CONTROLLER_READY_POLL_MS));
  }
  throw new Error('DaoYuan Workshop controller did not become ready');
}

export async function bootstrapWorkshopTavern(
  options: BootstrapOptions,
): Promise<DaoyuanWorkshopRuntime> {
  const targetWindow = findParent(options.sourceWindow);
  if (!targetWindow) {
    throw new TypeError('Accessible SillyTavern parent window was not found');
  }
  (targetWindow as Window & Record<string, unknown>)[WORKSHOP_TAVERN_BRIDGE_KEY] =
    createWorkshopTavernOwnerBridge(options.sourceWindow);

  const existing = hostApi(targetWindow);
  existing?.registerBridge(options.registration);
  const api = existing
    ?? await (async () => {
      await injectWindowModule(
        targetWindow,
        `import ${JSON.stringify(options.moduleUrl)};`,
        { daoyuanWorkshopController: '' },
      );
      return waitForHostApi(targetWindow);
    })();
  registerWorkshopOpenButton(() => api.open());
  return api;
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
