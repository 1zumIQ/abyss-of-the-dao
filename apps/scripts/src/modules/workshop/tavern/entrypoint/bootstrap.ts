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

const CONTROLLER_READY_TIMEOUT_MS = 20_000;
const CONTROLLER_READY_POLL_MS = 50;
const WORLD_INFO_COMMIT_TIMEOUT_MS = 20_000;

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

const optionalBridgeFunctions = [
  'getCharacter',
  'getTavernVersion',
  'getTavernHelperVersion',
  'getExtensionType',
  'getExtensionStatus',
  'isInstalledExtension',
] as const;

type TavernEventSubscription = Readonly<{
  stop(): void;
}>;

type TavernEventOn = (
  event: string,
  listener: (...args: unknown[]) => void,
) => unknown;

type PersistedWorldbookReader = (worldbookName: string) => Promise<unknown>;

function subscribeTavernEvent(
  sourceWindow: Window,
  eventOn: TavernEventOn,
  event: string,
  listener: (...args: unknown[]) => void,
): TavernEventSubscription {
  const subscription = eventOn.call(sourceWindow, event, listener);
  if (
    typeof subscription !== 'object'
    || subscription === null
    || typeof (subscription as { stop?: unknown }).stop !== 'function'
  ) {
    throw new TypeError('JS-Slash-Runner event subscription is incompatible');
  }
  return Object.freeze({
    stop: (subscription as { stop(): void }).stop.bind(subscription),
  });
}

function createPersistedWorldbookReader(
  sourceWindow: Window,
): PersistedWorldbookReader {
  const source = sourceWindow as Window & Record<string, unknown>;
  const sillyTavern = source.SillyTavern;
  if (typeof sillyTavern !== 'object' || sillyTavern === null) {
    throw new TypeError('SillyTavern context is unavailable');
  }
  const getContext = (sillyTavern as { getContext?: unknown }).getContext;
  if (typeof getContext !== 'function') {
    throw new TypeError('SillyTavern request context is unavailable');
  }
  return async (worldbookName): Promise<unknown> => {
    const context = getContext.call(sillyTavern) as {
      getRequestHeaders?: unknown;
    } | null;
    const getRequestHeaders = context?.getRequestHeaders;
    if (typeof getRequestHeaders !== 'function') {
      throw new TypeError('SillyTavern request headers are unavailable');
    }
    const response = await sourceWindow.fetch('/api/worldinfo/get', {
      method: 'POST',
      headers: getRequestHeaders.call(context) as HeadersInit,
      body: JSON.stringify({ name: worldbookName }),
      cache: 'no-cache',
    });
    if (!response.ok) {
      throw new Error('SillyTavern Worldbook persistence read failed');
    }
    return await response.json();
  };
}

function createTargetWorldbookReader(
  sourceWindow: Window,
): PersistedWorldbookReader {
  const source = sourceWindow as Window & Record<string, unknown>;
  const sillyTavern = source.SillyTavern;
  if (typeof sillyTavern !== 'object' || sillyTavern === null) {
    throw new TypeError('SillyTavern context is unavailable');
  }
  const getContext = (sillyTavern as { getContext?: unknown }).getContext;
  if (typeof getContext !== 'function') {
    throw new TypeError('SillyTavern request context is unavailable');
  }
  return async (worldbookName): Promise<unknown> => {
    const context = getContext.call(sillyTavern) as {
      loadWorldInfo?: unknown;
    } | null;
    const loadWorldInfo = context?.loadWorldInfo;
    if (typeof loadWorldInfo !== 'function') {
      throw new TypeError('SillyTavern Worldbook cache is unavailable');
    }
    const read = loadWorldInfo as (name: string) => unknown;
    const data: unknown = await read.call(context, worldbookName);
    if (data === undefined || data === null) {
      throw new Error('SillyTavern Worldbook target is unavailable');
    }
    return data;
  };
}

function sameJson(left: unknown, right: unknown): boolean {
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

function durableWorldbookWriter(
  sourceWindow: Window,
  eventOn: TavernEventOn,
  write: (...args: unknown[]) => unknown,
  readTargetWorldbook: PersistedWorldbookReader,
  readPersistedWorldbook: PersistedWorldbookReader,
): (...args: unknown[]) => Promise<unknown> {
  return async (...args: unknown[]): Promise<unknown> => {
    const worldbookName = args[0];
    const targetEntries = args[1];
    if (typeof worldbookName !== 'string') {
      throw new TypeError('Workshop Worldbook name is invalid');
    }
    if (!Array.isArray(targetEntries)) {
      throw new TypeError('Workshop Worldbook entries are invalid');
    }
    let targetData: unknown;
    let targetCaptured = false;
    let commit: ((data: unknown) => void) | undefined;
    const committed = new Promise<unknown>((resolve) => {
      commit = resolve;
    });
    const subscription = subscribeTavernEvent(
      sourceWindow,
      eventOn,
      'worldinfo_updated',
      (updatedName, data) => {
        if (
          targetCaptured
          && updatedName === worldbookName
          && sameJson(data, targetData)
        ) {
          commit?.(data);
        }
      },
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          const result = await write.apply(sourceWindow, args);
          targetData = await readTargetWorldbook(worldbookName);
          targetCaptured = true;
          const committedData = await committed;
          const persistedData = await readPersistedWorldbook(worldbookName);
          if (!sameJson(persistedData, committedData)) {
            throw new Error('SillyTavern Worldbook persistence mismatch');
          }
          return result;
        })(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error('SillyTavern Worldbook commit timed out'));
          }, WORLD_INFO_COMMIT_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      subscription.stop();
    }
  };
}

function findParent(sourceWindow: Window): Window | undefined {
  return findAccessibleParentWindow(
    sourceWindow,
    (candidate) => candidate.document?.querySelector('#chat') !== null,
  );
}

export function createWorkshopTavernBridge(
  sourceWindow: Window,
): Readonly<Record<string, unknown>> {
  const source = sourceWindow as Window & Record<string, unknown>;
  const bridge: Record<string, unknown> = {};
  for (const name of requiredBridgeFunctions) {
    const candidate = source[name];
    if (typeof candidate !== 'function') {
      throw new TypeError(`JS-Slash-Runner capability is missing: ${name}`);
    }
    bridge[name] = candidate.bind(sourceWindow);
  }
  for (const name of optionalBridgeFunctions) {
    const candidate = source[name];
    if (typeof candidate === 'function') {
      bridge[name] = candidate.bind(sourceWindow);
    }
  }
  const eventOnCandidate = source.eventOn;
  if (typeof eventOnCandidate !== 'function') {
    throw new TypeError('JS-Slash-Runner capability is missing: eventOn');
  }
  const eventOn = eventOnCandidate as TavernEventOn;
  const createOrReplaceWorldbookCandidate = source.createOrReplaceWorldbook;
  if (typeof createOrReplaceWorldbookCandidate !== 'function') {
    throw new TypeError(
      'JS-Slash-Runner capability is missing: createOrReplaceWorldbook',
    );
  }
  const createOrReplaceWorldbook = createOrReplaceWorldbookCandidate as (
    ...args: unknown[]
  ) => unknown;
  bridge.createOrReplaceWorldbook = durableWorldbookWriter(
    sourceWindow,
    eventOn,
    createOrReplaceWorldbook,
    createTargetWorldbookReader(sourceWindow),
    createPersistedWorldbookReader(sourceWindow),
  );
  bridge.onChatChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop chat listener must be a function');
    }
    return subscribeTavernEvent(
      sourceWindow,
      eventOn,
      'chat_id_changed',
      listener as (...args: unknown[]) => void,
    );
  };
  return Object.freeze(bridge);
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
    createWorkshopTavernBridge(options.sourceWindow);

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
