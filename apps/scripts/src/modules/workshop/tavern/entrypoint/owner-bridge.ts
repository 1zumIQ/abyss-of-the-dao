import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { z } from 'zod';

import { controlEntryKindOf } from '../domain/durable-state';
import { WorkshopTavernHostError } from '../shared/diagnostics';
import { postTavern, postTavernJson } from '../shared/persistence-http';
import { WorkshopBootstrapError } from './bootstrap-error';
import type { WorkshopTavernCharacterRefresh } from './character-refresh';

const MUTATION_CONFLICT_CODE = 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT';
const MUTATION_CONFLICT_OWNER = 'daoyuan-workshop-tavern-owner';
const MAX_TRACKED_READS = 2_048;
const MAX_DESCRIBED_READS = 16;
const CHARACTER_EDITOR_JSON_SELECTOR = '#character_json_data';
const WORLD_BOOK_SECONDARY_LOGIC = [
  'and_any',
  'not_all',
  'not_any',
  'and_all',
] as const;
const WORLD_BOOK_POSITION_TYPES = [
  'before_character_definition',
  'after_character_definition',
  'before_author_note',
  'after_author_note',
  'at_depth',
  'before_example_messages',
  'after_example_messages',
  'outlet',
] as const;
const WORLD_BOOK_ROLES = ['system', 'user', 'assistant'] as const;

const persistedWorldbookNameSchema = z.string()
  .min(1)
  .max(1_024)
  .refine((value) => !/[\p{Cc}\p{Cs}]/u.test(value));

const sessionWorldbookNamesSchema = z.array(z.string())
  .max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames);

const persistedWorldbookNamesResponseSchema = z.object({
  world_names: sessionWorldbookNamesSchema,
});

const persistedCharacterBindingSchema = z.object({
  name: z.string().max(1_024),
  extraBooks: z.array(z.string().max(1_024))
    .max(WORKSHOP_TAVERN_READ_LIMITS.worldbooks).optional(),
});
const persistedCharacterBindingsSchema = z.object({
  world_info_settings: z.object({
    world_info: z.object({
      charLore: z.array(z.unknown()).optional(),
    }),
  }),
});

const worldbookWriteOptionsSchema = z.strictObject({
  render: z.enum(['debounced', 'immediate']).optional(),
});

/**
 * The only module allowed to translate Workshop mutations into Tavern-owned
 * raw writes. It intentionally keeps the host's unmodelled fields opaque and
 * performs every precondition check at the last possible owner boundary.
 */

const requiredBridgeFunctions = [
  'getCurrentCharacterId',
  'getCurrentCharacterName',
  'getCharWorldbookNames',
] as const;

const requiredOwnerFunctions = [
  ...requiredBridgeFunctions,
  'setCurrentCharLorebooks',
] as const;

const requiredOwnerContextFunctions = [
  'getRequestHeaders',
  'selectCharacterById',
  'reloadCurrentChat',
] as const;

type TavernEventSubscription = Readonly<{
  stop(): void;
}>;

type TavernEventOn = (
  event: string,
  listener: (...args: unknown[]) => void,
) => unknown;

type TavernEventRemoveListener = (
  event: string,
  listener: (...args: unknown[]) => void,
) => unknown;

type PersistedWorldbookStore = Readonly<{
  listNames(signal?: AbortSignal): Promise<readonly string[]>;
  read(worldbookName: string, signal?: AbortSignal, onResponse?: () => void): Promise<unknown>;
}>;

type PersistedSettingsReader = (signal?: AbortSignal) => Promise<unknown>;

type PersistedCharacterReader = (
  sourceWindow: Window,
  context: SillyTavernContext,
  avatar: string,
  signal?: AbortSignal,
  onResponse?: () => void,
) => Promise<unknown>;

/**
 * `durable` reads persistence and compares it with loaded memory. `session`
 * reads what this Tavern page has already loaded; see readSessionCharacter.
 */
type ReadFreshness = 'session' | 'durable';

type ReadEndpoint = 'settings' | 'character' | 'worldbook';

type ReadTiming = {
  readonly endpoint: ReadEndpoint;
  readonly startedAt: number;
  respondedAt?: number;
  settledAt?: number;
  failed?: boolean;
};

/** An owned persistence read that the consumers of one capture scope share. */
type SharedRead<T> = Readonly<{
  /** Rejects this consumer when its signal aborts, without waiting for the request. */
  consume(signal?: AbortSignal): Promise<T>;
  abort(reason: unknown): void;
  readonly abandoned: boolean;
}>;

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

type RegexExecutionCapture = Readonly<{
  extensionEnabled: boolean;
  characterAllowed: boolean;
  activePreset: Readonly<{
    apiId: string;
    name: string;
    allowed: boolean;
  }> | null;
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

type WorkshopWorldbookSnapshot =
  | Readonly<{ status: 'absent' }>
  | Readonly<{
    status: 'present';
    raw: unknown;
    entries: readonly unknown[];
  }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function throwMutationConflict(message: string): never {
  throw Object.assign(new TypeError(message), {
    code: MUTATION_CONFLICT_CODE,
    owner: MUTATION_CONFLICT_OWNER,
  });
}

function throwMutationNotSubmitted(cause: unknown): never {
  throw Object.assign(new TypeError('SillyTavern persistence was not confirmed', { cause }), {
    code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED',
    owner: MUTATION_CONFLICT_OWNER,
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

/**
 * Missing interfaces are safe to name in user-facing notices; the capability
 * identifier is the only actionable detail a Tavern screenshot can carry.
 */
function throwMissingHostApi(owner: 'SillyTavern' | 'JS-Slash-Runner', api: string): never {
  throw new WorkshopBootstrapError(
    'host-api-missing',
    `${owner} capability is missing: ${api}`,
    api,
  );
}

function requireOwnerRuntimeCapabilities(
  sourceWindow: Window,
  characterRefresh?: WorkshopTavernCharacterRefresh,
): WorkshopTavernCharacterRefresh {
  const source = sourceWindow as Window & Record<string, unknown>;
  if (typeof source.fetch !== 'function') {
    throwMissingHostApi('SillyTavern', 'fetch');
  }
  const document = source.document;
  if (!isRecord(document) || typeof document.querySelector !== 'function') {
    throwMissingHostApi('SillyTavern', 'document.querySelector');
  }
  const context = getSillyTavernContext(sourceWindow);
  for (const name of requiredOwnerContextFunctions) {
    if (typeof context[name] !== 'function') {
      throwMissingHostApi('SillyTavern', name);
    }
  }
  const getOneCharacter = characterRefresh ?? context.getOneCharacter;
  if (typeof getOneCharacter !== 'function') {
    throwMissingHostApi('SillyTavern', 'getOneCharacter');
  }
  return (getOneCharacter as WorkshopTavernCharacterRefresh).bind(context);
}

function cloneHostValue<T>(sourceWindow: Window, value: T): T {
  const clone = (sourceWindow as Window & Record<string, unknown>)
    .structuredClone;
  if (typeof clone !== 'function' && typeof structuredClone !== 'function') {
    throw new TypeError('structuredClone is unavailable in this browser');
  }
  try {
    return typeof clone === 'function'
      ? clone.call(sourceWindow, value) as T
      : structuredClone(value);
  } catch (cause) {
    throw new TypeError('SillyTavern host data is incompatible', { cause });
  }
}

function getCurrentCharacterRegexState(sourceWindow: Window): Readonly<{
  context: SillyTavernContext;
  characterId: string | number;
  avatar: string;
  character: Record<string, unknown>;
  regexes: unknown[];
}> {
  const context = getSillyTavernContext(sourceWindow);
  const characterId = context.characterId;
  if (
    (typeof characterId !== 'string' && typeof characterId !== 'number')
    || (typeof characterId === 'number' && !Number.isFinite(characterId))
  ) {
    throw new WorkshopTavernHostError('character-unavailable', 'SillyTavern character is unavailable');
  }
  const characters = context.characters;
  if (!isRecord(characters) && !Array.isArray(characters)) {
    throw new WorkshopTavernHostError('character-unavailable', 'SillyTavern character is unavailable');
  }
  const character: unknown = (
    characters as unknown as Record<string | number, unknown>
  )[characterId];
  if (!isRecord(character)) {
    throw new WorkshopTavernHostError('character-unavailable', 'SillyTavern character is unavailable');
  }
  if (typeof character.avatar !== 'string' || character.avatar.length === 0) {
    throw new WorkshopTavernHostError('character-unavailable', 'SillyTavern character is unavailable');
  }
  const data = character.data;
  const extensions = isRecord(data) ? data.extensions : undefined;
  const scopedRegexes = isRecord(extensions)
    && Object.prototype.hasOwnProperty.call(extensions, 'regex_scripts')
    ? extensions.regex_scripts
    : [];
  const regexes = Array.isArray(scopedRegexes) ? scopedRegexes : [];
  return {
    context,
    characterId,
    avatar: character.avatar,
    character,
    regexes,
  };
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
    throw new WorkshopTavernHostError('character-bindings-invalid', 'Workshop character bindings are invalid');
  }
  return {
    primary: input.primary,
    additional: input.additional,
  } as CharacterWorldbookBindings;
}

function subscribeTavernEvent(
  sourceWindow: Window,
  eventOn: TavernEventOn,
  eventRemoveListener: TavernEventRemoveListener,
  event: string,
  listener: (...args: unknown[]) => void,
): TavernEventSubscription {
  eventOn.call(sourceWindow, event, listener);
  let stopped = false;
  return Object.freeze({
    stop: () => {
      if (stopped) return;
      stopped = true;
      eventRemoveListener.call(sourceWindow, event, listener);
    },
  });
}

/**
 * Read options are optional so historical adapters keep calling without them.
 * The wait signal can belong to another bundle's realm, so check its shape.
 */
function readOptionalSignal(options: unknown): AbortSignal | undefined {
  if (!isRecord(options) || options.signal === undefined) return undefined;
  const signal = options.signal;
  if (
    !isRecord(signal)
    || typeof signal.aborted !== 'boolean'
    || typeof signal.addEventListener !== 'function'
    || typeof signal.removeEventListener !== 'function'
  ) {
    throw new TypeError('Workshop read signal is invalid');
  }
  return signal as unknown as AbortSignal;
}

/** Older browsers lack `AbortSignal.reason`; keep a consumer's own Error when present. */
function readAbortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return isRecord(reason) && typeof reason.message === 'string'
    ? reason as unknown as Error
    : new TypeError('Workshop read was cancelled');
}

/**
 * A consumer that passes a signal holds a lease until its wait ends. The request
 * is aborted only when its last lease ends before it settles, or when the scope
 * closes. A consumer without a signal holds its lease until settlement. Aborting
 * stops client transfer and parsing; it does not prove that SillyTavern stopped
 * work its handler had already started.
 */
function createSharedRead<T>(
  start: (signal: AbortSignal) => Promise<T>,
): SharedRead<T> {
  const controller = new AbortController();
  let leases = 0;
  let settled = false;
  const response = (async () => start(controller.signal))();
  response.then(() => { settled = true; }, () => { settled = true; });
  const abort = (reason: unknown) => {
    if (!settled && !controller.signal.aborted) controller.abort(reason);
  };
  return Object.freeze({
    get abandoned() { return controller.signal.aborted; },
    abort,
    consume: async (signal?: AbortSignal): Promise<T> => {
      if (signal === undefined) {
        leases += 1;
        return response;
      }
      if (signal.aborted) throw readAbortReason(signal);
      leases += 1;
      let release!: () => boolean;
      const cancelled = new Promise<never>((_resolve, reject) => {
        let active = true;
        const onAbort = () => {
          if (!release()) return;
          if (leases === 0) abort(signal.reason);
          reject(readAbortReason(signal));
        };
        release = () => {
          if (!active) return false;
          active = false;
          leases -= 1;
          signal.removeEventListener('abort', onAbort);
          return true;
        };
        signal.addEventListener('abort', onAbort);
      });
      try {
        return await Promise.race([response, cancelled]);
      } finally {
        release();
      }
    },
  });
}

function createPersistedWorldbookStore(
  sourceWindow: Window,
  readSettings: PersistedSettingsReader = (signal) => readPersistedTavernSettings(sourceWindow, signal),
): PersistedWorldbookStore {
  return Object.freeze({
    listNames: async (signal?: AbortSignal) => decodePersistedWorldbookNames(await readSettings(signal)),
    read: (worldbookName: string, signal?: AbortSignal, onResponse?: () => void) => postTavernJson(
      sourceWindow,
      getSillyTavernContext(sourceWindow),
      '/api/worldinfo/get',
      { name: worldbookName },
      signal,
      onResponse,
    ),
  });
}

/** Unknown or absent options keep a historical adapter's scope durable. */
function readScopeFreshness(options: unknown): ReadFreshness {
  return isRecord(options) && options.freshness === 'session' ? 'session' : 'durable';
}

/**
 * Session sources answer from state this Tavern page already loaded, without a
 * settings or character request: Helper's getCharWorldbookNames('current') and
 * getWorldbookNames, and the raw current-character card that
 * RawCharacter.getRegexScripts also returns. They serve previews and runtime
 * refreshes, which describe what this session uses. They are not durable
 * evidence: unsaved bindings, duplicate charLore records and edits from another
 * tab or device stay invisible until a durable scope reads persistence, which
 * apply preflight and final readback always do. A character that SillyTavern
 * has not fully loaded (`shallow`) has no complete card, so its reads stay
 * durable.
 */
function readSessionCharacter(
  sourceWindow: Window,
): ReturnType<typeof getCurrentCharacterRegexState> | null {
  const state = getCurrentCharacterRegexState(sourceWindow);
  return state.character.shallow === true || !isRecord(state.character.data)
    ? null
    : state;
}

function captureSessionCharacterBindings(
  sourceWindow: Window,
): CharacterWorldbookBindings | null {
  if (readSessionCharacter(sourceWindow) === null) return null;
  const bindings = readCurrentCharacterBindings(sourceWindow);
  return Object.freeze({
    primary: bindings.primary,
    additional: Object.freeze(cloneHostValue(sourceWindow, [...bindings.additional])),
  });
}

function captureSessionCharacterRegexes(
  sourceWindow: Window,
): CharacterRegexCapture | null {
  const state = readSessionCharacter(sourceWindow);
  if (state === null) return null;
  const extensions = (state.character.data as Record<string, unknown>).extensions;
  const scoped = isRecord(extensions) ? extensions.regex_scripts : undefined;
  if (scoped !== undefined && !Array.isArray(scoped)) {
    throw new WorkshopTavernHostError('schema-invalid', 'SillyTavern character Regex data is incompatible');
  }
  return Object.freeze({
    target: Object.freeze({ sessionIndex: state.characterId, avatar: state.avatar }),
    // The raw array keeps substituteRegex and unknown fields. Snapshot the
    // shared memory reference so later host edits cannot change this capture.
    rawRegexes: Object.freeze(cloneHostValue(sourceWindow, scoped ?? [])),
  });
}

function readSessionWorldbookNames(sourceWindow: Window): readonly string[] | null {
  const getWorldbookNames = (sourceWindow as Window & Record<string, unknown>).getWorldbookNames;
  if (typeof getWorldbookNames !== 'function') return null;
  const names = sessionWorldbookNamesSchema.safeParse(getWorldbookNames.call(sourceWindow));
  if (!names.success) {
    throw new WorkshopTavernHostError('schema-invalid', 'SillyTavern Worldbook names are incompatible');
  }
  return Object.freeze([...names.data]);
}

async function readWorkshopWorldbookState(
  store: PersistedWorldbookStore,
  worldbookName: string,
  signal?: AbortSignal,
  readBody: PersistedWorldbookStore['read'] = store.read,
): Promise<WorkshopWorldbookState> {
  persistedWorldbookNameSchema.parse(worldbookName);
  const names = await store.listNames(signal);
  const matches = names.filter((name) => name === worldbookName).length;
  if (matches === 0) return { status: 'absent' };
  if (matches > 1) {
    throw new WorkshopTavernHostError('worldbook-name-duplicate', 'SillyTavern Worldbook target is ambiguous');
  }
  return {
    status: 'present',
    raw: await readBody(worldbookName, signal),
  };
}

/**
 * Rereads a Worldbook whose settings index entry this operation already proved.
 * SillyTavern answers a missing file with `{ entries: {} }`, so content equal
 * to any other value also proves that the file still exists; only a
 * comparison with that placeholder reloads the settings index.
 */
async function rereadWorkshopWorldbook(
  store: PersistedWorldbookStore,
  worldbookName: string,
  expected: unknown,
): Promise<unknown> {
  persistedWorldbookNameSchema.parse(worldbookName);
  if (!sameHostValue(expected, { entries: {} })) {
    return store.read(worldbookName);
  }
  const state = await readWorkshopWorldbookState(store, worldbookName);
  return state.status === 'present' ? state.raw : undefined;
}

async function readWorkshopWorldbookSnapshot(
  sourceWindow: Window,
  store: PersistedWorldbookStore,
  worldbookName: unknown,
  signal?: AbortSignal,
): Promise<WorkshopWorldbookSnapshot> {
  if (typeof worldbookName !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  const state = await readWorkshopWorldbookState(
    store,
    worldbookName,
    signal,
  );
  if (state.status === 'absent') {
    return Object.freeze({ status: 'absent' });
  }
  if (!isRecord(state.raw)) {
    throw new WorkshopTavernHostError('worldbook-response-invalid', 'SillyTavern Worldbook data is incompatible');
  }
  return Object.freeze({
    status: 'present',
    raw: cloneHostValue(sourceWindow, state.raw),
    entries: projectPersistedWorldbookEntries(sourceWindow, state.raw),
  });
}

/** Read-only capabilities share decoding with the fresh legacy bridge. */
function createWorkshopReadBridge(
  sourceWindow: Window,
  store: PersistedWorldbookStore,
  readCharacter: PersistedCharacterReader = readPersistedCharacter,
  readSettings: PersistedSettingsReader = (signal) => readPersistedTavernSettings(sourceWindow, signal),
  freshness: ReadFreshness = 'durable',
  readCachedWorldbook?: (name: string, signal?: AbortSignal) => Promise<WorkshopWorldbookState | null>,
) {
  return Object.freeze({
    getCharWorldbookNames: async (character: unknown, options?: unknown) => {
      if (character !== 'current') {
        throw new TypeError('Workshop character binding target is invalid');
      }
      const signal = readOptionalSignal(options);
      return (freshness === 'session' ? captureSessionCharacterBindings(sourceWindow) : null)
        ?? captureWorkshopCharacterBindings(sourceWindow, readCharacter, readSettings, signal);
    },
    getWorldbookNames: (options?: unknown) => store.listNames(readOptionalSignal(options)),
    getWorldbook: async (name: unknown, options?: unknown) => {
      if (typeof name !== 'string') throw new TypeError('Workshop Worldbook name is invalid');
      const signal = readOptionalSignal(options);
      // Only ownership discovery may ask for a host-cached body.
      const cached = isRecord(options) && options.scope === 'ownership' && options.cache === 'host'
        ? await readCachedWorldbook?.(name, signal) ?? null
        : null;
      const state = cached ?? await readWorkshopWorldbookState(store, name, signal);
      if (state.status !== 'present') {
        throw new WorkshopTavernHostError('worldbook-missing', 'SillyTavern Worldbook data is unavailable');
      }
      return projectPersistedWorldbookEntries(
        sourceWindow,
        state.raw,
        isRecord(options) && options.scope === 'ownership',
      );
    },
    readWorkshopWorldbookSnapshot: (name: unknown, options?: unknown) => (
      readWorkshopWorldbookSnapshot(sourceWindow, store, name, readOptionalSignal(options))
    ),
    captureWorkshopCharacterRegexes: async (options?: unknown) => {
      const signal = readOptionalSignal(options);
      return (freshness === 'session' ? captureSessionCharacterRegexes(sourceWindow) : null)
        ?? captureWorkshopCharacterRegexes(sourceWindow, readCharacter, signal);
    },
  });
}

/**
 * Each capture owns these requests; mutations never receive this store. A
 * failed request stays failed for the scope, while a request abandoned by all
 * of its consumers is restarted for a later consumer. `close` ends the scope
 * and aborts whatever is still pending.
 */
function createWorkshopReadScope(
  sourceWindow: Window,
  freshness: ReadFreshness,
  hostLoads: Map<string, Promise<unknown>>,
) {
  const reads = new Map<string, SharedRead<unknown>>();
  let closed = false;
  // Bounded request timing for timeout diagnostics; no names, bodies or headers.
  const timings: ReadTiming[] = [];
  let untrackedCount = 0;
  const track = <T>(endpoint: ReadEndpoint, read: (onResponse: () => void) => Promise<T>): Promise<T> => {
    const timing: ReadTiming = { endpoint, startedAt: performance.now() };
    if (timings.length < MAX_TRACKED_READS) timings.push(timing);
    else untrackedCount += 1;
    const response = read(() => { timing.respondedAt ??= performance.now(); });
    response.then(
      () => { timing.settledAt = performance.now(); },
      () => { timing.settledAt = performance.now(); timing.failed = true; },
    );
    return response;
  };
  const share = <T>(
    key: string,
    start: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> => {
    if (closed) return Promise.reject(new TypeError('Workshop read scope is closed'));
    if (signal?.aborted === true) return Promise.reject(readAbortReason(signal));
    let read = reads.get(key) as SharedRead<T> | undefined;
    if (read === undefined || read.abandoned) {
      read = createSharedRead(start);
      reads.set(key, read as SharedRead<unknown>);
    }
    return read.consume(signal);
  };
  const readSettings: PersistedSettingsReader = (signal) => share(
    'settings',
    (owned) => track('settings', (onResponse) => readPersistedTavernSettings(sourceWindow, owned, onResponse)),
    signal,
  );
  let characterAvatar: string | undefined;
  const readCharacter: PersistedCharacterReader = (source, context, avatar, signal) => {
    if (characterAvatar !== undefined && characterAvatar !== avatar) {
      return Promise.reject(new WorkshopTavernHostError('character-changed', 'SillyTavern character changed while reading'));
    }
    characterAvatar = avatar;
    return share('character', (owned) => track(
      'character',
      (onResponse) => readPersistedCharacter(source, context, avatar, owned, onResponse),
    ), signal);
  };
  const freshStore = createPersistedWorldbookStore(sourceWindow, readSettings);
  // Every existence check in a scope uses the name list its discovery saw.
  let sessionNames: readonly string[] | null | undefined;
  const store: PersistedWorldbookStore = {
    listNames: async (signal) => {
      if (freshness === 'session') sessionNames ??= readSessionWorldbookNames(sourceWindow);
      return sessionNames ?? share('names', (owned) => freshStore.listNames(owned), signal);
    },
    read: (name, signal) => share(`worldbook:${name}`, (owned) => track(
      'worldbook',
      (onResponse) => freshStore.read(name, owned, onResponse),
    ), signal),
  };
  /**
   * A session scope may let ownership discovery read a body through
   * SillyTavern's loadWorldInfo. It answers from worldInfoCache when this page
   * already loaded the book, without HTTP, and otherwise fetches and caches it.
   * The cache can trail persistence written elsewhere, so it is never durable
   * ownership evidence. That request cannot be aborted, so scopes join an
   * in-flight load of the same book instead of starting another; nothing is
   * retained after it settles.
   */
  const readCachedWorldbook = async (
    name: string,
    signal?: AbortSignal,
  ): Promise<WorkshopWorldbookState | null> => {
    if (freshness !== 'session') return null;
    const context = getSillyTavernContext(sourceWindow);
    const loadWorldInfo = context.loadWorldInfo;
    if (typeof loadWorldInfo !== 'function') return null;
    return readWorkshopWorldbookState(store, name, signal, (worldbookName, consumer) => share(
      `host-worldbook:${worldbookName}`,
      // Timed as a worldbook read, so a stalled cache miss still shows as pending.
      () => track('worldbook', () => {
        let load = hostLoads.get(worldbookName);
        if (load === undefined) {
          const started = (async (): Promise<unknown> => loadWorldInfo.call(context, worldbookName))();
          load = started.finally(() => {
            if (hostLoads.get(worldbookName) === load) hostLoads.delete(worldbookName);
          });
          hostLoads.set(worldbookName, load);
        }
        return load;
      }),
      consumer,
    ));
  };
  return Object.freeze({
    ...createWorkshopReadBridge(
      sourceWindow,
      store,
      readCharacter,
      readSettings,
      freshness,
      readCachedWorldbook,
    ),
    /** Pending requests first, so a timeout names what it was still waiting for. */
    describeWorkshopReads: () => {
      const now = performance.now();
      const ordered = [
        ...timings.filter((timing) => timing.settledAt === undefined),
        ...timings.filter((timing) => timing.settledAt !== undefined),
      ];
      return Object.freeze({
        requests: Object.freeze(ordered.slice(0, MAX_DESCRIBED_READS).map((timing) => Object.freeze({
          endpoint: timing.endpoint,
          phase: timing.settledAt !== undefined
            ? timing.failed === true ? 'failed' : 'settled'
            : timing.respondedAt === undefined ? 'awaiting-response' : 'reading-body',
          elapsedMs: Math.round((timing.settledAt ?? now) - timing.startedAt),
          ...(timing.respondedAt === undefined
            ? {}
            : { responseMs: Math.round(timing.respondedAt - timing.startedAt) }),
        }))),
        omittedCount: Math.max(0, ordered.length - MAX_DESCRIBED_READS) + untrackedCount,
      });
    },
    close: () => {
      if (closed) return;
      closed = true;
      const reason = new TypeError('Workshop read scope closed');
      for (const read of reads.values()) read.abort(reason);
    },
  });
}

function projectPersistedWorldbookEntry(
  raw: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const secondaryLogic = typeof raw.selectiveLogic === 'number'
    ? WORLD_BOOK_SECONDARY_LOGIC[raw.selectiveLogic]
    : undefined;
  const positionType = typeof raw.position === 'number'
    ? WORLD_BOOK_POSITION_TYPES[raw.position]
    : undefined;
  const rawRole = raw.role ?? 0;
  const role = typeof rawRole === 'number'
    ? WORLD_BOOK_ROLES[rawRole]
    : undefined;
  const positiveOrNull = (value: unknown): unknown => (
    typeof value === 'number' && value > 0 ? value : null
  );

  return {
    uid: raw.uid,
    name: raw.comment,
    enabled: !raw.disable,
    strategy: {
      type: raw.constant
        ? 'constant'
        : raw.vectorized
          ? 'vectorized'
          : 'selective',
      keys: raw.key,
      keys_secondary: {
        logic: secondaryLogic,
        // The public helper shape cannot represent SillyTavern's independent
        // `selective` switch. Empty secondary keys preserve the observable
        // primary-key-only behavior when that raw switch is false.
        keys: raw.selective === true ? raw.keysecondary : [],
      },
      scan_depth: raw.scanDepth ?? 'same_as_global',
    },
    position: {
      type: positionType,
      role,
      depth: raw.depth,
      order: raw.order,
    },
    content: raw.content,
    probability: raw.useProbability ? raw.probability : 100,
    recursion: {
      prevent_incoming: raw.excludeRecursion,
      prevent_outgoing: raw.preventRecursion,
      // SillyTavern stores a checked delay without a level as boolean true,
      // which means the first recursion level.
      delay_until: raw.delayUntilRecursion === true
        ? 1
        : positiveOrNull(raw.delayUntilRecursion),
    },
    effect: {
      sticky: positiveOrNull(raw.sticky),
      cooldown: positiveOrNull(raw.cooldown),
      delay: positiveOrNull(raw.delay),
    },
    outletName: raw.outletName ?? '',
    group: raw.group ?? '',
    groupOverride: raw.groupOverride ?? false,
    groupWeight: raw.groupWeight ?? 100,
    useGroupScoring: raw.useGroupScoring ?? null,
    matchWholeWords: raw.matchWholeWords ?? null,
    caseSensitive: raw.caseSensitive ?? null,
    automationId: raw.automationId ?? '',
    matchPersonaDescription: raw.matchPersonaDescription ?? false,
    matchCharacterDescription: raw.matchCharacterDescription ?? false,
    matchCharacterPersonality: raw.matchCharacterPersonality ?? false,
    matchCharacterDepthPrompt: raw.matchCharacterDepthPrompt ?? false,
    matchScenario: raw.matchScenario ?? false,
    matchCreatorNotes: raw.matchCreatorNotes ?? false,
    triggers: raw.triggers ?? [],
    ignoreBudget: raw.ignoreBudget ?? false,
    ...(raw.extra === undefined ? {} : { extra: raw.extra }),
  };
}

function projectPersistedWorldbookEntries(
  sourceWindow: Window,
  raw: unknown,
  ownershipOnly = false,
): readonly unknown[] {
  if (!isRecord(raw) || !isRecord(raw.entries)) {
    throw new WorkshopTavernHostError('worldbook-response-invalid', 'SillyTavern Worldbook data is incompatible');
  }
  const entries = Object.values(raw.entries);
  if (ownershipOnly) {
    const controls = entries.filter((entry): entry is Record<string, unknown> => (
      isRecord(entry) && controlEntryKindOf(entry.comment) !== null
    ));
    return Object.freeze(cloneHostValue(sourceWindow, controls.map(projectPersistedWorldbookEntry)));
  }
  const ordered = entries.map((entry, index) => {
    const displayIndex = isRecord(entry) ? entry.displayIndex ?? entry.uid : undefined;
    if (
      !isRecord(entry)
      || typeof displayIndex !== 'number'
      || !Number.isFinite(displayIndex)
    ) {
      throw new WorkshopTavernHostError('worldbook-entry-invalid', 'SillyTavern Worldbook data is incompatible');
    }
    return { entry, index, displayIndex };
  }).sort((left, right) => (
    left.displayIndex - right.displayIndex || left.index - right.index
  ));
  return Object.freeze(cloneHostValue(
    sourceWindow,
    ordered.map(({ entry }) => projectPersistedWorldbookEntry(entry)),
  ));
}

async function withDurableWorldbookConfirmation<T>(
  sourceWindow: Window,
  eventOn: TavernEventOn,
  eventRemoveListener: TavernEventRemoveListener,
  store: PersistedWorldbookStore,
  worldbookName: string,
  matchesTarget: (data: unknown) => boolean,
  operation: (beginCommit: () => void) => Promise<T>,
): Promise<T> {
  let commitStarted = false;
  let commit: ((data: unknown) => void) | undefined;
  const committed = new Promise<unknown>((resolve) => {
    commit = resolve;
  });
  const subscription = subscribeTavernEvent(
    sourceWindow,
    eventOn,
    eventRemoveListener,
    'worldinfo_updated',
    (updatedName, data) => {
      if (
        commitStarted
        && updatedName === worldbookName
        && matchesTarget(data)
      ) {
        commit?.(data);
      }
    },
  );
  try {
    const result = await operation(() => {
      commitStarted = true;
    });
    const committedData = await committed;
    let persisted: unknown;
    try {
      // Every caller checks this name in the settings index before committing.
      persisted = await rereadWorkshopWorldbook(store, worldbookName, committedData);
    } catch (error) {
      throw new Error(
        'SillyTavern Worldbook persistence read failed',
        { cause: error },
      );
    }
    if (!sameHostValue(persisted, committedData)) {
      throw new Error('SillyTavern Worldbook persistence mismatch');
    }
    return result;
  } finally {
    subscription.stop();
  }
}

function durableWorldbookWriter(
  sourceWindow: Window,
  eventOn: TavernEventOn,
  eventRemoveListener: TavernEventRemoveListener,
  write: (...args: unknown[]) => unknown,
  store: PersistedWorldbookStore,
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
    const parsedOptions = worldbookWriteOptionsSchema.parse(options);
    const expectedEntries = cloneHostValue(sourceWindow, targetEntries);
    return withDurableWorldbookConfirmation(
      sourceWindow,
      eventOn,
      eventRemoveListener,
      store,
      worldbookName,
      (data) => {
        if (!isRecord(data)) return false;
        try {
          return sameHostValue(
            projectPersistedWorldbookEntries(sourceWindow, data),
            expectedEntries,
          );
        } catch {
          return false;
        }
      },
      async (beginCommit) => {
        // The last pre-write check reloads the index: a target that became
        // ambiguous after the adapter snapshot must not be written.
        let state: WorkshopWorldbookState;
        try {
          state = await readWorkshopWorldbookState(
            store,
            worldbookName,
          );
        } catch (cause) {
          throwMutationNotSubmitted(cause);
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
        beginCommit();
        const result = await write.call(
          sourceWindow,
          worldbookName,
          targetEntries,
          parsedOptions,
        );
        return result;
      },
    );
  };
}

async function captureWorkshopCharacterRegexes(
  sourceWindow: Window,
  readCharacter: PersistedCharacterReader = readPersistedCharacter,
  signal?: AbortSignal,
): Promise<CharacterRegexCapture> {
  const initial = getCurrentCharacterRegexState(
    sourceWindow,
  );
  const persistedRegexes = readCharacterRegexesFromPayload(await readCharacter(
    sourceWindow,
    initial.context,
    initial.avatar,
    signal,
  ));
  const final = getCurrentCharacterRegexState(sourceWindow);
  if (
    final.characterId !== initial.characterId
    || final.avatar !== initial.avatar
    || !sameHostValue(final.regexes, initial.regexes)
  ) {
    throw new WorkshopTavernHostError('character-changed', 'SillyTavern character changed while reading');
  }
  const target = Object.freeze({
    sessionIndex: initial.characterId,
    avatar: initial.avatar,
  });
  // Reading persisted Regexes does not require the character editor to be mounted
  // or its unrelated chat/metadata fields to match the latest character record.
  if (!sameHostValue(final.regexes, persistedRegexes)) {
    throw new TypeError('SillyTavern character Regex state was not synchronized');
  }
  return Object.freeze({
    target,
    rawRegexes: Object.freeze(cloneHostValue(sourceWindow, persistedRegexes)),
  });
}

function getExtensionSettings(
  context: SillyTavernContext,
): Readonly<Record<string, unknown>> {
  const extensionSettings = context.extensionSettings;
  if (!isRecord(extensionSettings)) {
    throw new TypeError('SillyTavern Regex execution state is unavailable');
  }
  return extensionSettings;
}

function getActivePresetManager(context: SillyTavernContext): Readonly<{
  manager: Record<string, unknown>;
  apiId: string;
  name: string;
}> | null {
  const getPresetManager = context.getPresetManager;
  if (typeof getPresetManager !== 'function') {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  const manager: unknown = getPresetManager.call(context);
  if (manager === null || manager === undefined) return null;
  if (!isRecord(manager) || typeof manager.getSelectedPresetName !== 'function') {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  const apiId = manager.apiId;
  const name: unknown = manager.getSelectedPresetName.call(manager);
  if (typeof apiId !== 'string' || apiId.length === 0) {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  if (name === null || name === undefined || name === '') return null;
  if (typeof name !== 'string') {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  return { manager, apiId, name };
}

function captureWorkshopRegexExecution(
  sourceWindow: Window,
): RegexExecutionCapture {
  const { context, avatar } = getCurrentCharacterRegexState(sourceWindow);
  const settings = getExtensionSettings(context);
  const disabledExtensions = z.array(z.string()).parse(settings.disabledExtensions);
  const characterAllowedRegex = z.array(z.string()).parse(settings.character_allowed_regex);
  const activePreset = getActivePresetManager(context);
  let capturedPreset: RegexExecutionCapture['activePreset'] = null;
  if (activePreset !== null) {
    if (!isRecord(settings.preset_allowed_regex)) {
      throw new TypeError('SillyTavern Regex execution state is unavailable');
    }
    const allowedNames = z.array(z.string()).parse(
      settings.preset_allowed_regex[activePreset.apiId] ?? [],
    );
    capturedPreset = Object.freeze({
      apiId: activePreset.apiId,
      name: activePreset.name,
      allowed: allowedNames.includes(activePreset.name),
    });
  }
  return Object.freeze({
    extensionEnabled: !disabledExtensions.includes('regex'),
    characterAllowed: characterAllowedRegex.includes(avatar),
    activePreset: capturedPreset,
  });
}

function readWorkshopGlobalRegexes(sourceWindow: Window): readonly unknown[] {
  const context = getSillyTavernContext(sourceWindow);
  const globalRegexes = z.array(z.unknown()).parse(getExtensionSettings(context).regex ?? []);
  return Object.freeze(cloneHostValue(
    sourceWindow,
    globalRegexes,
  ));
}

function readWorkshopPresetRegexes(sourceWindow: Window): readonly unknown[] {
  const context = getSillyTavernContext(sourceWindow);
  const activePreset = getActivePresetManager(context);
  if (activePreset === null) return Object.freeze([]);
  const readPresetExtensionField = activePreset.manager.readPresetExtensionField;
  if (typeof readPresetExtensionField !== 'function') {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  const raw: unknown = readPresetExtensionField.call(
    activePreset.manager,
    { path: 'regex_scripts' },
  );
  if (raw === null || raw === undefined) return Object.freeze([]);
  if (!Array.isArray(raw)) {
    throw new TypeError('SillyTavern preset Regex data is incompatible');
  }
  return Object.freeze(cloneHostValue(sourceWindow, raw));
}

function toPersistedJsonValue(value: unknown, message: string): unknown {
  try {
    return JSON.parse(JSON.stringify(value)) as unknown;
  } catch (error) {
    throw new TypeError(message, { cause: error });
  }
}

function readCharacterRegexesFromPayload(input: unknown): readonly unknown[] {
  if (!isRecord(input)) {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
  }
  const body = isRecord(input.data) ? input.data : input;
  const extensions = isRecord(body.extensions) ? body.extensions : undefined;
  const scopedRegexes = extensions?.regex_scripts;
  if (scopedRegexes === undefined) return [];
  if (!Array.isArray(scopedRegexes)) {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
  }
  return scopedRegexes;
}

function readCharacterPrimaryWorldbookFromPayload(input: unknown): string | null {
  if (!isRecord(input)) {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
  }
  const body = isRecord(input.data) ? input.data : input;
  const extensions = isRecord(body.extensions) ? body.extensions : undefined;
  const primary = extensions?.world;
  if (primary === undefined || primary === null || primary === '') return null;
  if (typeof primary !== 'string') {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
  }
  return primary;
}

async function readPersistedCharacter(
  sourceWindow: Window,
  context: SillyTavernContext,
  avatar: string,
  signal?: AbortSignal,
  onResponse?: () => void,
): Promise<unknown> {
  return postTavernJson(
    sourceWindow,
    context,
    '/api/characters/get',
    { avatar_url: avatar },
    signal,
    onResponse,
  );
}

async function readPersistedCharacterRegexes(
  sourceWindow: Window,
  context: SillyTavernContext,
  avatar: string,
): Promise<readonly unknown[]> {
  const persisted = await readPersistedCharacter(
    sourceWindow,
    context,
    avatar,
  );
  return readCharacterRegexesFromPayload(persisted);
}

async function confirmCharacterRegexPersistence(
  sourceWindow: Window,
  context: SillyTavernContext,
  avatar: string,
  expected: readonly unknown[],
): Promise<void> {
  const regexes = await readPersistedCharacterRegexes(
    sourceWindow,
    context,
    avatar,
  );
  const persistedExpected = toPersistedJsonValue(
    expected,
    'SillyTavern character persistence was not confirmed',
  );
  if (!sameHostValue(regexes, persistedExpected)) {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
  }
}

function assertCurrentCharacterEditorCanMutate(
  character: Readonly<Record<string, unknown>>,
): void {
  const raw = character.json_data;
  if (typeof raw === 'string') {
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch (cause) {
      throw new WorkshopTavernHostError(
        'character-response-invalid',
        'SillyTavern character editor state is unavailable',
        { cause },
      );
    }
    if (!isRecord(decoded)) {
      throw new WorkshopTavernHostError(
        'character-response-invalid',
        'SillyTavern character editor state is unavailable',
      );
    }
    return;
  }
  if (!isRecord(character.data)) {
    throw new WorkshopTavernHostError(
      'character-response-invalid',
      'SillyTavern character editor state is unavailable',
    );
  }
}

function readCurrentCharacterEditorJsonData(sourceWindow: Window): string {
  const visited = new Set<Window>();
  let candidate: Window | undefined = sourceWindow;
  while (candidate !== undefined && !visited.has(candidate)) {
    visited.add(candidate);
    try {
      const document = (candidate as Window & Record<string, unknown>).document;
      if (isRecord(document) && typeof document.querySelector === 'function') {
        const field: unknown = document.querySelector.call(
          document,
          CHARACTER_EDITOR_JSON_SELECTOR,
        );
        if (isRecord(field) && typeof field.value === 'string') {
          return field.value;
        }
      }
      const parentWindow: Window | undefined = (
        candidate as Window & { parent?: Window }
      ).parent;
      candidate = parentWindow === candidate ? undefined : parentWindow;
    } catch {
      candidate = undefined;
    }
  }
  throw new TypeError('SillyTavern character editor state was not synchronized');
}

function characterDataRegexScripts(data: unknown): unknown {
  const extensions = isRecord(data) ? data.extensions : undefined;
  return isRecord(extensions)
    && Object.prototype.hasOwnProperty.call(extensions, 'regex_scripts')
    ? extensions.regex_scripts
    : [];
}

// Upstream SillyTavern exposes the full raw card text as characters[i].json_data
// (a server-side non-standard extension); stripped or lazy-loaded records only
// carry the parsed v2 card in data. Both views answer the same admission proofs.
function readCharacterCardView(
  character: Readonly<Record<string, unknown>>,
): unknown {
  return typeof character.json_data === 'string'
    ? character.json_data
    : character.data;
}

function readCharacterCardRegexScripts(
  character: Readonly<Record<string, unknown>>,
): unknown {
  const raw = character.json_data;
  if (typeof raw !== 'string') {
    return isRecord(character.data)
      ? characterDataRegexScripts(character.data)
      : undefined;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch (cause) {
    throw new WorkshopTavernHostError(
      'character-response-invalid',
      'SillyTavern character editor state was not synchronized',
      { cause },
    );
  }
  return isRecord(decoded) ? characterDataRegexScripts(decoded.data) : undefined;
}

function confirmCurrentCharacterRegexState(
  sourceWindow: Window,
  target: CharacterRegexTarget,
  expected: readonly unknown[],
): void {
  const persistedExpected = toPersistedJsonValue(
    expected,
    'SillyTavern character Regex state was not synchronized',
  );
  const refreshed = getCurrentCharacterRegexState(sourceWindow);
  if (
    refreshed.characterId !== target.sessionIndex
    || refreshed.avatar !== target.avatar
    || !sameHostValue(refreshed.regexes, persistedExpected)
  ) {
    throw new WorkshopTavernHostError(
      'character-response-invalid',
      'SillyTavern character Regex state was not synchronized',
    );
  }

  const refreshedCard = readCharacterCardView(refreshed.character);
  const refreshedRegexes = readCharacterCardRegexScripts(refreshed.character);
  if (
    refreshedRegexes === undefined
    || !Array.isArray(refreshedRegexes)
    || !sameHostValue(refreshedRegexes, persistedExpected)
  ) {
    throw new WorkshopTavernHostError(
      'character-response-invalid',
      'SillyTavern character editor state was not synchronized',
    );
  }
  const editorJsonData = readCurrentCharacterEditorJsonData(sourceWindow);
  if (typeof refreshedCard === 'string' && editorJsonData !== refreshedCard) {
    throw new WorkshopTavernHostError(
      'character-response-invalid',
      'SillyTavern character editor state was not synchronized',
    );
  }
  const finalState = getCurrentCharacterRegexState(sourceWindow);
  const finalEditorJsonData = readCurrentCharacterEditorJsonData(sourceWindow);
  if (
    finalState.characterId !== target.sessionIndex
    || finalState.avatar !== target.avatar
    || !sameHostValue(readCharacterCardView(finalState.character), refreshedCard)
    || (typeof refreshedCard === 'string' && finalEditorJsonData !== refreshedCard)
    || finalEditorJsonData !== editorJsonData
    || !sameHostValue(finalState.regexes, persistedExpected)
  ) {
    throw new WorkshopTavernHostError(
      'character-response-invalid',
      'SillyTavern character editor state was not synchronized',
    );
  }
}

function decodePersistedWorldbookNames(input: unknown): readonly string[] {
  const responseResult = persistedWorldbookNamesResponseSchema.safeParse(input);
  if (!responseResult.success) {
    throw new WorkshopTavernHostError('settings-response-invalid', 'SillyTavern settings persistence was not confirmed');
  }
  const response = responseResult.data;
  return Object.freeze([...response.world_names]);
}

async function readPersistedTavernSettings(
  sourceWindow: Window,
  signal?: AbortSignal,
  onResponse?: () => void,
): Promise<unknown> {
  return postTavernJson(
    sourceWindow,
    getSillyTavernContext(sourceWindow),
    '/api/settings/get',
    {},
    signal,
    onResponse,
  );
}

function projectPersistedAdditionalBindings(
  input: unknown,
  characterId: string,
): readonly string[] {
  if (!isRecord(input) || typeof input.settings !== 'string') {
    throw new WorkshopTavernHostError('settings-response-invalid', 'SillyTavern settings persistence was not confirmed');
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(input.settings) as unknown;
  } catch (cause) {
    throw new WorkshopTavernHostError('settings-json-invalid', 'SillyTavern settings persistence was not confirmed', { cause });
  }
  const settingsResult = persistedCharacterBindingsSchema.safeParse(decoded);
  if (!settingsResult.success) {
    throw new WorkshopTavernHostError('settings-response-invalid', 'SillyTavern settings persistence was not confirmed');
  }
  const charLore = settingsResult.data.world_info_settings.world_info.charLore ?? [];
  const characterName = characterId.replace(/\.[^/.]+$/u, '');
  const matches = charLore.filter((entry) => isRecord(entry) && entry.name === characterName);
  if (matches.length > 1) {
    throw new WorkshopTavernHostError('character-binding-record-duplicate', 'SillyTavern settings persistence was not confirmed');
  }
  if (matches.length === 0) return Object.freeze([]);
  const binding = persistedCharacterBindingSchema.safeParse(matches[0]);
  if (!binding.success) {
    throw new WorkshopTavernHostError('character-bindings-invalid', 'SillyTavern settings persistence was not confirmed');
  }
  return Object.freeze([...(binding.data.extraBooks ?? [])]);
}

async function readPersistedAdditionalBindings(
  sourceWindow: Window,
  characterId: string,
): Promise<readonly string[]> {
  const persisted = await readPersistedTavernSettings(sourceWindow);
  return projectPersistedAdditionalBindings(persisted, characterId);
}

function readCurrentCharacterBindings(
  sourceWindow: Window,
): CharacterWorldbookBindings {
  const source = sourceWindow as Window & Record<string, unknown>;
  const getCharWorldbookNames = source.getCharWorldbookNames;
  if (typeof getCharWorldbookNames !== 'function') {
    throw new WorkshopTavernHostError('host-capability-unavailable', 'SillyTavern character bindings are unavailable');
  }
  return parseCharacterWorldbookBindings(
    getCharWorldbookNames.call(sourceWindow, 'current'),
  );
}

async function captureWorkshopCharacterBindings(
  sourceWindow: Window,
  readCharacter: PersistedCharacterReader = readPersistedCharacter,
  readSettings: PersistedSettingsReader = (signal) => readPersistedTavernSettings(sourceWindow, signal),
  signal?: AbortSignal,
): Promise<CharacterWorldbookBindings> {
  const initialCharacter = getCurrentCharacterRegexState(sourceWindow);
  const initialBindings = readCurrentCharacterBindings(sourceWindow);
  const [persistedCharacter, persistedSettings] = await Promise.all([
    readCharacter(
      sourceWindow,
      initialCharacter.context,
      initialCharacter.avatar,
      signal,
    ),
    readSettings(signal),
  ]);
  const finalCharacter = getCurrentCharacterRegexState(sourceWindow);
  const finalBindings = readCurrentCharacterBindings(sourceWindow);
  if (
    finalCharacter.characterId !== initialCharacter.characterId
    || finalCharacter.avatar !== initialCharacter.avatar
    || !sameHostValue(finalBindings, initialBindings)
  ) {
    throw new WorkshopTavernHostError('character-changed', 'SillyTavern character changed while reading');
  }
  const persistedBindings = Object.freeze({
    primary: readCharacterPrimaryWorldbookFromPayload(persistedCharacter),
    additional: Object.freeze(cloneHostValue(
      sourceWindow,
      projectPersistedAdditionalBindings(
        persistedSettings,
        initialCharacter.avatar,
      ),
    )),
  });
  if (!sameHostValue(persistedBindings, finalBindings)) {
    throw new WorkshopTavernHostError('character-bindings-unsynchronized', 'SillyTavern character bindings are not synchronized');
  }
  return persistedBindings;
}

async function mutateWorkshopCharacterRegexes(
  sourceWindow: Window,
  input: unknown,
  getOneCharacter: WorkshopTavernCharacterRefresh,
): Promise<void> {
  let submitted = false;
  try {
    const mutation = parseCharacterRegexMutation(input);
    const initialState = getCurrentCharacterRegexState(sourceWindow);
    const {
      context,
      characterId,
      avatar,
      character,
      regexes,
    } = initialState;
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
        throw new WorkshopTavernHostError(
          'schema-invalid',
          'SillyTavern character Regex data is incompatible',
        );
      }
      currentRaw.push({ ...raw, id: raw.id });
    }

    const removedIds = new Set(mutation.removals.map(({ id }) => id));
    for (const removal of mutation.removals) {
      const matches = currentRaw.filter((raw) => (
        raw.id === removal.id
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
    const persistedOrderedRaw = toPersistedJsonValue(
      orderedRaw,
      'SillyTavern character Regex data is incompatible',
    );
    if (!Array.isArray(persistedOrderedRaw)) {
      throw new WorkshopTavernHostError(
        'schema-invalid',
        'SillyTavern character Regex data is incompatible',
      );
    }

    assertCurrentCharacterEditorCanMutate(character);

    const persistedBefore = await readPersistedCharacterRegexes(
      sourceWindow,
      context,
      mutation.target.avatar,
    );
    const expectedBefore = toPersistedJsonValue(
      mutation.expectedRawRegexes,
      'SillyTavern character persistence was not confirmed',
    );
    if (!sameHostValue(persistedBefore, expectedBefore)) {
      throwMutationConflict('Workshop character Regex target changed');
    }

    const writeState = getCurrentCharacterRegexState(sourceWindow);
    if (
      !Object.is(writeState.characterId, mutation.target.sessionIndex)
      || writeState.avatar !== mutation.target.avatar
      || !sameHostValue(writeState.regexes, mutation.expectedRawRegexes)
    ) {
      throwMutationConflict('Workshop character Regex mutation is incompatible');
    }
    const selectCharacterById = writeState.context.selectCharacterById;
    const reloadCurrentChat = writeState.context.reloadCurrentChat;
    if (
      typeof selectCharacterById !== 'function'
      || typeof reloadCurrentChat !== 'function'
    ) {
      throw new WorkshopTavernHostError(
        'host-capability-unavailable',
        'SillyTavern character refresh is unavailable',
      );
    }
    assertCurrentCharacterEditorCanMutate(writeState.character);
    await postTavern(
      sourceWindow,
      writeState.context,
      '/api/characters/merge-attributes',
      {
        avatar: mutation.target.avatar,
        data: { extensions: { regex_scripts: persistedOrderedRaw } },
      },
      undefined,
      () => { submitted = true; },
    );
    await confirmCharacterRegexPersistence(
      sourceWindow,
      writeState.context,
      mutation.target.avatar,
      persistedOrderedRaw,
    );
    await getOneCharacter(mutation.target.avatar);
    const refreshedState = getCurrentCharacterRegexState(sourceWindow);
    if (
      !Object.is(refreshedState.characterId, mutation.target.sessionIndex)
      || refreshedState.avatar !== mutation.target.avatar
      || !sameHostValue(refreshedState.regexes, persistedOrderedRaw)
    ) {
      throw new TypeError('SillyTavern character Regex state was not synchronized');
    }
    await selectCharacterById.call(
      writeState.context,
      mutation.target.sessionIndex,
      { switchMenu: false },
    );
    await reloadCurrentChat.call(writeState.context);
    confirmCurrentCharacterRegexState(
      sourceWindow,
      mutation.target,
      persistedOrderedRaw,
    );
  } catch (error) {
    if (submitted || (isRecord(error) && error.code === MUTATION_CONFLICT_CODE
      && error.owner === MUTATION_CONFLICT_OWNER)) throw error;
    // Only this owner knows that the persistence POST has not been invoked.
    throwMutationNotSubmitted(error);
  }
}

async function setWorkshopWorldbookEntriesEnabled(
  sourceWindow: Window,
  eventOn: TavernEventOn,
  eventRemoveListener: TavernEventRemoveListener,
  store: PersistedWorldbookStore,
  name: unknown,
  input: unknown,
): Promise<void> {
  if (typeof name !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  const changes = parseWorldbookEnabledChanges(input);
  const context = getSillyTavernContext(sourceWindow);
  const saveWorldInfo = context.saveWorldInfo;
  const reloadWorldInfoEditor = context.reloadWorldInfoEditor;
  if (
    typeof saveWorldInfo !== 'function'
    || typeof reloadWorldInfoEditor !== 'function'
  ) {
    throw new TypeError('SillyTavern Worldbook writer is unavailable');
  }
  let currentState: WorkshopWorldbookState;
  try {
    currentState = await readWorkshopWorldbookState(store, name);
  } catch (cause) {
    throwMutationNotSubmitted(cause);
  }
  if (currentState.status !== 'present') {
    throwMutationConflict('SillyTavern Worldbook target changed');
  }
  const currentData = currentState.raw;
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
    eventRemoveListener,
    store,
    name,
    (data) => sameHostValue(data, targetData),
    async (beginCommit) => {
      beginCommit();
      await saveWorldInfo.call(context, name, targetData);
    },
  );
  try {
    void Promise.resolve(reloadWorldInfoEditor.call(context, name)).catch(
      () => undefined,
    );
  } catch {
    // Editor refresh is best-effort UI work after durable persistence.
  }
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
  const setCurrentCharLorebooks = source.setCurrentCharLorebooks;
  if (
    typeof getCurrentCharacterId !== 'function'
    || typeof getCharWorldbookNames !== 'function'
    || typeof setCurrentCharLorebooks !== 'function'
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
  const persistedBefore = await readPersistedAdditionalBindings(
    sourceWindow,
    expectedCharacterId,
  );
  if (!sameHostValue(persistedBefore, expectedBindings.additional)) {
    throwMutationConflict('Workshop character bindings changed');
  }
  const confirmedCharacterId: unknown = getCurrentCharacterId.call(sourceWindow);
  const confirmedBindings: unknown = getCharWorldbookNames.call(
    sourceWindow,
    'current',
  );
  if (
    confirmedCharacterId !== expectedCharacterId
    || !sameHostValue(confirmedBindings, expectedBindings)
  ) {
    throwMutationConflict('Workshop character binding target changed');
  }
  await setCurrentCharLorebooks.call(sourceWindow, {
    additional: targetBindings.additional,
  });
  await saveSettings();
  const persistedAdditional = await readPersistedAdditionalBindings(
    sourceWindow,
    expectedCharacterId,
  );
  if (!sameHostValue(persistedAdditional, targetBindings.additional)) {
    // The readback decoded; native saveSettings can defer or swallow a failed
    // save, so a mismatch is not malformed settings.
    throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern settings persistence was not confirmed');
  }
}

export function createWorkshopTavernOwnerBridge(
  sourceWindow: Window,
  characterRefresh?: WorkshopTavernCharacterRefresh,
): Readonly<Record<string, unknown>> {
  const source = sourceWindow as Window & Record<string, unknown>;
  const getOneCharacter = requireOwnerRuntimeCapabilities(sourceWindow, characterRefresh);
  const bridge: Record<string, unknown> = {};
  for (const name of requiredOwnerFunctions) {
    const candidate = source[name];
    if (typeof candidate !== 'function') {
      throwMissingHostApi('JS-Slash-Runner', name);
    }
    if ((requiredBridgeFunctions as readonly string[]).includes(name)) {
      bridge[name] = candidate.bind(sourceWindow);
    }
  }

  const eventOnCandidate = source.eventOn;
  if (typeof eventOnCandidate !== 'function') {
    throwMissingHostApi('JS-Slash-Runner', 'eventOn');
  }
  const eventOn = eventOnCandidate as TavernEventOn;
  const eventRemoveListenerCandidate = source.eventRemoveListener;
  if (typeof eventRemoveListenerCandidate !== 'function') {
    throwMissingHostApi('JS-Slash-Runner', 'eventRemoveListener');
  }
  const eventRemoveListener = eventRemoveListenerCandidate as TavernEventRemoveListener;
  const createOrReplaceWorldbookCandidate = source.createOrReplaceWorldbook;
  if (typeof createOrReplaceWorldbookCandidate !== 'function') {
    throwMissingHostApi('JS-Slash-Runner', 'createOrReplaceWorldbook');
  }
  const createOrReplaceWorldbook = createOrReplaceWorldbookCandidate as (
    ...args: unknown[]
  ) => unknown;
  const builtin = source.builtin;
  if (!isRecord(builtin) || typeof builtin.saveSettings !== 'function') {
    throwMissingHostApi('JS-Slash-Runner', 'builtin.saveSettings');
  }
  const saveSettings = builtin.saveSettings.bind(builtin) as TavernSettingsWriter;
  const persistedWorldbooks = createPersistedWorldbookStore(sourceWindow);
  Object.assign(bridge, createWorkshopReadBridge(sourceWindow, persistedWorldbooks));
  // In-flight host Worldbook loads, shared because they cannot be aborted.
  const hostWorldbookLoads = new Map<string, Promise<unknown>>();
  bridge.createWorkshopReadScope = (options?: unknown) => (
    createWorkshopReadScope(sourceWindow, readScopeFreshness(options), hostWorldbookLoads)
  );
  bridge.createOrReplaceWorldbook = durableWorldbookWriter(
    sourceWindow,
    eventOn,
    eventRemoveListener,
    createOrReplaceWorldbook,
    persistedWorldbooks,
  );
  bridge.captureWorkshopRegexExecution = () => (
    captureWorkshopRegexExecution(sourceWindow)
  );
  bridge.getWorkshopGlobalRegexes = () => (
    readWorkshopGlobalRegexes(sourceWindow)
  );
  bridge.getWorkshopPresetRegexes = () => (
    readWorkshopPresetRegexes(sourceWindow)
  );
  bridge.mutateWorkshopCharacterRegexes = (input: unknown) => (
    mutateWorkshopCharacterRegexes(sourceWindow, input, getOneCharacter)
  );
  bridge.setWorkshopWorldbookEntriesEnabled = (
    name: unknown,
    changes: unknown,
  ) => setWorkshopWorldbookEntriesEnabled(
    sourceWindow,
    eventOn,
    eventRemoveListener,
    persistedWorldbooks,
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
      eventRemoveListener,
      'chat_id_changed',
      listener as (...args: unknown[]) => void,
    );
  };
  bridge.onWorldbookChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop Worldbook listener must be a function');
    }
    return subscribeTavernEvent(
      sourceWindow,
      eventOn,
      eventRemoveListener,
      'worldinfo_updated',
      listener as (...args: unknown[]) => void,
    );
  };
  return Object.freeze(bridge);
}
