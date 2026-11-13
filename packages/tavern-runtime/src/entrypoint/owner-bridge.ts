import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import { collectTavernHelperScriptIdsV1, inspectTavernHelperScriptTreesV1 } from '@daoyuan/domain/tavern/helper-script';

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
import { createHostOperationScope, type HostOperationScope } from '../host-operations/scope';
import {
  connectTavernFrame,
  type TavernFrame,
  type TavernFrameCapability,
  type TavernSubmitOptions,
} from '../host-operations/tavern-frame';
import { WORKSHOP_TAVERN_WORLD_BOOK_PREFIX, withoutBindingEntries } from '../domain';
import { WorkshopBootstrapError } from './bootstrap-error';
import type { WorkshopTavernCharacterRefresh } from './character-refresh';
import {
  readScopeFreshness,
  hasTavernHelperScriptCollection,
  createWorkshopReadBridge,
  createWorkshopReadScope,
} from './capture-read-scope';
import { describeWorkshopCharacterLinks } from './character-links';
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
  projectWorldbookTargetEntries,
  readCharacterRegexesFromPayload,
  withoutHostAssignedRegexIds,
  readPersistedCharacter,
  readPersistedTavernSettings,
  projectPersistedAdditionalBindings,
  assertCharacterScriptTreesWritable,
  readCharacterScriptTrees,
  sameCharacterScriptsIgnoringRuntimeState,
} from './owner-host';

const MUTATION_CONFLICT_CODE = 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT';
const MUTATION_CONFLICT_OWNER = 'daoyuan-workshop-tavern-owner';

const CHARACTER_EDITOR_JSON_SELECTOR = '#character_json_data';
const CHARACTER_EDITOR_SYNC_BUDGET_MS = 30_000;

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
 * validates mutation inputs at the owner boundary. Apply may reuse its durable
 * preflight; historical writers independently check persistence before writing.
 */

/** Tavern Helper frame functions the owner requires, in the order they are probed. */
const requiredOwnerFunctions: readonly TavernFrameCapability[] = [
  'getCurrentCharacterId',
  'getCurrentCharacterName',
  'getCharWorldbookNames',
  'setCurrentCharLorebooks',
  'eventOn',
  'eventRemoveListener',
  'createOrReplaceWorldbook',
];

const requiredOwnerContextFunctions: readonly TavernFrameCapability[] = [
  'getRequestHeaders',
  'selectCharacterById',
  'reloadCurrentChat',
  'saveSettingsDebounced',
];

type TavernEventSubscription = Readonly<{
  stop(): void;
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

function isMutationConflict(error: unknown): boolean {
  return isRecord(error) && error.code === MUTATION_CONFLICT_CODE && error.owner === MUTATION_CONFLICT_OWNER;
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
  frame: TavernFrame,
  characterRefresh?: WorkshopTavernCharacterRefresh,
): WorkshopTavernCharacterRefresh {
  if (!frame.has('fetch')) {
    throwMissingHostApi('SillyTavern', 'fetch');
  }
  const document = (frame.window as Window & Record<string, unknown>).document;
  if (!isRecord(document) || typeof document.querySelector !== 'function') {
    throwMissingHostApi('SillyTavern', 'document.querySelector');
  }
  // A context member probe throws when SillyTavern yields no context.
  for (const name of requiredOwnerContextFunctions) {
    if (!frame.has(name)) {
      throwMissingHostApi('SillyTavern', name);
    }
  }
  // An injected refresh comes from the host realm's own module or context.
  if (characterRefresh !== undefined) return characterRefresh;
  const nativeRefresh = frame.readCharacterRefresh();
  if (nativeRefresh.status !== 'present') {
    throwMissingHostApi('SillyTavern', 'getOneCharacter');
  }
  return nativeRefresh.refresh;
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
  for (const id of collectTavernHelperScriptIdsV1(trees)) counts.set(id, (counts.get(id) ?? 0) + 1);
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
  frame: TavernFrame,
  input: unknown,
  getOneCharacter: WorkshopTavernCharacterRefresh,
): Promise<void> {
  let submitted = false;
  try {
    const mutation = parseCharacterScriptMutation(input);
    const initialState = getCurrentCharacterRegexState(frame);
    if (
      !Object.is(initialState.characterId, mutation.target.sessionIndex)
      || initialState.avatar !== mutation.target.avatar
    ) {
      throwMutationConflict('Workshop character script mutation is incompatible');
    }
    // Helper would save the collection into whichever namesake its store holds.
    if (readHelperCharacterKey(frame, initialState) === null) {
      throw new WorkshopTavernHostError(
        'character-scripts-unsynchronized',
        'Tavern Helper cannot tell this character from another with the same name',
      );
    }
    const persistedBefore = await readForWrite(
      write,
      'readPersistedCharacter',
      (signal) => readPersistedCharacter(frame, mutation.target.avatar, signal),
    );
    assertCharacterScriptTreesWritable(persistedBefore);
    const stored = readCharacterScriptTrees(persistedBefore);
    // Running scripts may have saved their own data, buttons or info since the
    // capture; any other change means the reviewed collection is stale.
    if (!sameCharacterScriptsIgnoringRuntimeState(stored, mutation.expectedRawTrees)) {
      throwMutationConflict('Workshop character script target changed');
    }
    const writeState = getCurrentCharacterRegexState(frame);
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
    const rawTarget = applyCharacterScriptMutation(stored, mutation);
    const target = toPersistedJsonValue(
      rawTarget,
      'Tavern Helper character scripts are incompatible',
    );
    if (!Array.isArray(target) || !sameHostValue(rawTarget, target)) {
      throw new WorkshopTavernHostError('schema-invalid', 'Tavern Helper character scripts are incompatible');
    }
    const targetReport = inspectTavernHelperScriptTreesV1(target)!;
    // Helper's setter parses every supplied item before replacing its store.
    // Only activation is refused when it cannot preserve a stored item; read
    // observations and operations on other Tavern collections stay available.
    if (!targetReport.activationSafe) {
      throw new WorkshopTavernHostError('target-scripts-not-writable',
        'Tavern Helper cannot activate the target without rejecting a stored script item');
    }
    assertCharacterEditorRefreshAvailable(frame);
    await frame.mergeCharacterAttributes(
      mutation.target.avatar,
      { extensions: { tavern_helper: { scripts: target } } },
      { onSubmissionStarted: () => { submitted = true; } },
    );
    const persisted = readCharacterScriptTrees(await readForWrite(
      write,
      'readPersistedCharacter',
      (signal) => readPersistedCharacter(frame, mutation.target.avatar, signal),
    ));
    if (!sameHostValue(persisted, target)) {
      throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern character persistence was not confirmed');
    }
    // Helper's next save writes SillyTavern's loaded card, so it must hold the
    // confirmed collection before Helper's store does.
    await getOneCharacter(mutation.target.avatar);
    const loaded = getCurrentCharacterRegexState(frame);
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
    frame.replaceCharacterScriptTrees(cloneHostValue(frame.window, target));
    const active: unknown = frame.readScriptTrees('character');
    if (
      !Array.isArray(active)
      || !sameHostValue(inspectTavernHelperScriptTreesV1(active)!.trees, targetReport.trees)
    ) {
      throw new WorkshopTavernHostError(
        'character-scripts-unsynchronized',
        'Tavern Helper did not load the confirmed character scripts',
      );
    }
    await synchronizeCharacterScriptEditor(frame, mutation.target, target);
  } catch (error) {
    if (submitted || isMutationConflict(error)) throw error;
    throwMutationNotSubmitted(error);
  }
}

function characterEditorSynchronizationError(hostPhase: string): WorkshopTavernHostError {
  return Object.assign(new WorkshopTavernHostError(
    'character-response-invalid',
    'SillyTavern character editor state was not synchronized',
  ), { hostOperation: 'refreshCharacterEditor', hostPhase });
}

/**
 * Binding a Worldbook saves this form, so it must not retain the old scripts.
 * The local budget admits refresh attempts and their results; it does not
 * interrupt a native call. Await that call even after the budget expires.
 * The apply writer owns the separate whole-write deadline and keeps its
 * mutation latch until this owner promise settles.
 */
async function synchronizeCharacterScriptEditor(
  frame: TavernFrame,
  target: CharacterRegexTarget,
  expected: readonly unknown[],
): Promise<void> {
  const currentCharacter = () => {
    const current = getCurrentCharacterRegexState(frame);
    if (!Object.is(current.characterId, target.sessionIndex) || current.avatar !== target.avatar) {
      throw characterEditorSynchronizationError('character-identity');
    }
    return current.character;
  };
  const syncStartedAt = performance.now();
  const syncBudgetEndsAt = syncStartedAt + CHARACTER_EDITOR_SYNC_BUDGET_MS;
  let hostPhase = 'editor-json';
  while (performance.now() < syncBudgetEndsAt) {
    // Do not reselect a character the user has left while waiting.
    currentCharacter();
    // Native selection can return without refreshing while a chat save is busy.
    await frame.selectCharacter(target.sessionIndex);
    if (performance.now() >= syncBudgetEndsAt) {
      hostPhase = 'editor-refresh';
      break;
    }
    const character = currentCharacter();
    // Helper may save its parsed copy and script startup state during refresh.
    if (!sameCharacterScriptsIgnoringRuntimeState(readCharacterScriptTrees(character), expected)) {
      throw characterEditorSynchronizationError('character-scripts');
    }
    const active: unknown = frame.readScriptTrees('character');
    if (!Array.isArray(active) || !sameCharacterScriptsIgnoringRuntimeState(active, expected)) {
      throw characterEditorSynchronizationError('helper-scripts');
    }
    if (typeof character.json_data !== 'string'
      || readCurrentCharacterEditorJsonData(frame.window) === character.json_data) return;
    // Only a stale form is retryable; persistence and Helper activation stay outside this loop.
    await new Promise<void>(resolve => { setTimeout(resolve, 100); });
  }
  // This elapsed-time check has no timeout timer whose lateness we could report.
  throw Object.assign(new WorkshopTavernHostError(
    'host-operation-timeout',
    'SillyTavern character editor synchronization budget exhausted',
  ), {
    hostOperation: 'refreshCharacterEditor',
    hostPhase,
    deadlineMs: CHARACTER_EDITOR_SYNC_BUDGET_MS,
    elapsedMs: Math.round(performance.now() - syncStartedAt),
  });
}

/**
 * How the running Tavern Helper release identifies the current character: by
 * display name before 4.11.0, by avatar since (`src/store/scripts.ts`,
 * `src/store/settings/character.ts`, JS-Slash-Runner bf19f07d). A name-keyed
 * release keeps the previous card's store when the user switches between
 * cards sharing a display name, so such a card has no identity: null.
 */
function readHelperCharacterKey(
  frame: TavernFrame,
  { characters, character, avatar }: ReturnType<typeof getCurrentCharacterRegexState>,
): Readonly<{ byAvatar: boolean; key: string }> | null {
  const version: unknown = frame.has('getTavernHelperVersion')
    ? frame.readTavernHelperVersion()
    : undefined;
  const release = typeof version === 'string' ? /^(\d+)\.(\d+)\.\d+/u.exec(version) : null;
  if (release === null) throw new TypeError('Tavern Helper version is unavailable');
  const major = Number(release[1]);
  if (major > 4 || (major === 4 && Number(release[2]) >= 11)) {
    return Object.freeze({ byAvatar: true, key: avatar });
  }
  const { name } = character;
  if (typeof name !== 'string') return null;
  const namesakes = Object.values(characters as object).filter((card: unknown) => (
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
function captureWorkshopScriptExecution(frame: TavernFrame): Readonly<{
  characterEnabled: boolean;
}> {
  const state = getCurrentCharacterRegexState(frame);
  const helperSettings = getExtensionSettings(frame).tavern_helper;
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
  const identity = readHelperCharacterKey(frame, state);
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
 * data and, for historical callers, confirms it against persistence. Apply
 * leaves verification to its final durable capture. The subscription starts before
 * the write so the event cannot be missed. `operation` passes `submit` to its
 * one frame write; any failure before that write starts, except a conflict,
 * is reported as not submitted. A save that is never confirmed fails after
 * the write deadline, so the subscription and its fence never outlive the
 * write.
 */
async function withWorldbookSaveConfirmation<T>(
  write: HostOperationScope,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  worldbookName: string,
  matchesTarget: (data: unknown) => boolean,
  operation: (submit: TavernSubmitOptions) => Promise<T>,
  verifyPersistence = true,
): Promise<T> {
  let commitStarted = false;
  const confirmation = watchHostEvent(
    write,
    frame.firstEvents,
    'worldinfo_updated',
    (updatedName, data) => commitStarted && updatedName === worldbookName && matchesTarget(data),
  );
  let result: T;
  try {
    result = await operation({
      onSubmissionStarted: () => {
        commitStarted = true;
      },
    });
  } catch (error) {
    // A writer that disappeared after its probe was never called.
    if (commitStarted || isMutationConflict(error)) throw error;
    throwMutationNotSubmitted(error);
  }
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
  // Apply owns one final durable capture. The matching event only drains this
  // submission; callers must not describe it as verified persistence yet.
  if (!verifyPersistence) return result;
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
 * adapter. Historical callers get one fresh pre-write check; apply has already
 * admitted the target through its durable preflight.
 */
function durableWorldbookWriter(
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  applyPreflightCaptured = false,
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
    persistedWorldbookNameSchema.parse(worldbookName);
    const expectedEntries = projectWorldbookTargetEntries(frame.window, targetEntries);
    return runOwnerWrite('managed worldbook write', (scope) => withWorldbookSaveConfirmation(
      scope,
      frame,
      store,
      worldbookName,
      (data) => {
        if (!isRecord(data)) return false;
        try {
          return sameHostValue(
            projectPersistedWorldbookEntries(frame.window, data),
            expectedEntries,
          );
        } catch {
          return false;
        }
      },
      async (submit) => {
        // The last pre-write check reloads the index: a target that became
        // ambiguous after the capture must not be written.
        if (!applyPreflightCaptured) {
          const state = await readWorldbookBeforeWrite(scope, store, worldbookName);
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
        }
        return await frame.writeWorldbook(worldbookName, targetEntries, parsedOptions, submit);
      },
      !applyPreflightCaptured,
    ));
  };
}

/** A host list reload joins at most one request that began before the write it follows. */
const WORLDBOOK_LIST_RELOADS = 2;

/**
 * Brings the Worldbook list this page keeps in memory up to persistence
 * before a host function that refuses a book its list lacks: SillyTavern's
 * `deleteWorldInfo` returns false and Tavern Helper's `setCurrentCharLorebooks`
 * throws. The list changes only when SillyTavern reloads it, so it misses a
 * book another tab or device created. On TauriTavern it can also miss a book
 * this page just created: concurrent settings reads share one request, so the
 * reload after the save can receive a response that began before it. A
 * second reload cannot, because that request has settled by then. A book that
 * is still unlisted, or a host without `updateWorldInfoList`, is left to the
 * host function to refuse. Nothing has been submitted when a reload fails.
 */
async function reloadUnlistedWorldbookNames(
  write: HostOperationScope,
  frame: TavernFrame,
  worldbookNames: readonly string[],
): Promise<void> {
  if (!frame.has('getWorldbookNames')) return;
  for (let reloads = 0; reloads < WORLDBOOK_LIST_RELOADS; reloads += 1) {
    const listed: unknown = frame.readWorldbookNames();
    if (!Array.isArray(listed) || worldbookNames.every((name) => listed.includes(name))) return;
    if (!frame.has('updateWorldInfoList')) return;
    await readForWrite(write, 'updateWorldInfoList', () => frame.reloadWorldbookNames());
  }
}

/**
 * Deletes a whole Workshop book through Tavern Helper's `deleteWorldbook`.
 * The fresh index and body read before the call must still be `expectedRaw`
 * (the capture's `rawFingerprint`); any change is a conflict and nothing is
 * submitted. The deletion is confirmed when the persisted index no longer
 * lists the name. SillyTavern itself drops the name from saved card links.
 */
async function deleteWorkshopWorldbook(
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  worldbookName: unknown,
  expectedRaw: unknown,
): Promise<void> {
  if (typeof worldbookName !== 'string' || !worldbookName.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)) {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  if (typeof expectedRaw !== 'string' && !isRecord(expectedRaw)) {
    throw new TypeError('Workshop Worldbook precondition is invalid');
  }
  persistedWorldbookNameSchema.parse(worldbookName);
  return runOwnerWrite('managed worldbook deletion', async (write) => {
    let submitted = false;
    let deleted: unknown;
    try {
      const state = await readWorldbookBeforeWrite(write, store, worldbookName);
      if (state.status !== 'present' || !matchesExpectedWorldbookRaw(state.raw, expectedRaw)) {
        throwMutationConflict('Workshop Worldbook target changed');
      }
      // Persistence has the book; SillyTavern deletes only a book its own list names.
      await reloadUnlistedWorldbookNames(write, frame, [worldbookName]);
      deleted = await frame.deleteWorldbook(worldbookName, {
        onSubmissionStarted: () => {
          submitted = true;
        },
      });
    } catch (error) {
      // A deleter that disappeared after its probe was never called.
      if (submitted || isMutationConflict(error)) throw error;
      throwMutationNotSubmitted(error);
    }
    if (deleted !== true) {
      throw new WorkshopTavernHostError('host-response-invalid', 'SillyTavern Worldbook deletion was not confirmed');
    }
    const after = await readWorldbookBeforeWrite(write, store, worldbookName);
    if (after.status !== 'absent') {
      throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern Worldbook deletion was not confirmed');
    }
  });
}

/**
 * Removes only the Binding control entries from a Workshop book. The fresh
 * raw book must still be `expectedRaw` (the capture's `rawFingerprint`); the
 * save keeps every other stored entry and field exactly as read, so the
 * Ledger, user entries and unmodelled fields survive. The save event drains
 * the write; maintenance's final inspection verifies what persisted.
 */
async function detachWorkshopWorldbookBinding(
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  worldbookName: unknown,
  expectedRaw: unknown,
): Promise<void> {
  if (typeof worldbookName !== 'string' || !worldbookName.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)) {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  if (typeof expectedRaw !== 'string') {
    throw new TypeError('Workshop Worldbook precondition is invalid');
  }
  persistedWorldbookNameSchema.parse(worldbookName);
  await runOwnerWrite('managed worldbook detach', async (write) => {
    let targetData: Readonly<Record<string, unknown>>;
    try {
      const state = await readWorldbookBeforeWrite(write, store, worldbookName);
      if (
        state.status !== 'present'
        || !matchesExpectedWorldbookRaw(state.raw, expectedRaw)
        || !isRecord(state.raw)
        || !isRecord(state.raw.entries)
      ) {
        throwMutationConflict('Workshop Worldbook target changed');
      }
      targetData = withoutBindingEntries({ ...state.raw, entries: state.raw.entries });
    } catch (cause) {
      if (isMutationConflict(cause)) throw cause;
      throwMutationNotSubmitted(cause);
    }
    await withWorldbookSaveConfirmation(
      write,
      frame,
      store,
      worldbookName,
      (data) => sameHostValue(data, targetData),
      (submit) => frame.saveWorldbook(worldbookName, targetData, submit),
      // Maintenance's final durable inspection compares the whole book.
      false,
    );
  });
  // Editor refresh is best-effort UI work after the native save finishes.
  frame.requestWorldbookEditorReload(worldbookName);
}

function getExtensionSettings(
  frame: TavernFrame,
): Readonly<Record<string, unknown>> {
  const settings = frame.readExtensionSettings();
  if (!isRecord(settings)) {
    throw new TypeError('SillyTavern Regex execution state is unavailable');
  }
  return settings;
}

function getActivePresetManager(frame: TavernFrame): Readonly<{
  readExtensionField: ((path: string) => unknown) | null;
  apiId: string;
  name: string;
}> | null {
  const manager = frame.readPresetManager();
  if (manager.status === 'unavailable') {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  if (manager.status === 'none') return null;
  const { apiId, selectedName: name } = manager;
  if (typeof apiId !== 'string' || apiId.length === 0) {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  if (name === null || name === undefined || name === '') return null;
  if (typeof name !== 'string') {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  return { readExtensionField: manager.readExtensionField, apiId, name };
}

function captureWorkshopRegexExecution(
  frame: TavernFrame,
): RegexExecutionCapture {
  const { avatar } = getCurrentCharacterRegexState(frame);
  const settings = getExtensionSettings(frame);
  const disabledExtensions = z.array(z.string()).parse(settings.disabledExtensions);
  const characterAllowedRegex = z.array(z.string()).parse(settings.character_allowed_regex);
  const activePreset = getActivePresetManager(frame);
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
function readCharacterPoolGeneration(frame: TavernFrame): Readonly<{
  chatId: unknown;
  lastMessageId: number;
  regexExecutionAllowed: boolean;
  regexes: readonly unknown[];
}> | null {
  const { characterId, chat } = frame.readChat();
  if (characterId === undefined || characterId === null) {
    return null;
  }
  if (!frame.has('getCurrentChatId') || !Array.isArray(chat)) {
    throw new TypeError('SillyTavern chat state is unavailable');
  }
  const chatId: unknown = frame.readCurrentChatId();
  const { regexes } = getCurrentCharacterRegexState(frame);
  const execution = captureWorkshopRegexExecution(frame);
  return Object.freeze({
    chatId,
    lastMessageId: chat.length - 1,
    regexExecutionAllowed: execution.extensionEnabled && execution.characterAllowed,
    regexes: Object.freeze(cloneHostValue(frame.window, regexes)),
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
function setCharacterPoolScanInput(frame: TavernFrame, text: unknown): void {
  if (text === null) {
    if (!frame.has('extensionPrompts')) {
      throw new TypeError('SillyTavern extension prompts are unavailable');
    }
    frame.removeExtensionPrompt(CHARACTER_POOL_SCAN_PROMPT_KEY);
    return;
  }
  // The probe requires a context before the input is judged.
  const writable = frame.has('setExtensionPrompt');
  if (typeof text !== 'string' || text.length === 0) {
    throw new TypeError('Workshop character-pool scan input must be text');
  }
  if (!writable) {
    throw new TypeError('SillyTavern extension prompts are unavailable');
  }
  frame.writeExtensionPrompt(
    CHARACTER_POOL_SCAN_PROMPT_KEY,
    text,
    EXTENSION_PROMPT_NONE,
    0,
    true,
  );
}

function readWorkshopGlobalRegexes(frame: TavernFrame): readonly unknown[] {
  const globalRegexes = z.array(z.unknown()).parse(getExtensionSettings(frame).regex ?? []);
  return Object.freeze(cloneHostValue(
    frame.window,
    globalRegexes,
  ));
}

function readWorkshopPresetRegexes(frame: TavernFrame): readonly unknown[] {
  const activePreset = getActivePresetManager(frame);
  if (activePreset === null) return Object.freeze([]);
  if (activePreset.readExtensionField === null) {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  const raw: unknown = activePreset.readExtensionField('regex_scripts');
  if (raw === null || raw === undefined) return Object.freeze([]);
  if (!Array.isArray(raw)) {
    throw new TypeError('SillyTavern preset Regex data is incompatible');
  }
  return Object.freeze(cloneHostValue(frame.window, raw));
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
  frame: TavernFrame,
  avatar: string,
): Promise<readonly unknown[]> {
  const persisted = await readForWrite(
    write,
    'readPersistedCharacter',
    (signal) => readPersistedCharacter(frame, avatar, signal),
  );
  return readCharacterRegexesFromPayload(persisted);
}

async function confirmCharacterRegexPersistence(
  write: HostOperationScope,
  frame: TavernFrame,
  avatar: string,
  expected: readonly unknown[],
): Promise<void> {
  const regexes = await readPersistedCharacterRegexes(
    write,
    frame,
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
  throw characterEditorSynchronizationError('editor-unavailable');
}

// Owner character writes bypass the editor form, so every write re-selects the
// character before a native form save can restore the old card JSON.
function assertCharacterEditorRefreshAvailable(frame: TavernFrame): void {
  if (!frame.has('selectCharacterById')) {
    throw new WorkshopTavernHostError(
      'host-capability-unavailable',
      'SillyTavern character refresh is unavailable',
    );
  }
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
  frame: TavernFrame,
  target: CharacterRegexTarget,
  expected: readonly unknown[],
): void {
  const persistedExpected = toPersistedJsonValue(
    expected,
    'SillyTavern character Regex state was not synchronized',
  );
  const refreshed = getCurrentCharacterRegexState(frame);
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
  const editorJsonData = readCurrentCharacterEditorJsonData(frame.window);
  if (typeof refreshedCard === 'string' && editorJsonData !== refreshedCard) {
    throw new WorkshopTavernHostError(
      'character-response-invalid',
      'SillyTavern character editor state was not synchronized',
    );
  }
  const finalState = getCurrentCharacterRegexState(frame);
  const finalEditorJsonData = readCurrentCharacterEditorJsonData(frame.window);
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
  frame: TavernFrame,
  characterId: string,
  signal?: AbortSignal,
): Promise<readonly string[]> {
  const persisted = await readPersistedTavernSettings(frame, signal);
  return projectPersistedAdditionalBindings(persisted, characterId);
}

async function mutateWorkshopCharacterRegexes(
  write: HostOperationScope,
  frame: TavernFrame,
  input: unknown,
  getOneCharacter: WorkshopTavernCharacterRefresh,
): Promise<void> {
  let submitted = false;
  try {
    const mutation = parseCharacterRegexMutation(input);
    const initialState = getCurrentCharacterRegexState(frame);
    const {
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
    const currentRaw = (cloneHostValue(frame.window, regexes) as readonly unknown[]).map((raw) => {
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
      const fields = cloneHostValue(frame.window, update.fields);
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
      frame,
      mutation.target.avatar,
    );
    const expectedBefore = toPersistedJsonValue(
      mutation.expectedRawRegexes,
      'SillyTavern character persistence was not confirmed',
    );
    if (!sameHostValue(persistedBefore, expectedBefore)) {
      throwMutationConflict('Workshop character Regex target changed');
    }

    const writeState = getCurrentCharacterRegexState(frame);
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
    assertCharacterEditorRefreshAvailable(frame);
    if (!frame.has('reloadCurrentChat')) {
      throw new WorkshopTavernHostError(
        'host-capability-unavailable',
        'SillyTavern character refresh is unavailable',
      );
    }
    assertCurrentCharacterEditorCanMutate(writeState.character);
    await frame.mergeCharacterAttributes(
      mutation.target.avatar,
      { extensions: { regex_scripts: persistedOrderedRaw } },
      { onSubmissionStarted: () => { submitted = true; } },
    );
    await confirmCharacterRegexPersistence(
      write,
      frame,
      mutation.target.avatar,
      persistedOrderedRaw,
    );
    await getOneCharacter(mutation.target.avatar);
    const refreshedState = getCurrentCharacterRegexState(frame);
    if (
      !Object.is(refreshedState.characterId, mutation.target.sessionIndex)
      || refreshedState.avatar !== mutation.target.avatar
      || !sameHostValue(withoutHostAssignedRegexIds(refreshedState.regexes, persistedOrderedRaw), persistedOrderedRaw)
    ) {
      throw new WorkshopTavernHostError(
        'character-response-invalid',
        'SillyTavern character Regex state was not synchronized',
      );
    }
    await frame.selectCharacter(mutation.target.sessionIndex);
    await frame.reloadChat();
    confirmCurrentCharacterRegexState(
      frame,
      mutation.target,
      persistedOrderedRaw,
    );
  } catch (error) {
    if (submitted || isMutationConflict(error)) throw error;
    // Only this owner knows that the persistence POST has not been invoked.
    throwMutationNotSubmitted(error);
  }
}

/** The current book with each change applied, or a conflict when it no longer matches the capture. */
function worldbookWithEntriesEnabled(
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

  const byUid = new Map<number, readonly [string, Readonly<Record<string, unknown>>] | null>();
  for (const [key, entry] of Object.entries(currentData.entries)) {
    if (isRecord(entry) && typeof entry.uid === 'number') {
      byUid.set(entry.uid, byUid.has(entry.uid) ? null : [key, entry]);
    }
  }
  // Copy only the envelope and changed entries, not every large entry body.
  const targetEntries = { ...currentData.entries };
  for (const change of changes) {
    const match = byUid.get(change.uid);
    if (match == null) throwMutationConflict('SillyTavern Worldbook target changed');
    const [key, entry] = match;
    const currentEnabled = !entry.disable;
    if (currentEnabled !== change.expectedEnabled) {
      throwMutationConflict('SillyTavern Worldbook state changed');
    }
    targetEntries[key] = { ...entry, disable: !change.enabled };
  }
  return { ...currentData, entries: targetEntries };
}

async function setWorkshopWorldbookEntriesEnabled(
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  name: unknown,
  input: unknown,
  captured?: Readonly<{ rawFingerprint: unknown }>,
): Promise<void> {
  if (typeof name !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  const changes = parseWorldbookEnabledChanges(input);
  persistedWorldbookNameSchema.parse(name);
  if (!frame.has('saveWorldInfo') || !frame.has('reloadWorldInfoEditor')) {
    throw new TypeError('SillyTavern Worldbook writer is unavailable');
  }
  await runOwnerWrite('worldbook entries write', async (write) => {
    let currentState: WorkshopWorldbookState;
    try {
      if (captured === undefined) {
        currentState = await readWorldbookBeforeWrite(write, store, name);
      } else {
        if (typeof captured.rawFingerprint !== 'string') {
          throw new TypeError('Workshop Worldbook preflight raw is invalid');
        }
        const raw: unknown = JSON.parse(captured.rawFingerprint);
        currentState = { status: 'present', raw };
      }
    } catch (cause) {
      throwMutationNotSubmitted(cause);
    }
    const targetData = worldbookWithEntriesEnabled(currentState, changes);
    await withWorldbookSaveConfirmation(
      write,
      frame,
      store,
      name,
      (data) => sameHostValue(data, targetData),
      (submit) => frame.saveWorldbook(name, targetData, submit),
      captured === undefined,
    );
  });
  // Editor refresh is best-effort UI work after the native save finishes.
  frame.requestWorldbookEditorReload(name);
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
  frame: TavernFrame,
  characterId: string,
  target: readonly string[],
  operation: () => Promise<void>,
): Promise<void> {
  const saves = watchHostEvent(write, frame.firstEvents, 'settings_updated');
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
      (signal) => readPersistedAdditionalBindings(frame, characterId, signal),
    );
    // Both sides in the form SillyTavern reads: a distinct, non-empty set.
    if (sameHostValue(distinctWorldbookNames(persisted), distinctWorldbookNames(target))) return;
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
  frame: TavernFrame,
  expectedCharacterId: unknown,
  expectedBindingsInput: unknown,
  targetBindingsInput: unknown,
  applyPreflightCaptured = false,
): Promise<void> {
  if (typeof expectedCharacterId !== 'string') {
    throw new TypeError('Workshop character binding target is invalid');
  }
  const expectedBindings = parseCharacterWorldbookBindings(
    expectedBindingsInput,
  );
  const targetBindings = parseCharacterWorldbookBindings(targetBindingsInput);
  if (
    !frame.has('getCurrentCharacterId')
    || !frame.has('getCharWorldbookNames')
    || !frame.has('setCurrentCharLorebooks')
    || frame.readCurrentCharacterId() !== expectedCharacterId
  ) {
    throwMutationConflict('Workshop character binding target changed');
  }
  const currentBindings: unknown = frame.readCharacterWorldbooks();
  if (!sameHostValue(distinctBindings(currentBindings), expectedBindings)) {
    throwMutationConflict('Workshop character bindings changed');
  }
  if (targetBindings.primary !== expectedBindings.primary) {
    throw new TypeError('Workshop character primary binding is immutable');
  }
  return runOwnerWrite('character binding write', async (write) => {
    if (!applyPreflightCaptured) {
      const persistedBefore = await readForWrite(
        write,
        'readPersistedSettings',
        (signal) => readPersistedAdditionalBindings(frame, expectedCharacterId, signal),
      );
      if (!sameHostValue(distinctWorldbookNames(persistedBefore), expectedBindings.additional)) {
        throwMutationConflict('Workshop character bindings changed');
      }
      const confirmedCharacterId: unknown = frame.readCurrentCharacterId();
      const confirmedBindings: unknown = frame.readCharacterWorldbooks();
      if (
        confirmedCharacterId !== expectedCharacterId
        || !sameHostValue(distinctBindings(confirmedBindings), expectedBindings)
      ) {
        throwMutationConflict('Workshop character binding target changed');
      }
    }
    try {
      // Tavern Helper binds only books SillyTavern's own list names.
      await reloadUnlistedWorldbookNames(write, frame, targetBindings.additional);
    } catch (error) {
      throwMutationNotSubmitted(error);
    }
    await confirmPersistedAdditionalBindings(
      write,
      frame,
      expectedCharacterId,
      targetBindings.additional,
      async () => {
        await frame.setCharacterAdditionalWorldbooks(targetBindings.additional);
        frame.scheduleSettingsSave();
      },
    );
  });
}

export function createWorkshopTavernOwnerBridge(
  sourceWindow: Window,
  characterRefresh?: WorkshopTavernCharacterRefresh,
): Readonly<Record<string, unknown>> {
  const frame = connectTavernFrame(sourceWindow);
  const getOneCharacter = requireOwnerRuntimeCapabilities(frame, characterRefresh);
  for (const name of requiredOwnerFunctions) {
    if (!frame.has(name)) {
      throwMissingHostApi('JS-Slash-Runner', name);
    }
  }
  // Each call looks its Helper function up again; getCharWorldbookNames is
  // replaced by the read bridge below.
  const bridge: Record<string, unknown> = {
    getCurrentCharacterId: () => frame.readCurrentCharacterId(),
    getCurrentCharacterName: () => frame.readCurrentCharacterName(),
  };
  const persistedWorldbooks = createPersistedWorldbookStore(frame);
  Object.assign(bridge, createWorkshopReadBridge(frame, persistedWorldbooks));
  // In-flight host Worldbook loads, shared because they cannot be aborted.
  const hostWorldbookLoads = new Map<string, Promise<unknown>>();
  bridge.createWorkshopReadScope = (options?: unknown) => (
    createWorkshopReadScope(frame, readScopeFreshness(options), hostWorldbookLoads)
  );
  bridge.createOrReplaceWorldbook = durableWorldbookWriter(frame, persistedWorldbooks);
  bridge.captureWorkshopRegexExecution = () => (
    captureWorkshopRegexExecution(frame)
  );
  bridge.getWorkshopGlobalRegexes = () => (
    readWorkshopGlobalRegexes(frame)
  );
  bridge.getWorkshopPresetRegexes = () => (
    readWorkshopPresetRegexes(frame)
  );
  bridge.mutateWorkshopCharacterRegexes = (input: unknown) => (
    runOwnerWrite('character regex write', (write) => (
      mutateWorkshopCharacterRegexes(write, frame, input, getOneCharacter)
    ))
  );
  if (hasTavernHelperScriptCollection(frame)) {
    bridge.captureWorkshopScriptExecution = () => (
      captureWorkshopScriptExecution(frame)
    );
    bridge.mutateWorkshopCharacterScripts = (input: unknown) => (
      runOwnerWrite('character scripts write', (write) => (
        mutateWorkshopCharacterScripts(write, frame, input, getOneCharacter)
      ))
    );
  }
  bridge.setWorkshopWorldbookEntriesEnabled = (
    name: unknown,
    changes: unknown,
  ) => setWorkshopWorldbookEntriesEnabled(
    frame,
    persistedWorldbooks,
    name,
    changes,
  );
  bridge.rebindWorkshopCharacterWorldbooks = (
    expectedCharacterId: unknown,
    expectedBindings: unknown,
    targetBindings: unknown,
  ) => rebindWorkshopCharacterWorldbooks(
    frame,
    expectedCharacterId,
    expectedBindings,
    targetBindings,
  );
  // Additive live ABI for installation maintenance; older adapters ignore it.
  bridge.describeWorkshopCharacterLinks = (input: unknown) => describeWorkshopCharacterLinks(
    frame,
    input,
    (signal) => readPersistedTavernSettings(frame, signal),
  );
  if (frame.has('saveWorldInfo') && frame.has('reloadWorldInfoEditor')) {
    bridge.detachWorkshopWorldbookBinding = (name: unknown, expectedRaw: unknown) => (
      detachWorkshopWorldbookBinding(frame, persistedWorldbooks, name, expectedRaw)
    );
  }
  if (frame.has('deleteWorldbook')) {
    bridge.deleteWorldbook = (name: unknown, expectedRaw: unknown) => (
      deleteWorkshopWorldbook(frame, persistedWorldbooks, name, expectedRaw)
    );
  }
  // Additive live ABI: historical adapters keep the durable-confirmed writers
  // above. Apply Worldbook writes acknowledge submission; final capture verifies
  // them. Binding deliberately retains its durable settings confirmation.
  bridge.applyWorldbookWrites = Object.freeze({
    createOrReplaceWorldbook: durableWorldbookWriter(frame, persistedWorldbooks, true),
    setWorkshopWorldbookEntriesEnabled: (name: unknown, changes: unknown, rawFingerprint: unknown) => (
      setWorkshopWorldbookEntriesEnabled(frame, persistedWorldbooks, name, changes, { rawFingerprint })
    ),
    rebindWorkshopCharacterWorldbooks: (
      expectedCharacterId: unknown,
      expectedBindings: unknown,
      targetBindings: unknown,
    ) => rebindWorkshopCharacterWorldbooks(
      frame, expectedCharacterId, expectedBindings, targetBindings, true,
    ),
  });
  bridge.onChatChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop chat listener must be a function');
    }
    return subscribeTavernEvent(
      frame.events,
      'chat_id_changed',
      listener as (...args: unknown[]) => void,
    );
  };
  bridge.onWorldbookChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop Worldbook listener must be a function');
    }
    return subscribeTavernEvent(
      frame.events,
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
      frame.events,
      'GENERATION_AFTER_COMMANDS',
      (type, _options, dryRun) => prepare(
        typeof type === 'string' ? type : 'normal',
        dryRun === true,
        isHostGenerating(frame.window),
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
        frame.events,
        event,
        () => clear(),
      ),
    );
    return Object.freeze({
      stop: () => subscriptions.forEach((subscription) => subscription.stop()),
    });
  };
  // Additive live ABI: native World Info acceptance, after its activation gates.
  bridge.onWorldInfoActivated = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop World Info listener must be a function');
    }
    return subscribeTavernEvent(
      frame.events,
      'world_info_activated',
      listener as (...args: unknown[]) => void,
    );
  };
  bridge.readCharacterPoolGeneration = () => (
    readCharacterPoolGeneration(frame)
  );
  bridge.setCharacterPoolScanInput = (text: unknown) => (
    setCharacterPoolScanInput(frame, text)
  );
  return Object.freeze(bridge);
}
