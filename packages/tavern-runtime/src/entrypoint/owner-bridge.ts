import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import { createHostTimeoutError, withHostReadDeadline } from '../host-operations/deadline';
import {
  HOST_READ_TIMEOUT_MS,
  HOST_WRITE_TIMEOUT_MS,
  MUTATION_NOT_SUBMITTED_CODE,
  WorkshopTavernHostError,
} from '../host-operations/errors';
import {
  subscribeHostEvent,
  watchHostEvent,
  type HostEventListener,
  type HostEventSource,
} from '../host-operations/events';
import { postTavern } from '../host-operations/http';
import { readSillyTavernContext, type SillyTavernContext } from '../host-operations/host-window';
import { createHostOperationScope, type HostOperationScope } from '../host-operations/scope';
import { WorkshopBootstrapError } from './bootstrap-error';
import type { WorkshopTavernCharacterRefresh } from './character-refresh';
import {
  readScopeFreshness,
  readTavernHelperScriptCollectionApi,
  createWorkshopReadBridge,
  createWorkshopReadScope,
} from './capture-read-scope';
import {
  persistedWorldbookNameSchema,
  type PersistedWorldbookStore,
  type CharacterRegexTarget,
  type WorkshopWorldbookState,
  isRecord,
  cloneHostValue,
  getCurrentCharacterRegexState,
  sameHostValue,
  samePersistedHostValue,
  parseCharacterWorldbookBindings,
  createPersistedWorldbookStore,
  readWorkshopWorldbookState,
  projectPersistedWorldbookEntries,
  readCharacterRegexesFromPayload,
  withoutHostAssignedRegexIds,
  readPersistedCharacter,
  readPersistedTavernSettings,
  projectPersistedAdditionalBindings,
  assertCharacterScriptTreesWritable,
  observeCharacterScriptTrees,
  readCharacterScriptTrees,
  sameCharacterScriptsIgnoringRuntimeState,
} from './owner-host';

const MUTATION_CONFLICT_CODE = 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT';
const MUTATION_CONFLICT_OWNER = 'daoyuan-workshop-tavern-owner';

const CHARACTER_EDITOR_JSON_SELECTOR = '#character_json_data';

const CHARACTER_POOL_SCAN_PROMPT_KEY = 'daoyuan-workshop-character-pool-scan';
// SillyTavern extension_prompt_types.NONE: World Info scans the prompt, but
// it is never placed in the model request.
const EXTENSION_PROMPT_NONE = -1;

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
  'saveSettingsDebounced',
] as const;

type TavernEventSubscription = Readonly<{
  stop(): void;
}>;

/** Tavern Helper's window-level `eventOn` and `eventRemoveListener`. */
type TavernEventFunction = (event: string, listener: HostEventListener) => unknown;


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

type CharacterScriptMutation = Readonly<{
  target: CharacterRegexTarget;
  expectedRawTrees: readonly unknown[];
  removals: readonly string[];
  updates: readonly (
    | Readonly<{ id: string; mode: 'enabled'; enabled: boolean }>
    | Readonly<{ id: string; mode: 'replace'; existing: boolean; fields: Readonly<Record<string, unknown>> }>
  )[];
}>;

type WorldbookEnabledChange = Readonly<{
  uid: number;
  expectedEnabled: boolean;
  enabled: boolean;
}>;

function throwMutationConflict(message: string): never {
  throw Object.assign(new TypeError(message), {
    code: MUTATION_CONFLICT_CODE,
    owner: MUTATION_CONFLICT_OWNER,
  });
}

function throwMutationNotSubmitted(cause: unknown): never {
  throw Object.assign(new TypeError('SillyTavern persistence was not confirmed', { cause }), {
    code: MUTATION_NOT_SUBMITTED_CODE,
    owner: MUTATION_CONFLICT_OWNER,
  });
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
  const context = readSillyTavernContext(sourceWindow);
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

function parseCharacterScriptMutation(input: unknown): CharacterScriptMutation {
  if (
    !isRecord(input)
    || !isRecord(input.target)
    || (
      typeof input.target.sessionIndex !== 'string'
      && typeof input.target.sessionIndex !== 'number'
    )
    || typeof input.target.avatar !== 'string'
    || input.target.avatar.length === 0
    || !Array.isArray(input.expectedRawTrees)
    || !Array.isArray(input.removals)
    || input.removals.some((id) => typeof id !== 'string' || id.length === 0)
    || !Array.isArray(input.updates)
  ) {
    throw new TypeError('Workshop character script mutation is invalid');
  }
  const updates = input.updates.map((update): CharacterScriptMutation['updates'][number] => {
    if (!isRecord(update) || typeof update.id !== 'string' || update.id.length === 0) {
      throw new TypeError('Workshop character script mutation is invalid');
    }
    if (update.mode === 'enabled' && typeof update.enabled === 'boolean') {
      return { id: update.id, mode: 'enabled', enabled: update.enabled };
    }
    if (
      update.mode === 'replace'
      && typeof update.existing === 'boolean'
      && isRecord(update.fields)
      && update.fields.type === 'script'
      && update.fields.id === update.id
    ) {
      return { id: update.id, mode: 'replace', existing: update.existing, fields: update.fields };
    }
    throw new TypeError('Workshop character script mutation is invalid');
  });
  const ids = [...input.removals as string[], ...updates.map(({ id }) => id)];
  if (new Set(ids).size !== ids.length) {
    throw new TypeError('Workshop character script mutation is invalid');
  }
  return {
    target: {
      sessionIndex: input.target.sessionIndex as string | number,
      avatar: input.target.avatar,
    },
    expectedRawTrees: input.expectedRawTrees,
    removals: input.removals as string[],
    updates,
  };
}

/** Every ID a collection holds: top-level items and folder members. */
function characterScriptIdCounts(trees: readonly unknown[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const item of observeCharacterScriptTrees(trees)) {
    const ids = item.kind === 'script' ? [item.script.id] : [item.id, ...item.scriptIds];
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/**
 * Applies removals and updates by host ID to the stored collection. Every
 * other item, folders included, keeps its position and stored value; new
 * scripts are appended. A targeted ID must name exactly one top-level script.
 */
function applyCharacterScriptMutation(
  stored: readonly unknown[],
  mutation: CharacterScriptMutation,
): unknown[] {
  const counts = characterScriptIdCounts(stored);
  const topLevelScriptIndex = (id: string): number => {
    const indexes = stored.flatMap((item, index) => (
      isRecord(item) && item.type === 'script' && String(item.id) === id ? [index] : []
    ));
    if (indexes.length !== 1 || counts.get(id) !== 1) {
      throwMutationConflict('Workshop character script target changed');
    }
    return indexes[0]!;
  };
  const replacements = new Map<number, unknown>();
  const removed = new Set<number>();
  const appended: unknown[] = [];
  for (const id of mutation.removals) removed.add(topLevelScriptIndex(id));
  for (const update of mutation.updates) {
    if (update.mode === 'replace' && !update.existing) {
      if (counts.has(update.id)) {
        throwMutationConflict('Workshop character script target changed');
      }
      appended.push(update.fields);
      continue;
    }
    const index = topLevelScriptIndex(update.id);
    replacements.set(index, update.mode === 'enabled'
      ? { ...(stored[index] as Record<string, unknown>), enabled: update.enabled }
      : update.fields);
  }
  return [
    ...stored.flatMap((item, index) => (
      removed.has(index) ? [] : [replacements.has(index) ? replacements.get(index) : item]
    )),
    ...appended,
  ];
}

/**
 * The only writer of the current character's Tavern Helper scripts. Helper's
 * `replaceScriptTrees` sets its in-memory store synchronously and saves it
 * later through `writeExtensionField`, whose failure it only logs
 * (`src/function/script.ts`, `src/store/settings/character.ts`,
 * `src/util/tavern.ts` at cee1fb45). So the collection is persisted with
 * SillyTavern's character persistence first, read back, loaded into
 * SillyTavern's character memory, and only then handed to Helper, which is
 * when Helper starts, restarts or stops script iframes for it.
 */
async function mutateWorkshopCharacterScripts(
  write: HostOperationScope,
  sourceWindow: Window,
  input: unknown,
  getOneCharacter: WorkshopTavernCharacterRefresh,
  scriptApi: NonNullable<ReturnType<typeof readTavernHelperScriptCollectionApi>>,
): Promise<void> {
  let submitted = false;
  try {
    const mutation = parseCharacterScriptMutation(input);
    const initialState = getCurrentCharacterRegexState(sourceWindow);
    if (
      !Object.is(initialState.characterId, mutation.target.sessionIndex)
      || initialState.avatar !== mutation.target.avatar
    ) {
      throwMutationConflict('Workshop character script mutation is incompatible');
    }
    // Helper would save the collection into whichever namesake its store holds.
    if (readHelperCharacterKey(sourceWindow, initialState) === null) {
      throw new WorkshopTavernHostError(
        'character-scripts-unsynchronized',
        'Tavern Helper cannot tell this character from another with the same name',
      );
    }
    const persistedBefore = await readForWrite(
      write,
      'readPersistedCharacter',
      (signal) => readPersistedCharacter(sourceWindow, initialState.context, mutation.target.avatar, signal),
    );
    assertCharacterScriptTreesWritable(persistedBefore);
    const stored = readCharacterScriptTrees(persistedBefore);
    // Running scripts may have saved their own data, buttons or info since the
    // capture; any other change means the reviewed collection is stale.
    if (!sameCharacterScriptsIgnoringRuntimeState(stored, mutation.expectedRawTrees)) {
      throwMutationConflict('Workshop character script target changed');
    }
    const writeState = getCurrentCharacterRegexState(sourceWindow);
    if (
      !Object.is(writeState.characterId, mutation.target.sessionIndex)
      || writeState.avatar !== mutation.target.avatar
    ) {
      throwMutationConflict('Workshop character script mutation is incompatible');
    }
    // A Helper save still in flight would later overwrite this write with the
    // collection it loaded, so the loaded card must equal persistence exactly.
    if (!sameHostValue(readCharacterScriptTrees(writeState.character), stored)) {
      throwMutationConflict('Tavern Helper character scripts have unsaved changes');
    }
    const target = toPersistedJsonValue(
      applyCharacterScriptMutation(stored, mutation),
      'Tavern Helper character scripts are incompatible',
    );
    if (!Array.isArray(target)) {
      throw new WorkshopTavernHostError('schema-invalid', 'Tavern Helper character scripts are incompatible');
    }
    observeCharacterScriptTrees(target);
    const refreshEditor = requireCharacterEditorRefresh(writeState.context);
    await postTavern(
      sourceWindow,
      writeState.context,
      '/api/characters/merge-attributes',
      {
        avatar: mutation.target.avatar,
        data: { extensions: { tavern_helper: { scripts: target } } },
      },
      undefined,
      () => { submitted = true; },
    );
    const persisted = readCharacterScriptTrees(await readForWrite(
      write,
      'readPersistedCharacter',
      (signal) => readPersistedCharacter(sourceWindow, writeState.context, mutation.target.avatar, signal),
    ));
    if (!sameHostValue(persisted, target)) {
      throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern character persistence was not confirmed');
    }
    // Helper's next save writes SillyTavern's loaded card, so it must hold the
    // confirmed collection before Helper's store does.
    await getOneCharacter(mutation.target.avatar);
    const loaded = getCurrentCharacterRegexState(sourceWindow);
    if (
      !Object.is(loaded.characterId, mutation.target.sessionIndex)
      || loaded.avatar !== mutation.target.avatar
      || !sameHostValue(readCharacterScriptTrees(loaded.character), target)
    ) {
      throw new WorkshopTavernHostError(
        'character-scripts-unsynchronized',
        'SillyTavern did not load the confirmed character scripts',
      );
    }
    // The check above and this activation run in one task, so the store
    // that receives the collection belongs to the confirmed character.
    scriptApi.replaceScriptTrees.call(
      sourceWindow,
      cloneHostValue(sourceWindow, target),
      { type: 'character' },
    );
    const active: unknown = scriptApi.getScriptTrees.call(sourceWindow, { type: 'character' });
    if (
      !Array.isArray(active)
      || !sameHostValue(observeCharacterScriptTrees(active), observeCharacterScriptTrees(target))
    ) {
      throw new WorkshopTavernHostError(
        'character-scripts-unsynchronized',
        'Tavern Helper did not load the confirmed character scripts',
      );
    }
    // Binding a Worldbook also saves the character form; refresh its JSON
    // so that save cannot restore the old scripts.
    await refreshEditor(mutation.target.sessionIndex);
    const current = getCurrentCharacterRegexState(sourceWindow);
    if (
      !Object.is(current.characterId, mutation.target.sessionIndex)
      || current.avatar !== mutation.target.avatar
      // Helper may already have saved its parsed copy or script startup state.
      || !sameCharacterScriptsIgnoringRuntimeState(readCharacterScriptTrees(current.character), target)
      || (typeof current.character.json_data === 'string'
        && readCurrentCharacterEditorJsonData(sourceWindow) !== current.character.json_data)
    ) {
      throw new WorkshopTavernHostError(
        'character-response-invalid',
        'SillyTavern character editor state was not synchronized',
      );
    }
  } catch (error) {
    if (submitted || (isRecord(error) && error.code === MUTATION_CONFLICT_CODE
      && error.owner === MUTATION_CONFLICT_OWNER)) throw error;
    throwMutationNotSubmitted(error);
  }
}

/**
 * How the running Tavern Helper release identifies the current character: by
 * display name before 4.11.0, by avatar since (`src/store/scripts.ts`,
 * `src/store/settings/character.ts`, JS-Slash-Runner bf19f07d). A name-keyed
 * release keeps the previous card's store when the user switches between
 * cards sharing a display name, so such a card has no identity: null.
 */
function readHelperCharacterKey(
  sourceWindow: Window,
  { context, character, avatar }: ReturnType<typeof getCurrentCharacterRegexState>,
): Readonly<{ byAvatar: boolean; key: string }> | null {
  const readVersion = (sourceWindow as Window & Record<string, unknown>).getTavernHelperVersion;
  const version: unknown = typeof readVersion === 'function'
    ? (readVersion as () => unknown).call(sourceWindow)
    : undefined;
  const release = typeof version === 'string' ? /^(\d+)\.(\d+)\.\d+/u.exec(version) : null;
  if (release === null) throw new TypeError('Tavern Helper version is unavailable');
  const major = Number(release[1]);
  if (major > 4 || (major === 4 && Number(release[2]) >= 11)) {
    return Object.freeze({ byAvatar: true, key: avatar });
  }
  const { name } = character;
  if (typeof name !== 'string') return null;
  const namesakes = Object.values(context.characters as object).filter((card: unknown) => (
    isRecord(card) && card.name === name
  ));
  return namesakes.length === 1 ? Object.freeze({ byAvatar: false, key: name }) : null;
}

/**
 * Tavern Helper's character master switch: `script.enabled.characters` in its
 * extension settings (`src/type/settings.ts`). It is read, never changed. From
 * 4.11.0 Helper reads a list an earlier release stored by name as avatars,
 * without saving it back (`src/store/settings/global.ts`).
 */
function captureWorkshopScriptExecution(sourceWindow: Window): Readonly<{
  characterEnabled: boolean;
}> {
  const state = getCurrentCharacterRegexState(sourceWindow);
  const helperSettings = getExtensionSettings(state.context).tavern_helper;
  if (helperSettings === undefined) return Object.freeze({ characterEnabled: false });
  if (!isRecord(helperSettings)) {
    throw new TypeError('Tavern Helper settings are unavailable');
  }
  const script = helperSettings.script;
  const enabled = isRecord(script) ? script.enabled : undefined;
  const characters = isRecord(enabled) ? enabled.characters : undefined;
  if (script === undefined || enabled === undefined || characters === undefined) {
    return Object.freeze({ characterEnabled: false });
  }
  const listed = z.array(z.string()).parse(characters);
  const identity = readHelperCharacterKey(sourceWindow, state);
  if (identity === null) throw new TypeError('Tavern Helper cannot identify this character');
  const effective = identity.byAvatar && listed.length > 0 && !listed[0]!.endsWith('.png')
    ? listed.map((item) => (item.endsWith('.png') ? item : `${item}.png`))
    : listed;
  return Object.freeze({ characterEnabled: effective.includes(identity.key) });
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

/** Tavern Helper's window-level event API in the shape host operations subscribe through. */
function tavernEventSource(
  sourceWindow: Window,
  eventOn: TavernEventFunction,
  eventRemoveListener: TavernEventFunction,
): HostEventSource {
  return (event, listener) => {
    eventOn.call(sourceWindow, event, listener);
    return () => { eventRemoveListener.call(sourceWindow, event, listener); };
  };
}

/** A subscription its consumer owns through the bridge's shipped `{ stop }` shape. */
function subscribeTavernEvent(
  events: HostEventSource,
  event: string,
  listener: HostEventListener,
): TavernEventSubscription {
  const subscription = createHostOperationScope({ operation: `${event} subscription` });
  subscribeHostEvent(subscription, events, event, listener);
  return Object.freeze({ stop: () => subscription.end() });
}

/**
 * Runs a write as one owner operation. Its reads, confirmation subscription
 * and timers end with it, however it ends; the write call itself never
 * receives a signal. Failures reach the caller, which owns reporting.
 */
async function runOwnerWrite<T>(
  operation: string,
  write: (scope: HostOperationScope) => Promise<T>,
): Promise<T> {
  const scope = createHostOperationScope({ operation });
  try {
    return await write(scope);
  } finally {
    scope.end();
  }
}

/**
 * One owner read before or after a write, bounded by the host read deadline.
 * Its requests are aborted when the deadline expires or the write ends, so an
 * abandoned read starts no later stage.
 */
function readForWrite<T>(
  write: HostOperationScope,
  hostOperation: string,
  read: (signal: AbortSignal) => Promise<T>,
  worldbookName?: string,
): Promise<T> {
  return withHostReadDeadline(write, {
    hostOperation,
    ...(worldbookName === undefined ? {} : { worldbookName }),
  }, read);
}

/**
 * Rereads a Worldbook whose settings index entry this operation already proved.
 * SillyTavern answers a missing file with `{ entries: {} }`, so content equal
 * to any other value also proves that the file still exists; only a
 * comparison with that placeholder reloads the settings index.
 */
async function rereadWorkshopWorldbook(
  write: HostOperationScope,
  store: PersistedWorldbookStore,
  worldbookName: string,
  expected: unknown,
): Promise<unknown> {
  persistedWorldbookNameSchema.parse(worldbookName);
  if (!sameHostValue(expected, { entries: {} })) {
    return readForWrite(
      write,
      'readWorkshopWorldbook',
      (signal) => store.read(worldbookName, signal),
      worldbookName,
    );
  }
  const state = await readWorldbookBeforeWrite(write, store, worldbookName);
  return state.status === 'present' ? state.raw : undefined;
}

/**
 * Writes, then waits for SillyTavern's `worldinfo_updated` with the committed
 * data and confirms it against persistence. The subscription starts before
 * the write so the event cannot be missed. A save that is never confirmed
 * fails after the write deadline, so the subscription and its fence never
 * outlive the write.
 */
async function withDurableWorldbookConfirmation<T>(
  write: HostOperationScope,
  events: HostEventSource,
  store: PersistedWorldbookStore,
  worldbookName: string,
  matchesTarget: (data: unknown) => boolean,
  operation: (beginCommit: () => void) => Promise<T>,
): Promise<T> {
  let commitStarted = false;
  const confirmation = watchHostEvent(
    write,
    events,
    'worldinfo_updated',
    (updatedName, data) => commitStarted && updatedName === worldbookName && matchesTarget(data),
  );
  const result = await operation(() => {
    commitStarted = true;
  });
  const submittedAt = performance.now();
  const committed = await confirmation.next(submittedAt + HOST_WRITE_TIMEOUT_MS);
  if (committed === null) {
    throw createHostTimeoutError(
      `SillyTavern Worldbook save was not confirmed after ${HOST_WRITE_TIMEOUT_MS} ms`,
      HOST_WRITE_TIMEOUT_MS,
      submittedAt,
    );
  }
  const committedData = committed[1];
  let persisted: unknown;
  try {
    // Every caller checks this name in the settings index before committing.
    persisted = await rereadWorkshopWorldbook(write, store, worldbookName, committedData);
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
}

/**
 * The fresh index and body read before a Worldbook write. It is bounded by
 * the host read deadline and aborted when it expires, so a late settings
 * response starts no body request. Nothing has been submitted when it fails,
 * so the failure is reported before submission.
 */
function readWorldbookBeforeWrite(
  write: HostOperationScope,
  store: PersistedWorldbookStore,
  worldbookName: string,
): Promise<WorkshopWorldbookState> {
  return readForWrite(
    write,
    'readWorkshopWorldbookSnapshot',
    (signal) => readWorkshopWorldbookState(store, worldbookName, signal),
    worldbookName,
  );
}

/** The target's raw must be the one the caller captured, unknown fields included. */
function matchesExpectedWorldbookRaw(
  raw: unknown,
  expected: string | Readonly<Record<string, unknown>>,
): boolean {
  if (typeof expected !== 'string') return sameHostValue(raw, expected);
  try {
    return requireCanonicalJson(raw) === expected;
  } catch {
    // A raw book that is not canonical JSON cannot be the one that was captured.
    return false;
  }
}

/**
 * `expectedRaw` is `null` when the target must not exist yet, or the raw book
 * the replacement is based on: its canonical JSON (the capture's
 * `rawFingerprint`), or the raw object itself from an earlier release's
 * adapter. This is the only read before the write, and it is fresh.
 */
function durableWorldbookWriter(
  sourceWindow: Window,
  events: HostEventSource,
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
    if (expectedRaw !== null && typeof expectedRaw !== 'string' && !isRecord(expectedRaw)) {
      throw new TypeError('Workshop Worldbook precondition is invalid');
    }
    const parsedOptions = worldbookWriteOptionsSchema.parse(options);
    const expectedEntries = cloneHostValue(sourceWindow, targetEntries);
    return runOwnerWrite('managed worldbook write', (scope) => withDurableWorldbookConfirmation(
      scope,
      events,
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
        // ambiguous after the capture must not be written.
        let state: WorkshopWorldbookState;
        try {
          state = await readWorldbookBeforeWrite(scope, store, worldbookName);
        } catch (cause) {
          throwMutationNotSubmitted(cause);
        }
        if (
          (expectedRaw === null && state.status !== 'absent')
          || (
            expectedRaw !== null
            && (
              state.status !== 'present'
              || !matchesExpectedWorldbookRaw(state.raw, expectedRaw)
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
    ));
  };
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

/**
 * The generation-start facts the character-pool preparation needs, or null
 * when no single character owns the Regex scope (group chats).
 */
function readCharacterPoolGeneration(sourceWindow: Window): Readonly<{
  chatId: unknown;
  lastMessageId: number;
  regexExecutionAllowed: boolean;
  regexes: readonly unknown[];
}> | null {
  const context = readSillyTavernContext(sourceWindow);
  if (context.characterId === undefined || context.characterId === null) {
    return null;
  }
  const getCurrentChatId = context.getCurrentChatId;
  const chat = context.chat;
  if (typeof getCurrentChatId !== 'function' || !Array.isArray(chat)) {
    throw new TypeError('SillyTavern chat state is unavailable');
  }
  const chatId: unknown = getCurrentChatId.call(context);
  const { regexes } = getCurrentCharacterRegexState(sourceWindow);
  const execution = captureWorkshopRegexExecution(sourceWindow);
  return Object.freeze({
    chatId,
    lastMessageId: chat.length - 1,
    regexExecutionAllowed: execution.extensionEnabled && execution.characterAllowed,
    regexes: Object.freeze(cloneHostValue(sourceWindow, regexes)),
  });
}

/**
 * SillyTavern and Tavern Helper mark the body from the point a request passes
 * its preflight checks until it ends; a request that exits during preflight
 * (offline, failed ping) never marks it.
 */
function isHostGenerating(sourceWindow: Window): boolean {
  const { document } = sourceWindow as Window & Record<string, unknown>;
  const body = isRecord(document) ? document.body : undefined;
  return isRecord(body) && isRecord(body.dataset) && body.dataset.generating === 'true';
}

/** Sets or removes the one extension prompt this feature owns. */
function setCharacterPoolScanInput(sourceWindow: Window, text: unknown): void {
  const context = readSillyTavernContext(sourceWindow);
  if (text === null) {
    const prompts = context.extensionPrompts;
    if (!isRecord(prompts)) {
      throw new TypeError('SillyTavern extension prompts are unavailable');
    }
    Reflect.deleteProperty(prompts, CHARACTER_POOL_SCAN_PROMPT_KEY);
    return;
  }
  if (typeof text !== 'string' || text.length === 0) {
    throw new TypeError('Workshop character-pool scan input must be text');
  }
  const setExtensionPrompt = context.setExtensionPrompt;
  if (typeof setExtensionPrompt !== 'function') {
    throw new TypeError('SillyTavern extension prompts are unavailable');
  }
  setExtensionPrompt.call(
    context,
    CHARACTER_POOL_SCAN_PROMPT_KEY,
    text,
    EXTENSION_PROMPT_NONE,
    0,
    true,
  );
}

function readWorkshopGlobalRegexes(sourceWindow: Window): readonly unknown[] {
  const context = readSillyTavernContext(sourceWindow);
  const globalRegexes = z.array(z.unknown()).parse(getExtensionSettings(context).regex ?? []);
  return Object.freeze(cloneHostValue(
    sourceWindow,
    globalRegexes,
  ));
}

function readWorkshopPresetRegexes(sourceWindow: Window): readonly unknown[] {
  const context = readSillyTavernContext(sourceWindow);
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

async function readPersistedCharacterRegexes(
  write: HostOperationScope,
  sourceWindow: Window,
  context: SillyTavernContext,
  avatar: string,
): Promise<readonly unknown[]> {
  const persisted = await readForWrite(
    write,
    'readPersistedCharacter',
    (signal) => readPersistedCharacter(sourceWindow, context, avatar, signal),
  );
  return readCharacterRegexesFromPayload(persisted);
}

async function confirmCharacterRegexPersistence(
  write: HostOperationScope,
  sourceWindow: Window,
  context: SillyTavernContext,
  avatar: string,
  expected: readonly unknown[],
): Promise<void> {
  const regexes = await readPersistedCharacterRegexes(
    write,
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
  throw new WorkshopTavernHostError(
    'character-response-invalid',
    'SillyTavern character editor state was not synchronized',
  );
}

// Owner character writes bypass the editor form, so every write re-selects the
// character before a native form save can restore the old card JSON.
function requireCharacterEditorRefresh(
  context: Readonly<Record<string, unknown>>,
): (sessionIndex: string | number) => Promise<void> {
  const selectCharacterById = context.selectCharacterById;
  if (typeof selectCharacterById !== 'function') {
    throw new WorkshopTavernHostError(
      'host-capability-unavailable',
      'SillyTavern character refresh is unavailable',
    );
  }
  return async (sessionIndex) => {
    await selectCharacterById.call(context, sessionIndex, { switchMenu: false });
  };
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
    || !sameHostValue(withoutHostAssignedRegexIds(refreshed.regexes, persistedExpected), persistedExpected)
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
    || !sameHostValue(withoutHostAssignedRegexIds(finalState.regexes, persistedExpected), persistedExpected)
  ) {
    throw new WorkshopTavernHostError(
      'character-response-invalid',
      'SillyTavern character editor state was not synchronized',
    );
  }
}

async function readPersistedAdditionalBindings(
  sourceWindow: Window,
  characterId: string,
  signal?: AbortSignal,
): Promise<readonly string[]> {
  const persisted = await readPersistedTavernSettings(sourceWindow, signal);
  return projectPersistedAdditionalBindings(persisted, characterId);
}

async function mutateWorkshopCharacterRegexes(
  write: HostOperationScope,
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
    } = initialState;
    const regexes = withoutHostAssignedRegexIds(initialState.regexes, mutation.expectedRawRegexes);
    if (
      !Object.is(characterId, mutation.target.sessionIndex)
      || avatar !== mutation.target.avatar
      || !samePersistedHostValue(regexes, mutation.expectedRawRegexes)
    ) {
      throwMutationConflict('Workshop character Regex mutation is incompatible');
    }
    // An item without an ID cannot be a target, so it is only kept as stored.
    const unaddressable = new Map<object, unknown>();
    const currentRaw = (cloneHostValue(sourceWindow, regexes) as readonly unknown[]).map((raw) => {
      if (isRecord(raw)) return raw as Record<string, unknown>;
      const holder: Record<string, unknown> = {};
      unaddressable.set(holder, raw);
      return holder;
    });

    const removedIds = new Set<unknown>(mutation.removals.map(({ id }) => id));
    for (const removal of mutation.removals) {
      const matches = currentRaw.filter((raw) => (
        raw.id === removal.id
      ));
      if (
        matches.length !== 1
        || matches[0]!.id !== removal.id
        || matches[0]!.scriptName !== removal.scriptName
        || !samePersistedHostValue(matches[0], removal.expected)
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
        || !samePersistedHostValue(existing, update.expected)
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

    const orderedIds = new Set<unknown>(mutation.managedOrderIds);
    const orderedRegexes = new Map(retainedRaw.flatMap((raw) => (
      orderedIds.has(raw.id) ? [[raw.id, raw] as const] : []
    )));
    if (orderedRegexes.size !== orderedIds.size) {
      throwMutationConflict('Workshop character Regex mutation is incompatible');
    }
    let orderIndex = 0;
    const orderedRaw = retainedRaw.map((raw) => {
      if (unaddressable.has(raw)) return unaddressable.get(raw);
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
      write,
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
      || !samePersistedHostValue(
        withoutHostAssignedRegexIds(writeState.regexes, mutation.expectedRawRegexes),
        mutation.expectedRawRegexes,
      )
    ) {
      throwMutationConflict('Workshop character Regex mutation is incompatible');
    }
    const refreshEditor = requireCharacterEditorRefresh(writeState.context);
    const reloadCurrentChat = writeState.context.reloadCurrentChat;
    if (typeof reloadCurrentChat !== 'function') {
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
      write,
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
      || !sameHostValue(withoutHostAssignedRegexIds(refreshedState.regexes, persistedOrderedRaw), persistedOrderedRaw)
    ) {
      throw new TypeError('SillyTavern character Regex state was not synchronized');
    }
    await refreshEditor(mutation.target.sessionIndex);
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

/** The current book with each change applied, or a conflict when it no longer matches the capture. */
function worldbookWithEntriesEnabled(
  sourceWindow: Window,
  currentState: WorkshopWorldbookState,
  changes: ReturnType<typeof parseWorldbookEnabledChanges>,
): Record<string, unknown> {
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
  return targetData;
}

async function setWorkshopWorldbookEntriesEnabled(
  sourceWindow: Window,
  events: HostEventSource,
  store: PersistedWorldbookStore,
  name: unknown,
  input: unknown,
): Promise<void> {
  if (typeof name !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  const changes = parseWorldbookEnabledChanges(input);
  const context = readSillyTavernContext(sourceWindow);
  const saveWorldInfo = context.saveWorldInfo;
  const reloadWorldInfoEditor = context.reloadWorldInfoEditor;
  if (
    typeof saveWorldInfo !== 'function'
    || typeof reloadWorldInfoEditor !== 'function'
  ) {
    throw new TypeError('SillyTavern Worldbook writer is unavailable');
  }
  await runOwnerWrite('worldbook entries write', async (write) => {
    let currentState: WorkshopWorldbookState;
    try {
      currentState = await readWorldbookBeforeWrite(write, store, name);
    } catch (cause) {
      throwMutationNotSubmitted(cause);
    }
    const targetData = worldbookWithEntriesEnabled(sourceWindow, currentState, changes);
    await withDurableWorldbookConfirmation(
      write,
      events,
      store,
      name,
      (data) => sameHostValue(data, targetData),
      async (beginCommit) => {
        beginCommit();
        await saveWorldInfo.call(context, name, targetData);
      },
    );
  });
  try {
    void Promise.resolve(reloadWorldInfoEditor.call(context, name)).catch(
      () => undefined,
    );
  } catch {
    // Editor refresh is best-effort UI work after durable persistence.
  }
}

/**
 * Confirms that SillyTavern persisted the additional bindings an operation
 * changed in memory. Nothing awaitable reports that: a debounced save returns
 * nothing, and native saveSettings resolves without saving while settings are
 * still loading or a response-length override is active (it reschedules its
 * debounced save instead) and after a request it caught as failed. A
 * successful save emits `settings_updated`; each one after the operation
 * began is checked against the persisted settings, because a save whose
 * payload predates the change emits it too. Without a matching save before
 * the deadline the readback stays a mismatch.
 */
async function confirmPersistedAdditionalBindings(
  write: HostOperationScope,
  events: HostEventSource,
  sourceWindow: Window,
  characterId: string,
  target: readonly string[],
  operation: () => Promise<void>,
): Promise<void> {
  const saves = watchHostEvent(write, events, 'settings_updated');
  await operation();
  const deadline = performance.now() + HOST_READ_TIMEOUT_MS;
  for (;;) {
    // Saves that arrive together are checked by one read.
    const saved = await saves.next(deadline);
    // Saves that keep arriving past the deadline get one last read, not more.
    const expired = saved === null || performance.now() >= deadline;
    const persisted = await readForWrite(
      write,
      'readPersistedSettings',
      (signal) => readPersistedAdditionalBindings(sourceWindow, characterId, signal),
    );
    if (sameHostValue(persisted, target)) return;
    if (expired) {
      // The readback decoded, so a mismatch is not malformed settings.
      throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern settings persistence was not confirmed');
    }
  }
}

/**
 * Changes only the current character's additional bindings and persists them
 * with one settings save. Tavern Helper's setCurrentCharLorebooks (4.9-4.11)
 * writes `world_info.charLore` in memory and always schedules SillyTavern's
 * saveSettingsDebounced together with saveCharacterDebounced. Scheduling the
 * same debounced save again through the public context resets that one timer,
 * so the change has a save whatever the setter does, without the second,
 * immediate settings POST a direct saveSettings would add. The character
 * save cannot be avoided: neither host exposes cancelDebounce,
 * saveCharacterDebounced or a settings-only charLore setter.
 */
/** The form the adapter observes: SillyTavern reads additional books as a distinct, non-empty set. */
function distinctWorldbookNames(names: unknown): unknown {
  return Array.isArray(names) ? [...new Set(names.filter((name) => name !== ''))] : names;
}

function distinctBindings(bindings: unknown): unknown {
  return isRecord(bindings)
    ? { ...bindings, additional: distinctWorldbookNames(bindings.additional) }
    : bindings;
}

async function rebindWorkshopCharacterWorldbooks(
  sourceWindow: Window,
  events: HostEventSource,
  expectedCharacterId: unknown,
  expectedBindingsInput: unknown,
  targetBindingsInput: unknown,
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
  if (!sameHostValue(distinctBindings(currentBindings), expectedBindings)) {
    throwMutationConflict('Workshop character bindings changed');
  }
  if (targetBindings.primary !== expectedBindings.primary) {
    throw new TypeError('Workshop character primary binding is immutable');
  }
  return runOwnerWrite('character binding write', async (write) => {
    const persistedBefore = await readForWrite(
      write,
      'readPersistedSettings',
      (signal) => readPersistedAdditionalBindings(sourceWindow, expectedCharacterId, signal),
    );
    if (!sameHostValue(distinctWorldbookNames(persistedBefore), expectedBindings.additional)) {
      throwMutationConflict('Workshop character bindings changed');
    }
    const confirmedCharacterId: unknown = getCurrentCharacterId.call(sourceWindow);
    const confirmedBindings: unknown = getCharWorldbookNames.call(
      sourceWindow,
      'current',
    );
    if (
      confirmedCharacterId !== expectedCharacterId
      || !sameHostValue(distinctBindings(confirmedBindings), expectedBindings)
    ) {
      throwMutationConflict('Workshop character binding target changed');
    }
    await confirmPersistedAdditionalBindings(
      write,
      events,
      sourceWindow,
      expectedCharacterId,
      targetBindings.additional,
      async () => {
        await setCurrentCharLorebooks.call(sourceWindow, {
          additional: targetBindings.additional,
        });
        const context = readSillyTavernContext(sourceWindow);
        (context.saveSettingsDebounced as () => unknown).call(context);
      },
    );
  });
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
  const eventOn = eventOnCandidate as TavernEventFunction;
  const eventRemoveListenerCandidate = source.eventRemoveListener;
  if (typeof eventRemoveListenerCandidate !== 'function') {
    throwMissingHostApi('JS-Slash-Runner', 'eventRemoveListener');
  }
  const eventRemoveListener = eventRemoveListenerCandidate as TavernEventFunction;
  const events = tavernEventSource(sourceWindow, eventOn, eventRemoveListener);
  const createOrReplaceWorldbookCandidate = source.createOrReplaceWorldbook;
  if (typeof createOrReplaceWorldbookCandidate !== 'function') {
    throwMissingHostApi('JS-Slash-Runner', 'createOrReplaceWorldbook');
  }
  const createOrReplaceWorldbook = createOrReplaceWorldbookCandidate as (
    ...args: unknown[]
  ) => unknown;
  const persistedWorldbooks = createPersistedWorldbookStore(sourceWindow);
  Object.assign(bridge, createWorkshopReadBridge(sourceWindow, persistedWorldbooks));
  // In-flight host Worldbook loads, shared because they cannot be aborted.
  const hostWorldbookLoads = new Map<string, Promise<unknown>>();
  bridge.createWorkshopReadScope = (options?: unknown) => (
    createWorkshopReadScope(sourceWindow, readScopeFreshness(options), hostWorldbookLoads)
  );
  bridge.createOrReplaceWorldbook = durableWorldbookWriter(
    sourceWindow,
    events,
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
    runOwnerWrite('character regex write', (write) => (
      mutateWorkshopCharacterRegexes(write, sourceWindow, input, getOneCharacter)
    ))
  );
  const scriptApi = readTavernHelperScriptCollectionApi(sourceWindow);
  if (scriptApi !== null) {
    bridge.captureWorkshopScriptExecution = () => (
      captureWorkshopScriptExecution(sourceWindow)
    );
    bridge.mutateWorkshopCharacterScripts = (input: unknown) => (
      runOwnerWrite('character scripts write', (write) => (
        mutateWorkshopCharacterScripts(write, sourceWindow, input, getOneCharacter, scriptApi)
      ))
    );
  }
  bridge.setWorkshopWorldbookEntriesEnabled = (
    name: unknown,
    changes: unknown,
  ) => setWorkshopWorldbookEntriesEnabled(
    sourceWindow,
    events,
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
    events,
    expectedCharacterId,
    expectedBindings,
    targetBindings,
  );
  bridge.onChatChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop chat listener must be a function');
    }
    return subscribeTavernEvent(
      events,
      'chat_id_changed',
      listener as (...args: unknown[]) => void,
    );
  };
  bridge.onWorldbookChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop Worldbook listener must be a function');
    }
    return subscribeTavernEvent(
      events,
      'worldinfo_updated',
      listener as (...args: unknown[]) => void,
    );
  };
  bridge.onGenerationStart = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop generation listener must be a function');
    }
    const prepare = listener as (
      type: string,
      dryRun: boolean,
      generating: boolean,
    ) => unknown;
    // The host awaits each listener's promise before it scans World Info.
    return subscribeTavernEvent(
      events,
      'GENERATION_AFTER_COMMANDS',
      (type, _options, dryRun) => prepare(
        typeof type === 'string' ? type : 'normal',
        dryRun === true,
        isHostGenerating(sourceWindow),
      ),
    );
  };
  bridge.onGenerationEnd = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop generation listener must be a function');
    }
    const clear = listener as () => void;
    const subscriptions = ['generation_ended', 'generation_stopped'].map(
      (event) => subscribeTavernEvent(
        events,
        event,
        () => clear(),
      ),
    );
    return Object.freeze({
      stop: () => subscriptions.forEach((subscription) => subscription.stop()),
    });
  };
  bridge.readCharacterPoolGeneration = () => (
    readCharacterPoolGeneration(sourceWindow)
  );
  bridge.setCharacterPoolScanInput = (text: unknown) => (
    setCharacterPoolScanInput(sourceWindow, text)
  );
  return Object.freeze(bridge);
}
