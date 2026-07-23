import {
  findAccessibleParentWindow,
  injectWindowModule,
} from '@/platform/embedded/loader';
import {
  WORKSHOP_TAVERN_BRIDGE_KEY,
  WORKSHOP_TAVERN_HOST_API_KEY,
  type WorkshopTavernHostApi,
  type WorkshopTavernRuntimeRegistration,
} from '../runtime/contracts';

const CONTROLLER_READY_TIMEOUT_MS = 20_000;
const CONTROLLER_READY_POLL_MS = 50;

type BootstrapOptions = Readonly<{
  sourceWindow: Window;
  moduleUrl: string;
  registration: WorkshopTavernRuntimeRegistration;
}>;

const requiredBridgeFunctions = [
  'getCurrentCharacterId',
  'getCurrentCharacterName',
  'getWorldbookNames',
  'getCharWorldbookNames',
  'getWorldbook',
  'getTavernRegexes',
  'replaceTavernRegexes',
  'createOrReplaceWorldbook',
  'rebindCharWorldbooks',
] as const;

function findParent(sourceWindow: Window): Window | undefined {
  return findAccessibleParentWindow(
    sourceWindow,
    (candidate) => candidate.document?.querySelector('#chat') !== null,
  );
}

function createBridge(sourceWindow: Window): Readonly<Record<string, unknown>> {
  const source = sourceWindow as Window & Record<string, unknown>;
  const bridge: Record<string, unknown> = {};
  for (const name of requiredBridgeFunctions) {
    const candidate = source[name];
    if (typeof candidate !== 'function') {
      throw new TypeError(`JS-Slash-Runner capability is missing: ${name}`);
    }
    bridge[name] = candidate.bind(sourceWindow);
  }
  return Object.freeze(bridge);
}

function hostApi(targetWindow: Window): WorkshopTavernHostApi | undefined {
  const value = (targetWindow as Window & {
    [WORKSHOP_TAVERN_HOST_API_KEY]?: WorkshopTavernHostApi;
  })[WORKSHOP_TAVERN_HOST_API_KEY];
  return typeof value?.registerBridge === 'function' ? value : undefined;
}

async function waitForHostApi(targetWindow: Window): Promise<WorkshopTavernHostApi> {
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
): Promise<WorkshopTavernHostApi> {
  const targetWindow = findParent(options.sourceWindow);
  if (!targetWindow) {
    throw new TypeError('Accessible SillyTavern parent window was not found');
  }
  (targetWindow as Window & Record<string, unknown>)[WORKSHOP_TAVERN_BRIDGE_KEY] =
    createBridge(options.sourceWindow);

  const existing = hostApi(targetWindow);
  if (existing) {
    existing.registerBridge(options.registration);
    return existing;
  }
  await injectWindowModule(
    targetWindow,
    `import ${JSON.stringify(options.moduleUrl)};`,
    { daoyuanWorkshopController: '' },
  );
  return waitForHostApi(targetWindow);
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
