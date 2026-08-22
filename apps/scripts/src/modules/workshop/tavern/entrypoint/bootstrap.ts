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

type SillyTavernContext = Record<string, unknown>;

type CharacterRegexMutation = Readonly<{
  removeIds: readonly string[];
  updates: readonly Readonly<{
    id: string;
    scriptName: string;
    mode: 'merge' | 'replace';
    fields: Readonly<Record<string, unknown>>;
  }>[];
}>;

type WorldbookEnabledChange = Readonly<{
  uid: number;
  expectedEnabled: boolean;
  enabled: boolean;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getSillyTavernContext(sourceWindow: Window): SillyTavernContext {
  const source = sourceWindow as Window & Record<string, unknown>;
  const sillyTavern = source.SillyTavern;
  if (!isRecord(sillyTavern)) {
    throw new TypeError('SillyTavern context is unavailable');
  }
  const getContext = sillyTavern.getContext;
  if (typeof getContext !== 'function') {
    throw new TypeError('SillyTavern context is unavailable');
  }
  const context: unknown = getContext.call(sillyTavern);
  if (!isRecord(context)) {
    throw new TypeError('SillyTavern context is unavailable');
  }
  return context;
}

function cloneHostValue<T>(sourceWindow: Window, value: T): T {
  try {
    const clone = (sourceWindow as Window & Record<string, unknown>)
      .structuredClone;
    if (typeof clone === 'function') {
      return clone.call(sourceWindow, value) as T;
    }
    return structuredClone(value);
  } catch {
    throw new TypeError('SillyTavern host data is incompatible');
  }
}

function getCurrentCharacterRegexState(sourceWindow: Window): Readonly<{
  context: SillyTavernContext;
  characterId: string | number;
  regexes: unknown[];
}> {
  const context = getSillyTavernContext(sourceWindow);
  const characterId = context.characterId;
  if (
    (typeof characterId !== 'string' && typeof characterId !== 'number')
    || (typeof characterId === 'number' && !Number.isFinite(characterId))
  ) {
    throw new TypeError('SillyTavern character is unavailable');
  }
  const characters = context.characters;
  if (!isRecord(characters) && !Array.isArray(characters)) {
    throw new TypeError('SillyTavern character is unavailable');
  }
  const character: unknown = (
    characters as unknown as Record<string | number, unknown>
  )[characterId];
  if (!isRecord(character)) {
    throw new TypeError('SillyTavern character is unavailable');
  }
  const data = character.data;
  const extensions = isRecord(data) ? data.extensions : undefined;
  const regexes = isRecord(extensions)
    ? extensions.regex_scripts
    : undefined;
  if (!Array.isArray(regexes)) {
    throw new TypeError('SillyTavern character Regex data is incompatible');
  }
  return { context, characterId, regexes };
}

function parseCharacterRegexMutation(input: unknown): CharacterRegexMutation {
  if (!isRecord(input) || !Array.isArray(input.removeIds)
    || !Array.isArray(input.updates)) {
    throw new TypeError('Workshop character Regex mutation is invalid');
  }
  const removeIds = input.removeIds;
  if (removeIds.some((id) => typeof id !== 'string')) {
    throw new TypeError('Workshop character Regex mutation is invalid');
  }
  if (new Set(removeIds).size !== removeIds.length) {
    throw new TypeError('Workshop character Regex mutation is invalid');
  }
  const updates = input.updates.map((update): CharacterRegexMutation['updates'][number] => {
    if (
      !isRecord(update)
      || typeof update.id !== 'string'
      || typeof update.scriptName !== 'string'
      || (update.mode !== 'merge' && update.mode !== 'replace')
      || !isRecord(update.fields)
      || ('id' in update.fields && update.fields.id !== update.id)
      || (
        'scriptName' in update.fields
        && update.fields.scriptName !== update.scriptName
      )
    ) {
      throw new TypeError('Workshop character Regex mutation is invalid');
    }
    return {
      id: update.id,
      scriptName: update.scriptName,
      mode: update.mode,
      fields: update.fields,
    };
  });
  if (new Set(updates.map(({ id }) => id)).size !== updates.length) {
    throw new TypeError('Workshop character Regex mutation is invalid');
  }
  return { removeIds, updates };
}

function parseWorldbookEnabledChanges(
  input: unknown,
): readonly WorldbookEnabledChange[] {
  if (!Array.isArray(input)) {
    throw new TypeError('Workshop Worldbook changes are invalid');
  }
  const changes = input.map((change): WorldbookEnabledChange => {
    if (
      !isRecord(change)
      || !Number.isSafeInteger(change.uid)
      || typeof change.expectedEnabled !== 'boolean'
      || typeof change.enabled !== 'boolean'
    ) {
      throw new TypeError('Workshop Worldbook changes are invalid');
    }
    return {
      uid: change.uid as number,
      expectedEnabled: change.expectedEnabled,
      enabled: change.enabled,
    };
  });
  if (new Set(changes.map(({ uid }) => uid)).size !== changes.length) {
    throw new TypeError('Workshop Worldbook changes are invalid');
  }
  return changes;
}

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

async function withDurableWorldbookConfirmation<T>(
  sourceWindow: Window,
  eventOn: TavernEventOn,
  readPersistedWorldbook: PersistedWorldbookReader,
  worldbookName: string,
  operation: (captureTarget: (data: unknown) => void) => Promise<T>,
): Promise<T> {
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
        const result = await operation((data) => {
          targetData = data;
          targetCaptured = true;
        });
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
    return withDurableWorldbookConfirmation(
      sourceWindow,
      eventOn,
      readPersistedWorldbook,
      worldbookName,
      async (captureTarget) => {
        const result = await write.apply(sourceWindow, args);
        captureTarget(await readTargetWorldbook(worldbookName));
        return result;
      },
    );
  };
}

function getWorkshopCharacterRegexes(sourceWindow: Window): unknown[] {
  const { regexes } = getCurrentCharacterRegexState(sourceWindow);
  return cloneHostValue(sourceWindow, regexes);
}

async function mutateWorkshopCharacterRegexes(
  sourceWindow: Window,
  input: unknown,
): Promise<void> {
  const mutation = parseCharacterRegexMutation(input);
  const { context, characterId, regexes } = getCurrentCharacterRegexState(
    sourceWindow,
  );
  const writeExtensionField = context.writeExtensionField;
  if (typeof writeExtensionField !== 'function') {
    throw new TypeError('SillyTavern character writer is unavailable');
  }
  const nextRaw = cloneHostValue(sourceWindow, regexes);
  const currentRaw: (Record<string, unknown> & { id: string })[] = [];
  for (const raw of nextRaw) {
    if (!isRecord(raw) || typeof raw.id !== 'string') {
      throw new TypeError('SillyTavern character Regex data is incompatible');
    }
    currentRaw.push({ ...raw, id: raw.id });
  }

  const removedIds = new Set(mutation.removeIds);
  for (const id of removedIds) {
    if (currentRaw.filter((raw) => raw.id === id).length !== 1) {
      throw new TypeError('Workshop character Regex mutation is incompatible');
    }
  }
  const retainedRaw = currentRaw.filter((raw) => (
    !removedIds.has(raw.id)
  ));
  for (const update of mutation.updates) {
    const indexes = retainedRaw.flatMap((raw, index) => (
      raw.id === update.id ? [index] : []
    ));
    if (indexes.length > 1) {
      throw new TypeError('Workshop character Regex mutation is incompatible');
    }
    const index = indexes[0] ?? -1;
    const fields = cloneHostValue(sourceWindow, update.fields);
    if (update.mode === 'merge') {
      if (index < 0) {
        throw new TypeError('Workshop character Regex mutation is incompatible');
      }
      const existing = retainedRaw[index];
      if (existing.scriptName !== update.scriptName) {
        throw new TypeError('Workshop character Regex mutation is incompatible');
      }
      retainedRaw[index] = {
        ...existing,
        ...fields,
        id: update.id,
        scriptName: update.scriptName,
      };
      continue;
    }
    const replacement = {
      ...fields,
      id: update.id,
      scriptName: update.scriptName,
    };
    if (index < 0) {
      retainedRaw.push(replacement);
    } else {
      retainedRaw[index] = replacement;
    }
  }

  await writeExtensionField.call(
    context,
    String(characterId),
    'regex_scripts',
    retainedRaw,
  );
  const reloadCurrentChat = context.reloadCurrentChat;
  if (typeof reloadCurrentChat === 'function') {
    await reloadCurrentChat.call(context);
  }
}

async function setWorkshopWorldbookEntriesEnabled(
  sourceWindow: Window,
  eventOn: TavernEventOn,
  readPersistedWorldbook: PersistedWorldbookReader,
  name: unknown,
  input: unknown,
): Promise<void> {
  if (typeof name !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  const changes = parseWorldbookEnabledChanges(input);
  const context = getSillyTavernContext(sourceWindow);
  const loadWorldInfo = context.loadWorldInfo;
  const saveWorldInfo = context.saveWorldInfo;
  const reloadWorldInfoEditor = context.reloadWorldInfoEditor;
  if (
    typeof loadWorldInfo !== 'function'
    || typeof saveWorldInfo !== 'function'
    || typeof reloadWorldInfoEditor !== 'function'
  ) {
    throw new TypeError('SillyTavern Worldbook writer is unavailable');
  }
  const currentData: unknown = await loadWorldInfo.call(context, name);
  if (!isRecord(currentData) || !isRecord(currentData.entries)) {
    throw new TypeError('SillyTavern Worldbook data is incompatible');
  }

  const targetKeys = new Map<number, string>();
  const rawEntries = Object.entries(currentData.entries);
  for (const change of changes) {
    const matches = rawEntries.filter(([, entry]) => (
      isRecord(entry) && entry.uid === change.uid
    ));
    if (matches.length !== 1) {
      throw new TypeError('SillyTavern Worldbook data is incompatible');
    }
    const [key, entry] = matches[0];
    if (!isRecord(entry)) {
      throw new TypeError('SillyTavern Worldbook data is incompatible');
    }
    const currentEnabled = !entry.disable;
    if (currentEnabled !== change.expectedEnabled) {
      throw new TypeError('SillyTavern Worldbook state changed');
    }
    targetKeys.set(change.uid, key);
  }

  const targetData = cloneHostValue(sourceWindow, currentData);
  if (!isRecord(targetData.entries)) {
    throw new TypeError('SillyTavern Worldbook data is incompatible');
  }
  for (const change of changes) {
    const key = targetKeys.get(change.uid);
    if (key === undefined) {
      throw new TypeError('SillyTavern Worldbook data is incompatible');
    }
    const target = targetData.entries[key];
    if (!isRecord(target)) {
      throw new TypeError('SillyTavern Worldbook data is incompatible');
    }
    target.disable = !change.enabled;
  }

  await withDurableWorldbookConfirmation(
    sourceWindow,
    eventOn,
    readPersistedWorldbook,
    name,
    async (captureTarget) => {
      captureTarget(targetData);
      await saveWorldInfo.call(context, name, targetData);
      await reloadWorldInfoEditor.call(context, name);
    },
  );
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
  const readPersistedWorldbook = createPersistedWorldbookReader(sourceWindow);
  bridge.createOrReplaceWorldbook = durableWorldbookWriter(
    sourceWindow,
    eventOn,
    createOrReplaceWorldbook,
    createTargetWorldbookReader(sourceWindow),
    readPersistedWorldbook,
  );
  bridge.getWorkshopCharacterRegexes = () => (
    getWorkshopCharacterRegexes(sourceWindow)
  );
  bridge.mutateWorkshopCharacterRegexes = (input: unknown) => (
    mutateWorkshopCharacterRegexes(sourceWindow, input)
  );
  bridge.setWorkshopWorldbookEntriesEnabled = (
    name: unknown,
    changes: unknown,
  ) => setWorkshopWorldbookEntriesEnabled(
    sourceWindow,
    eventOn,
    readPersistedWorldbook,
    name,
    changes,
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
