import { z } from 'zod';

const WORLD_INFO_COMMIT_TIMEOUT_MS = 20_000;
const MUTATION_CONFLICT_CODE = 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT';
const SETTINGS_SNAPSHOT_MAX_BYTES = 16 * 1024 * 1024;

const persistedSettingsEnvelopeSchema = z.object({
  settings: z.string(),
});

const persistedCharacterBindingsSchema = z.object({
  world_info_settings: z.object({
    world_info: z.object({
      charLore: z.array(z.object({
        name: z.string().max(1_024),
        extraBooks: z.array(z.string().max(1_024)).max(256).optional(),
      }).passthrough()).max(4_096).optional(),
    }).passthrough(),
  }).passthrough(),
}).passthrough();

/**
 * The only module allowed to translate Workshop mutations into Tavern-owned
 * raw writes. It intentionally keeps the host's unmodelled fields opaque and
 * performs every precondition check at the last possible owner boundary.
 */

const requiredBridgeFunctions = [
  'getCurrentCharacterId',
  'getCurrentCharacterName',
  'getWorldbookNames',
  'getCharWorldbookNames',
  'getWorldbook',
  'getTavernRegexes',
  'createOrReplaceWorldbook',
] as const;

const requiredOwnerFunctions = [
  ...requiredBridgeFunctions,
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

type TavernSettingsWriter = () => Promise<void>;

type SillyTavernContext = Record<string, unknown>;

type CharacterSessionIndex = string | number;

type CharacterRegexTarget = Readonly<{
  sessionIndex: CharacterSessionIndex;
  avatar: string;
}>;

type CharacterRegexCapture = Readonly<{
  target: CharacterRegexTarget;
  rawRegexes: readonly unknown[];
}>;

type CharacterRegexMutation = Readonly<{
  target: CharacterRegexTarget;
  expectedRawRegexes: readonly unknown[];
  removals: readonly Readonly<{
    id: string;
    scriptName: string;
    expected: Readonly<Record<string, unknown>>;
  }>[];
  updates: readonly Readonly<{
    id: string;
    scriptName: string;
    expectedScriptName: string | null;
    expected: Readonly<Record<string, unknown>> | null;
    mode: 'merge' | 'replace';
    fields: Readonly<Record<string, unknown>>;
  }>[];
  managedOrderIds: readonly string[];
}>;

type WorldbookEnabledChange = Readonly<{
  uid: number;
  expectedEnabled: boolean;
  enabled: boolean;
}>;

type CharacterWorldbookBindings = Readonly<{
  primary: string | null;
  additional: readonly string[];
}>;

type WorkshopWorldbookState =
  | Readonly<{ status: 'absent' }>
  | Readonly<{ status: 'present'; raw: unknown }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function throwMutationConflict(message: string): never {
  throw Object.assign(new TypeError(message), {
    code: MUTATION_CONFLICT_CODE,
  });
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
  avatar: string;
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
  if (typeof character.avatar !== 'string' || character.avatar.length === 0) {
    throw new TypeError('SillyTavern character is unavailable');
  }
  const data = character.data;
  const extensions = isRecord(data) ? data.extensions : undefined;
  const scopedRegexes = isRecord(extensions)
    && Object.prototype.hasOwnProperty.call(extensions, 'regex_scripts')
    ? extensions.regex_scripts
    : [];
  const regexes = Array.isArray(scopedRegexes) ? scopedRegexes : [];
  return { context, characterId, avatar: character.avatar, regexes };
}

function parseCharacterRegexMutation(input: unknown): CharacterRegexMutation {
  if (
    !isRecord(input)
    || !isRecord(input.target)
    || (
      typeof input.target.sessionIndex !== 'string'
      && typeof input.target.sessionIndex !== 'number'
    )
    || (
      typeof input.target.sessionIndex === 'number'
      && !Number.isFinite(input.target.sessionIndex)
    )
    || typeof input.target.avatar !== 'string'
    || input.target.avatar.length === 0
    || !Array.isArray(input.expectedRawRegexes)
    || !Array.isArray(input.removals)
    || !Array.isArray(input.updates)
    || !Array.isArray(input.managedOrderIds)
  ) {
    throw new TypeError('Workshop character Regex mutation is invalid');
  }
  const removals = input.removals.map((removal): CharacterRegexMutation['removals'][number] => {
    if (
      !isRecord(removal)
      || typeof removal.id !== 'string'
      || typeof removal.scriptName !== 'string'
      || !isRecord(removal.expected)
    ) {
      throw new TypeError('Workshop character Regex mutation is invalid');
    }
    return {
      id: removal.id,
      scriptName: removal.scriptName,
      expected: removal.expected,
    };
  });
  if (new Set(removals.map(({ id }) => id)).size !== removals.length) {
    throw new TypeError('Workshop character Regex mutation is invalid');
  }
  const updates = input.updates.map((update): CharacterRegexMutation['updates'][number] => {
    if (
      !isRecord(update)
      || typeof update.id !== 'string'
      || typeof update.scriptName !== 'string'
      || (update.expected !== null && !isRecord(update.expected))
      || (
        update.expected === null
          ? update.expectedScriptName !== null
          : typeof update.expectedScriptName !== 'string'
      )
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
    const expectedScriptName = typeof update.expectedScriptName === 'string'
      ? update.expectedScriptName
      : null;
    return {
      id: update.id,
      scriptName: update.scriptName,
      expectedScriptName,
      expected: update.expected,
      mode: update.mode,
      fields: update.fields,
    };
  });
  const managedOrderIds = input.managedOrderIds;
  const mutationIds = [
    ...removals.map(({ id }) => id),
    ...updates.map(({ id }) => id),
  ];
  if (
    new Set(updates.map(({ id }) => id)).size !== updates.length
    || new Set(mutationIds).size !== mutationIds.length
    || managedOrderIds.some((id) => typeof id !== 'string')
    || new Set(managedOrderIds).size !== managedOrderIds.length
    || managedOrderIds.some((id) => !updates.some((update) => update.id === id))
  ) {
    throw new TypeError('Workshop character Regex mutation is invalid');
  }
  return {
    target: {
      sessionIndex: input.target.sessionIndex,
      avatar: input.target.avatar,
    },
    expectedRawRegexes: input.expectedRawRegexes,
    removals,
    updates,
    managedOrderIds,
  };
}

function sameHostValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => sameHostValue(value, right[index]));
  }
  if (!isRecord(left) || !isRecord(right)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key) => (
      Object.prototype.hasOwnProperty.call(right, key)
      && sameHostValue(left[key], right[key])
    ));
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

function parseCharacterWorldbookBindings(
  input: unknown,
): CharacterWorldbookBindings {
  if (
    !isRecord(input)
    || (input.primary !== null && typeof input.primary !== 'string')
    || !Array.isArray(input.additional)
    || input.additional.some((name) => typeof name !== 'string')
  ) {
    throw new TypeError('Workshop character bindings are invalid');
  }
  return {
    primary: input.primary,
    additional: input.additional,
  } as CharacterWorldbookBindings;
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

async function readWorkshopWorldbookState(
  sourceWindow: Window,
  readTargetWorldbook: PersistedWorldbookReader,
  worldbookName: string,
): Promise<WorkshopWorldbookState> {
  const source = sourceWindow as Window & Record<string, unknown>;
  const getWorldbookNames = source.getWorldbookNames;
  if (typeof getWorldbookNames !== 'function') {
    throw new TypeError('SillyTavern Worldbook names are unavailable');
  }
  const rawNames: unknown = await getWorldbookNames.call(sourceWindow);
  if (
    !Array.isArray(rawNames)
    || rawNames.some((name) => typeof name !== 'string')
  ) {
    throw new TypeError('SillyTavern Worldbook names are incompatible');
  }
  const matches = rawNames.filter((name) => name === worldbookName);
  if (matches.length > 1) {
    throw new TypeError('SillyTavern Worldbook names are incompatible');
  }
  if (matches.length === 0) return { status: 'absent' };
  return {
    status: 'present',
    raw: await readTargetWorldbook(worldbookName),
  };
}

async function getWorkshopWorldbookRaw(
  sourceWindow: Window,
  readTargetWorldbook: PersistedWorldbookReader,
  worldbookName: unknown,
): Promise<unknown | null> {
  if (typeof worldbookName !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  const state = await readWorkshopWorldbookState(
    sourceWindow,
    readTargetWorldbook,
    worldbookName,
  );
  if (state.status === 'absent') return null;
  if (!isRecord(state.raw)) {
    throw new TypeError('SillyTavern Worldbook data is incompatible');
  }
  return cloneHostValue(sourceWindow, state.raw);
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
): (
  worldbookName: unknown,
  targetEntries: unknown,
  options: unknown,
  expectedRaw: unknown,
) => Promise<unknown> {
  return async (
    worldbookName,
    targetEntries,
    options,
    expectedRaw,
  ): Promise<unknown> => {
    if (typeof worldbookName !== 'string') {
      throw new TypeError('Workshop Worldbook name is invalid');
    }
    if (!Array.isArray(targetEntries)) {
      throw new TypeError('Workshop Worldbook entries are invalid');
    }
    if (expectedRaw !== null && !isRecord(expectedRaw)) {
      throw new TypeError('Workshop Worldbook precondition is invalid');
    }
    return withDurableWorldbookConfirmation(
      sourceWindow,
      eventOn,
      readPersistedWorldbook,
      worldbookName,
      async (captureTarget) => {
        let state: WorkshopWorldbookState;
        try {
          state = await readWorkshopWorldbookState(
            sourceWindow,
            readTargetWorldbook,
            worldbookName,
          );
        } catch {
          throwMutationConflict('Workshop Worldbook target changed');
        }
        if (
          (expectedRaw === null && state.status !== 'absent')
          || (
            expectedRaw !== null
            && (
              state.status !== 'present'
              || !sameHostValue(state.raw, expectedRaw)
            )
          )
        ) {
          throwMutationConflict('Workshop Worldbook target changed');
        }
        const result = await write.call(
          sourceWindow,
          worldbookName,
          targetEntries,
          options,
        );
        captureTarget(await readTargetWorldbook(worldbookName));
        return result;
      },
    );
  };
}

function captureWorkshopCharacterRegexes(
  sourceWindow: Window,
): CharacterRegexCapture {
  const { characterId, avatar, regexes } = getCurrentCharacterRegexState(
    sourceWindow,
  );
  return Object.freeze({
    target: Object.freeze({ sessionIndex: characterId, avatar }),
    rawRegexes: Object.freeze(cloneHostValue(sourceWindow, regexes)),
  });
}

async function confirmCharacterRegexPersistence(
  sourceWindow: Window,
  context: SillyTavernContext,
  avatar: string,
  expected: readonly unknown[],
): Promise<void> {
  const persisted = await postTavernJson(
    sourceWindow,
    context,
    '/api/characters/get',
    { avatar_url: avatar },
  );
  if (!isRecord(persisted)) {
    throw new TypeError('SillyTavern character persistence was not confirmed');
  }
  const body = isRecord(persisted.data) ? persisted.data : persisted;
  const extensions = isRecord(body.extensions) ? body.extensions : undefined;
  const scopedRegexes = extensions?.regex_scripts;
  const regexes = Array.isArray(scopedRegexes) ? scopedRegexes : [];
  let persistedExpected: unknown;
  try {
    persistedExpected = JSON.parse(JSON.stringify(expected)) as unknown;
  } catch {
    throw new TypeError('SillyTavern character persistence was not confirmed');
  }
  if (!sameHostValue(regexes, persistedExpected)) {
    throw new TypeError('SillyTavern character persistence was not confirmed');
  }
}

async function postTavernJson(
  sourceWindow: Window,
  context: SillyTavernContext,
  pathname: string,
  body: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  const response = await postTavern(
    sourceWindow,
    context,
    pathname,
    body,
  );
  if (typeof response.json !== 'function') {
    throw new TypeError('SillyTavern persistence was not confirmed');
  }
  return response.json.call(response);
}

async function postTavern(
  sourceWindow: Window,
  context: SillyTavernContext,
  pathname: string,
  body: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const fetch = (sourceWindow as Window & Record<string, unknown>).fetch;
  const getRequestHeaders = context.getRequestHeaders;
  if (typeof fetch !== 'function' || typeof getRequestHeaders !== 'function') {
    throw new TypeError('SillyTavern persistence reader is unavailable');
  }
  const rawHeaders: unknown = getRequestHeaders.call(context);
  if (
    !isRecord(rawHeaders)
    || Object.values(rawHeaders).some((value) => typeof value !== 'string')
  ) {
    throw new TypeError('SillyTavern persistence reader is unavailable');
  }
  const headers = Object.fromEntries(Object.entries(rawHeaders)) as Record<
    string,
    string
  >;
  const response: unknown = await fetch.call(
    sourceWindow,
    pathname,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      cache: 'no-cache',
    },
  );
  if (
    !isRecord(response)
    || response.ok !== true
  ) {
    throw new TypeError('SillyTavern persistence was not confirmed');
  }
  return response;
}

function decodePersistedCharacterBindings(input: unknown): Readonly<{
  charLore: readonly Readonly<{
    name: string;
    extraBooks?: readonly string[];
  }>[];
}> {
  const envelopeResult = persistedSettingsEnvelopeSchema.safeParse(input);
  if (!envelopeResult.success) {
    throw new TypeError('SillyTavern settings persistence was not confirmed');
  }
  const envelope = envelopeResult.data;
  const bytes = new TextEncoder().encode(envelope.settings).byteLength;
  if (bytes === 0 || bytes > SETTINGS_SNAPSHOT_MAX_BYTES) {
    throw new TypeError('SillyTavern settings persistence was not confirmed');
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(envelope.settings) as unknown;
  } catch {
    throw new TypeError('SillyTavern settings persistence was not confirmed');
  }
  const settingsResult = persistedCharacterBindingsSchema.safeParse(decoded);
  if (!settingsResult.success) {
    throw new TypeError('SillyTavern settings persistence was not confirmed');
  }
  const settings = settingsResult.data;
  return { charLore: settings.world_info_settings.world_info.charLore ?? [] };
}

async function mutateWorkshopCharacterRegexes(
  sourceWindow: Window,
  input: unknown,
): Promise<void> {
  const mutation = parseCharacterRegexMutation(input);
  const { context, characterId, avatar, regexes } = getCurrentCharacterRegexState(
    sourceWindow,
  );
  if (
    !Object.is(characterId, mutation.target.sessionIndex)
    || avatar !== mutation.target.avatar
    || !sameHostValue(regexes, mutation.expectedRawRegexes)
  ) {
    throwMutationConflict('Workshop character Regex mutation is incompatible');
  }
  const nextRaw = cloneHostValue(sourceWindow, regexes);
  const currentRaw: (Record<string, unknown> & { id: string })[] = [];
  for (const raw of nextRaw) {
    if (!isRecord(raw) || typeof raw.id !== 'string') {
      throw new TypeError('SillyTavern character Regex data is incompatible');
    }
    currentRaw.push({ ...raw, id: raw.id });
  }

  const removedIds = new Set(mutation.removals.map(({ id }) => id));
  for (const removal of mutation.removals) {
    const matches = currentRaw.filter((raw) => (
      raw.id === removal.id || raw.scriptName === removal.scriptName
    ));
    if (
      matches.length !== 1
      || matches[0]!.id !== removal.id
      || matches[0]!.scriptName !== removal.scriptName
      || !sameHostValue(matches[0], removal.expected)
    ) {
      throwMutationConflict('Workshop character Regex mutation is incompatible');
    }
  }
  const retainedRaw = currentRaw.filter((raw) => (
    !removedIds.has(raw.id)
  ));
  for (const update of mutation.updates) {
    const indexes = retainedRaw.flatMap((raw, index) => (
      raw.id === update.id
        || raw.scriptName === (update.expectedScriptName ?? update.scriptName)
        ? [index]
        : []
    ));
    if (indexes.length > 1) {
      throwMutationConflict('Workshop character Regex mutation is incompatible');
    }
    const index = indexes[0] ?? -1;
    const fields = cloneHostValue(sourceWindow, update.fields);
    const existing = retainedRaw[index];
    if (update.expected === null) {
      if (
        existing !== undefined
        || retainedRaw.some((raw) => raw.scriptName === update.scriptName)
      ) {
        throwMutationConflict('Workshop character Regex mutation is incompatible');
      }
    } else if (
      existing === undefined
      || existing.id !== update.id
      || existing.scriptName !== update.expectedScriptName
      || !sameHostValue(existing, update.expected)
    ) {
      throwMutationConflict('Workshop character Regex mutation is incompatible');
    }
    if (update.mode === 'merge') {
      if (existing === undefined) {
        throwMutationConflict('Workshop character Regex mutation is incompatible');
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

  const orderedIds = new Set(mutation.managedOrderIds);
  const orderedRegexes = new Map(retainedRaw.flatMap((raw) => (
    orderedIds.has(raw.id) ? [[raw.id, raw] as const] : []
  )));
  if (orderedRegexes.size !== orderedIds.size) {
    throwMutationConflict('Workshop character Regex mutation is incompatible');
  }
  let orderIndex = 0;
  const orderedRaw = retainedRaw.map((raw) => {
    if (!orderedIds.has(raw.id)) return raw;
    const id = mutation.managedOrderIds[orderIndex++];
    const ordered = id === undefined ? undefined : orderedRegexes.get(id);
    if (ordered === undefined) {
      throwMutationConflict('Workshop character Regex mutation is incompatible');
    }
    return ordered;
  });

  await postTavern(
    sourceWindow,
    context,
    '/api/characters/merge-attributes',
    {
      avatar: mutation.target.avatar,
      data: { extensions: { regex_scripts: orderedRaw } },
    },
  );
  await confirmCharacterRegexPersistence(
    sourceWindow,
    context,
    mutation.target.avatar,
    orderedRaw,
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
  let currentData: unknown;
  try {
    currentData = await loadWorldInfo.call(context, name);
  } catch {
    throwMutationConflict('SillyTavern Worldbook target changed');
  }
  if (!isRecord(currentData) || !isRecord(currentData.entries)) {
    throwMutationConflict('SillyTavern Worldbook target changed');
  }

  const targetKeys = new Map<number, string>();
  const rawEntries = Object.entries(currentData.entries);
  for (const change of changes) {
    const matches = rawEntries.filter(([, entry]) => (
      isRecord(entry) && entry.uid === change.uid
    ));
    if (matches.length !== 1) {
      throwMutationConflict('SillyTavern Worldbook target changed');
    }
    const [key, entry] = matches[0];
    if (!isRecord(entry)) {
      throwMutationConflict('SillyTavern Worldbook target changed');
    }
    const currentEnabled = !entry.disable;
    if (currentEnabled !== change.expectedEnabled) {
      throwMutationConflict('SillyTavern Worldbook state changed');
    }
    targetKeys.set(change.uid, key);
  }

  const targetData = cloneHostValue(sourceWindow, currentData);
  if (!isRecord(targetData.entries)) {
    throwMutationConflict('SillyTavern Worldbook target changed');
  }
  for (const change of changes) {
    const key = targetKeys.get(change.uid);
    if (key === undefined) {
      throwMutationConflict('SillyTavern Worldbook target changed');
    }
    const target = targetData.entries[key];
    if (!isRecord(target)) {
      throwMutationConflict('SillyTavern Worldbook target changed');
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

async function rebindWorkshopCharacterWorldbooks(
  sourceWindow: Window,
  expectedCharacterId: unknown,
  expectedBindingsInput: unknown,
  targetBindingsInput: unknown,
  saveSettings: TavernSettingsWriter,
): Promise<void> {
  if (typeof expectedCharacterId !== 'string') {
    throw new TypeError('Workshop character binding target is invalid');
  }
  const expectedBindings = parseCharacterWorldbookBindings(
    expectedBindingsInput,
  );
  const targetBindings = parseCharacterWorldbookBindings(targetBindingsInput);
  const source = sourceWindow as Window & Record<string, unknown>;
  const getCurrentCharacterId = source.getCurrentCharacterId;
  const getCharWorldbookNames = source.getCharWorldbookNames;
  const rebindCharWorldbooks = source.rebindCharWorldbooks;
  if (
    typeof getCurrentCharacterId !== 'function'
    || typeof getCharWorldbookNames !== 'function'
    || typeof rebindCharWorldbooks !== 'function'
    || getCurrentCharacterId.call(sourceWindow) !== expectedCharacterId
  ) {
    throwMutationConflict('Workshop character binding target changed');
  }
  const currentBindings: unknown = getCharWorldbookNames.call(
    sourceWindow,
    'current',
  );
  if (!sameHostValue(currentBindings, expectedBindings)) {
    throwMutationConflict('Workshop character bindings changed');
  }
  if (targetBindings.primary !== expectedBindings.primary) {
    throw new TypeError('Workshop character primary binding is immutable');
  }
  await rebindCharWorldbooks.call(sourceWindow, 'current', {
    additional: targetBindings.additional,
  });
  await saveSettings();
  const persisted = decodePersistedCharacterBindings(await postTavernJson(
    sourceWindow,
    getSillyTavernContext(sourceWindow),
    '/api/settings/get',
    {},
  ));
  const { charLore } = persisted;
  const characterName = expectedCharacterId.replace(/\.[^/.]+$/u, '');
  const matches = charLore.filter((entry) => (
    isRecord(entry) && entry.name === characterName
  ));
  const persistedAdditional = matches.length === 1
    && isRecord(matches[0])
    && Array.isArray(matches[0].extraBooks)
    ? matches[0].extraBooks
    : targetBindings.additional.length === 0 && matches.length === 0
      ? []
      : undefined;
  if (!sameHostValue(persistedAdditional, targetBindings.additional)) {
    throw new TypeError('SillyTavern settings persistence was not confirmed');
  }
}

export function createWorkshopTavernOwnerBridge(
  sourceWindow: Window,
): Readonly<Record<string, unknown>> {
  const source = sourceWindow as Window & Record<string, unknown>;
  const bridge: Record<string, unknown> = {};
  for (const name of requiredOwnerFunctions) {
    const candidate = source[name];
    if (typeof candidate !== 'function') {
      throw new TypeError(`JS-Slash-Runner capability is missing: ${name}`);
    }
    if ((requiredBridgeFunctions as readonly string[]).includes(name)) {
      bridge[name] = candidate.bind(sourceWindow);
    }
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
  const builtin = source.builtin;
  if (!isRecord(builtin) || typeof builtin.saveSettings !== 'function') {
    throw new TypeError(
      'JS-Slash-Runner capability is missing: builtin.saveSettings',
    );
  }
  const saveSettings = builtin.saveSettings.bind(builtin) as TavernSettingsWriter;
  const readPersistedWorldbook = createPersistedWorldbookReader(sourceWindow);
  const readTargetWorldbook = createTargetWorldbookReader(sourceWindow);
  bridge.getWorkshopWorldbookRaw = (name: unknown) => (
    getWorkshopWorldbookRaw(sourceWindow, readTargetWorldbook, name)
  );
  bridge.createOrReplaceWorldbook = durableWorldbookWriter(
    sourceWindow,
    eventOn,
    createOrReplaceWorldbook,
    readTargetWorldbook,
    readPersistedWorldbook,
  );
  bridge.captureWorkshopCharacterRegexes = () => (
    captureWorkshopCharacterRegexes(sourceWindow)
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
  bridge.rebindWorkshopCharacterWorldbooks = (
    expectedCharacterId: unknown,
    expectedBindings: unknown,
    targetBindings: unknown,
  ) => rebindWorkshopCharacterWorldbooks(
    sourceWindow,
    expectedCharacterId,
    expectedBindings,
    targetBindings,
    saveSettings,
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
