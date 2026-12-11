import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import type { WorkshopTavernRecordedCacheConflictEvidenceV1 } from '@daoyuan/domain/tavern';
import { collectTavernHelperScriptIdsV1, inspectTavernHelperScriptTreesV1 } from '@daoyuan/domain/tavern/helper-script';

import { runScopedHostRead, withHostReadDeadline } from '../host-operations/deadline';
import {
  HOST_READ_TIMEOUT_MS,
  isMutationConflict,
  throwMutationConflict,
  throwMutationNotSubmitted,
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
} from '../host-operations/tavern-frame';
import {
  WORKSHOP_TAVERN_WORLD_BOOK_PREFIX,
  withoutBindingEntries,
  workshopTavernCharacterLinkKey,
  workshopTavernWorldbookNameSchema,
} from '../domain';
import { WorkshopBootstrapError } from './bootstrap-error';
import type { WorkshopTavernCharacterRefresh } from './character-refresh';
import {
  readOptionalSignal,
  readScopeFreshness,
  hasTavernHelperScriptCollection,
  createWorkshopReadBridge,
  createWorkshopReadScope,
} from './capture-read-scope';
import { prepareBindingWrite } from './binding-write-slot';
import { describeWorkshopCharacterLinks } from './character-links';
import {
  captureWorkshopRegexExecution,
  getExtensionSettings,
  isHostGenerating,
  readCharacterPoolGeneration,
  readWorkshopGlobalRegexes,
  readWorkshopPresetRegexes,
  setCharacterPoolScanInput,
} from './owner-host-state';
import {
  type PersistedWorldbookStore,
  type CharacterRegexTarget,
  type WorkshopWorldbookState,
  isRecord,
  cloneHostValue,
  getCurrentCharacterRegexState,
  sameHostValue,
  samePersistedHostValue,
  compareWorldbookWorkingCopy,
  parseCharacterWorldbookBindings,
  createPersistedWorldbookStore,
  readWorkshopWorldbookState,
  materializeManagedWorldbookRaw,
  readCharacterRegexesFromPayload,
  withoutHostAssignedRegexIds,
  readPersistedCharacter,
  readPersistedTavernSettings,
  decodePersistedCharLore,
  additionalBindingsFromRows,
  assertCharacterScriptTreesWritable,
  readCharacterScriptTrees,
  readHelperCharacterKey,
  helperSavesCurrentCard,
  loadedHelperSettingsMatch,
  sameCharacterScriptsIgnoringRuntimeState,
} from './owner-host';

const CHARACTER_EDITOR_JSON_SELECTOR = '#character_json_data';
const CHARACTER_EDITOR_SYNC_BUDGET_MS = 30_000;
const CHARACTER_EDITOR_SYNC_INTERVAL_MS = 100;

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
        throwMutationConflict('Workshop character script target changed', 'target-exists');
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
  assertCanSubmit?: () => void,
): Promise<void> {
  return withMutationSubmission(assertCanSubmit, async (onSubmissionStarted) => {
    const mutation = parseCharacterScriptMutation(input);
    const initialState = getCurrentCharacterRegexState(frame);
    if (
      !Object.is(initialState.characterId, mutation.target.sessionIndex)
      || initialState.avatar !== mutation.target.avatar
    ) {
      throwMutationConflict('Workshop character script mutation is incompatible');
    }
    // Helper would save the collection into whichever namesake its store holds.
    // The capture reports this case so a current controller refuses it while
    // preparing; this backstop keeps the reason older controllers know.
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
    if (!samePersistedHostValue(readCharacterScriptTrees(writeState.character), stored)) {
      throwMutationConflict('Tavern Helper character scripts have unsaved changes', 'cache-diverged');
    }
    const assertNoHelperSaveSince = admitCharacterWriteAgainstHelperSaves(frame, writeState, persistedBefore);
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
      { onSubmissionStarted },
    );
    const persistedAfter = await readPersistedCharacterForWrite(write, frame, mutation.target.avatar);
    const persisted = readCharacterScriptTrees(persistedAfter);
    if (!sameHostValue(persisted, target)) {
      throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern character persistence was not confirmed');
    }
    // Helper's next save writes SillyTavern's loaded card, so it must hold the
    // confirmed collection before Helper's store does.
    await getOneCharacter(mutation.target.avatar);
    // Before Helper's store receives the collection: a save from the
    // admitted card would replace the confirmed one with Helper's own.
    assertNoHelperSaveSince(persistedAfter);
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
    assertCanSubmit?.();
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
    await synchronizeCharacterScriptEditor(write, frame, mutation.target, target);
  });
}

function characterEditorSynchronizationError(hostPhase: string): WorkshopTavernHostError {
  return Object.assign(new WorkshopTavernHostError(
    'character-response-invalid',
    'SillyTavern character editor state was not synchronized',
  ), { hostOperation: 'refreshCharacterEditor', hostPhase });
}

/** Waits on the write's clock; the wait and its timer end when the write does. */
function pauseWrite(write: HostOperationScope, delayMs: number): Promise<void> {
  return runScopedHostRead(write, { hostOperation: 'refreshCharacterEditor' }, (pause) => new Promise<void>((resolve) => {
    const timer = write.timers.setTimeout(resolve, delayMs);
    pause.defer(() => { write.timers.clearTimeout(timer); });
  }));
}

/**
 * Binding a Worldbook saves this form, so it must not retain the old scripts.
 * The local budget admits refresh attempts and their results; it does not
 * interrupt a native call. Await that call even after the budget expires.
 * The apply writer owns the separate whole-write deadline and keeps its
 * mutation latch until this owner promise settles. The attempts belong to
 * `write`: once it ends, no further attempt or wait starts, and a pending
 * wait rejects with its ending.
 */
async function synchronizeCharacterScriptEditor(
  write: HostOperationScope,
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
  const { timers } = write;
  const syncStartedAt = timers.now();
  const syncBudgetEndsAt = syncStartedAt + CHARACTER_EDITOR_SYNC_BUDGET_MS;
  let hostPhase = 'editor-json';
  while (timers.now() < syncBudgetEndsAt) {
    write.throwIfEnded();
    // Do not reselect a character the user has left while waiting.
    currentCharacter();
    // Native selection can return without refreshing while a chat save is busy.
    await frame.selectCharacter(target.sessionIndex);
    write.throwIfEnded();
    if (timers.now() >= syncBudgetEndsAt) {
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
    await pauseWrite(write, CHARACTER_EDITOR_SYNC_INTERVAL_MS);
  }
  // This elapsed-time check has no timeout timer whose lateness we could report.
  throw Object.assign(new WorkshopTavernHostError(
    'host-operation-timeout',
    'SillyTavern character editor synchronization budget exhausted',
  ), {
    hostOperation: 'refreshCharacterEditor',
    hostPhase,
    deadlineMs: CHARACTER_EDITOR_SYNC_BUDGET_MS,
    elapsedMs: Math.round(timers.now() - syncStartedAt),
  });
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

/** Tavern Helper names each generate/generateRaw request with a nonempty string. */
function isHelperGenerationId(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** A subscription its consumer owns through the bridge's shipped `{ stop }` shape. */
function subscribeTavernEvent(
  timers: TimerPort,
  events: HostEventSource,
  event: string,
  listener: HostEventListener,
): TavernEventSubscription {
  const subscription = createHostOperationScope({ operation: `${event} subscription`, timers });
  subscribeHostEvent(subscription, events, event, listener);
  return Object.freeze({ stop: () => subscription.end() });
}

export type WorkshopTavernOwnerBridgeOptions = Readonly<{
  /** The clock of every owner deadline, wait and read timing; tests pass virtual timers. Defaults to the system's. */
  timers?: TimerPort;
  /** The bridge's lifetime: when it aborts, every owner write still running ends with its reason. */
  signal?: AbortSignal;
}>;

/** Runs one owner write in its own operation scope. */
type OwnerWriteRunner = <T>(operation: string, write: (scope: HostOperationScope) => Promise<T>) => Promise<T>;

/**
 * Runs a write as one owner operation. Its reads, confirmation subscription
 * and timers end with it, however it ends; the write call itself never
 * receives a signal. Failures reach the caller, which owns reporting.
 */
function ownerWriteRunner(timers: TimerPort, signal: AbortSignal | undefined): OwnerWriteRunner {
  return async (operation, write) => {
    const scope = createHostOperationScope({ operation, timers, ...(signal === undefined ? {} : { signal }) });
    try {
      return await write(scope);
    } finally {
      scope.end();
    }
  };
}

/** Record submission at the host call, after checking that the action is still current. */
async function withMutationSubmission<T>(
  assertCanSubmit: (() => void) | undefined,
  operation: (onSubmissionStarted: () => void) => Promise<T>,
): Promise<T> {
  let submitted = false;
  try {
    return await operation(() => {
      assertCanSubmit?.();
      submitted = true;
    });
  } catch (cause) {
    if (submitted || isMutationConflict(cause)) throw cause;
    throwMutationNotSubmitted(cause);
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
 * The last acknowledged Workshop write of each Worldbook on a Tavern page, as
 * canonical JSON: the revision it replaced and the revision it wrote. Bridges
 * this module creates for the page share it.
 */
type WorldbookRevisionSnapshot = Readonly<{
  /** Detached JSON string (canonical when RFC 8785 accepts it, raw JSON otherwise). */
  json: string;
  /** RFC 8785 canonical JSON, or null when the document contains values like unpaired surrogates. */
  canonical: string | null;
}>;
type AcknowledgedWorldbookWrite = Readonly<{
  replaced: WorldbookRevisionSnapshot;
  written: WorldbookRevisionSnapshot;
}>;
const acknowledgedWorldbookWrites = new WeakMap<Window, Map<string, AcknowledgedWorldbookWrite>>();

function canonicalJsonFingerprint(value: unknown): string | undefined {
  try {
    if (typeof value === 'string') return requireCanonicalJson(JSON.parse(value));
    try {
      return requireCanonicalJson(value);
    } catch {
      // Native objects can contain undefined and NaN until Tavern persists them.
      return requireCanonicalJson(JSON.parse(JSON.stringify(value)));
    }
  } catch {
    return undefined;
  }
}

function worldbookCacheBaseline(raw: unknown): unknown {
  return typeof raw === 'string' ? JSON.parse(raw) : raw ?? { entries: {} };
}

function snapshotWorldbookRevision(value: unknown): WorldbookRevisionSnapshot | undefined {
  const canonical = canonicalJsonFingerprint(value);
  if (canonical !== undefined) return { json: canonical, canonical };
  try {
    if (typeof value === 'string') {
      JSON.parse(value);
      return { json: value, canonical: null };
    }
    const json = JSON.stringify(value);
    return json === undefined ? undefined : { json, canonical: null };
  } catch {
    return undefined;
  }
}

/** Detaches a mutable host object precondition into an immutable JSON snapshot at entry. */
function snapshotWorldbookPrecondition(expectedRaw: unknown): Readonly<{
  precondition: unknown;
  snapshot?: WorldbookRevisionSnapshot;
}> {
  if (!isRecord(expectedRaw)) return { precondition: expectedRaw };
  const snapshot = snapshotWorldbookRevision(expectedRaw);
  if (snapshot === undefined) {
    throwMutationNotSubmitted(new TypeError('Workshop Worldbook precondition is invalid'));
  }
  return { precondition: snapshot.json, snapshot };
}

function createCachedWorldbookChecker(
  ownerWindow: Window,
  name: string,
  expectedRaw: unknown,
  precomputedExpected?: string | null,
): (cached: unknown) => WorkshopTavernRecordedCacheConflictEvidenceV1 | null {
  let hasBaseline = false;
  let baseline: unknown;
  let expected: string | null | undefined = precomputedExpected;
  let parsedWrite: AcknowledgedWorldbookWrite | undefined;
  let supersededBaseline: unknown;
  return (cached) => {
    if (!hasBaseline) {
      baseline = worldbookCacheBaseline(expectedRaw);
      hasBaseline = true;
    }
    const result = compareWorldbookWorkingCopy(cached, baseline);
    if (result === null) return null;

    // A late native read can cache the revision this page's last acknowledged write replaced.
    const previous = acknowledgedWorldbookWrites.get(ownerWindow)?.get(name);
    if (previous === undefined || !isRecord(baseline)) return result.evidence;
    if (previous.written.canonical !== null) {
      if (expected === undefined) expected = canonicalJsonFingerprint(baseline) ?? null;
      if (previous.written.canonical !== expected) return result.evidence;
    } else if (!samePersistedHostValue(baseline, JSON.parse(previous.written.json))) {
      return result.evidence;
    }
    if (parsedWrite !== previous) {
      supersededBaseline = JSON.parse(previous.replaced.json);
      parsedWrite = previous;
    }
    const superseded = compareWorldbookWorkingCopy(cached, supersededBaseline);
    if (superseded === null) return null;

    let persistedTotal = result.totalDifferences;
    let supersededTotal = superseded.totalDifferences;
    if (result.evidence.truncated && superseded.evidence.truncated) {
      persistedTotal = compareWorldbookWorkingCopy(cached, baseline, { countAll: true })!.totalDifferences;
      supersededTotal = compareWorldbookWorkingCopy(cached, supersededBaseline, { countAll: true })!.totalDifferences;
    }
    return supersededTotal < persistedTotal ? { ...superseded.evidence, baseline: 'superseded' } : result.evidence;
  };
}

/**
 * Read-only preflight check of SillyTavern's active `worldInfoCache` against
 * the durable preflight document, using the same comparator and page-local
 * superseded-read tolerance as `saveWorkshopWorldbook`.
 */
async function checkWorkshopWorldbookCache(
  frame: TavernFrame,
  worldbookName: unknown,
  expectedRaw: unknown,
  options?: unknown,
): Promise<void> {
  if (typeof worldbookName !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  if (expectedRaw !== null && typeof expectedRaw !== 'string' && !isRecord(expectedRaw)) {
    throw new TypeError('Workshop Worldbook precondition is invalid');
  }
  workshopTavernWorldbookNameSchema.parse(worldbookName);
  const signal = readOptionalSignal(options);
  const ifAvailable = isRecord(options) && options.ifAvailable === true;
  if (ifAvailable && !frame.has('loadWorldInfo')) return;
  const checkCached = createCachedWorldbookChecker(frame.ownerWindow, worldbookName, expectedRaw);
  await frame.checkWorldbookCache(worldbookName, checkCached, signal);
}

/**
 * The native write stays pending until persistence settles. The controller owns
 * the user-visible deadline and retains its writer across a timeout. Historical
 * bridge callers also require an independent comparison with the stored file.
 */
async function saveWorkshopWorldbook(
  write: HostOperationScope,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  target: Readonly<{
    name: string;
    data: Readonly<Record<string, unknown>>;
    expectedRaw: unknown;
    expectedSnapshot?: WorldbookRevisionSnapshot;
    verifyPersistence?: boolean;
    assertCanSubmit?: () => void;
  }>,
): Promise<void> {
  const { name, data, expectedRaw } = target;
  // Historical callers can pass the very object the native save updates in place;
  // detach it into an immutable JSON snapshot before submission so live edits cannot alias it.
  const { precondition, snapshot } = target.expectedSnapshot !== undefined
    ? { precondition: target.expectedSnapshot.json, snapshot: target.expectedSnapshot }
    : snapshotWorldbookPrecondition(expectedRaw);
  const checkCached = createCachedWorldbookChecker(
    frame.ownerWindow,
    name,
    precondition,
    snapshot?.canonical,
  );
  await withMutationSubmission(target.assertCanSubmit, (onSubmissionStarted) => frame.saveWorldbook(name, data, {
    checkCached,
    onSubmissionStarted,
    scope: write,
  }));
  const replaced = snapshot
    ?? (precondition === null
      ? snapshotWorldbookRevision({ entries: {} })
      : typeof precondition === 'string'
        ? snapshotWorldbookRevision(precondition)
        : undefined);
  const written = snapshotWorldbookRevision(data);
  if (replaced === undefined || written === undefined) {
    acknowledgedWorldbookWrites.get(frame.ownerWindow)?.delete(name);
  } else {
    const acknowledged = acknowledgedWorldbookWrites.get(frame.ownerWindow) ?? new Map<string, AcknowledgedWorldbookWrite>();
    acknowledged.set(name, { replaced, written });
    acknowledgedWorldbookWrites.set(frame.ownerWindow, acknowledged);
  }
  if (target.verifyPersistence) {
    const persisted = await rereadWorkshopWorldbook(write, store, name, data);
    if (!sameHostValue(persisted, data)) {
      throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern Worldbook persistence mismatch');
    }
  }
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
  expected: unknown,
): boolean {
  if (!isRecord(raw)) return false;
  if (typeof expected !== 'string') return sameHostValue(raw, expected) || samePersistedHostValue(raw, expected);
  const fingerprint = canonicalJsonFingerprint(expected);
  if (fingerprint !== undefined) return canonicalJsonFingerprint(raw) === fingerprint;
  try {
    return samePersistedHostValue(raw, JSON.parse(expected));
  } catch {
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
  runOwnerWrite: OwnerWriteRunner,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  applyPreflightCaptured = false,
) {
  return async (
    worldbookName: unknown,
    targetEntries: unknown,
    options: unknown,
    expectedRaw: unknown,
    assertCanSubmit?: () => void,
  ): Promise<boolean> => {
    if (typeof worldbookName !== 'string') {
      throw new TypeError('Workshop Worldbook name is invalid');
    }
    if (!Array.isArray(targetEntries)) {
      throw new TypeError('Workshop Worldbook entries are invalid');
    }
    if (expectedRaw !== null && typeof expectedRaw !== 'string' && !isRecord(expectedRaw)) {
      throw new TypeError('Workshop Worldbook precondition is invalid');
    }
    worldbookWriteOptionsSchema.parse(options);
    workshopTavernWorldbookNameSchema.parse(worldbookName);
    const { precondition, snapshot } = snapshotWorldbookPrecondition(expectedRaw);
    return runOwnerWrite('managed worldbook write', async (write) => {
      let target: Readonly<Record<string, unknown>>;
      try {
        if (precondition === null) {
          // Native creation refuses names that differ only by case or accents,
          // including on filesystems that would address the same file.
          const names = await readForWrite(write, 'readWorkshopWorldbookSnapshot', (signal) => store.listNames(signal), worldbookName);
          const nameKey = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase();
          const key = nameKey(worldbookName);
          if (names.some((name) => nameKey(name) === key)) {
            throwMutationConflict('Workshop Worldbook name already exists', 'target-exists');
          }
        } else if (!applyPreflightCaptured) {
          const state = await readWorldbookBeforeWrite(write, store, worldbookName);
          if (state.status !== 'present' || !matchesExpectedWorldbookRaw(state.raw, precondition)) {
            throwMutationConflict('Workshop Worldbook target changed');
          }
        }
        target = materializeManagedWorldbookRaw(targetEntries, precondition);
      } catch (cause) {
        if (isMutationConflict(cause)) throw cause;
        throwMutationNotSubmitted(cause);
      }
      await saveWorkshopWorldbook(write, frame, store, {
        name: worldbookName,
        data: target,
        expectedRaw: precondition,
        ...(snapshot === undefined ? {} : { expectedSnapshot: snapshot }),
        verifyPersistence: !applyPreflightCaptured,
        assertCanSubmit,
      });
      if (precondition === null && frame.has('updateWorldInfoList')) {
        // The file is committed; binding retries the reload if the book is still unlisted.
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The file is already committed; a failed list reload only leaves the book unlisted, and binding reloads the list again before it needs it.
        void frame.reloadWorldbookNames().catch(() => undefined);
      }
      frame.requestWorldbookEditorReload(worldbookName);
      return precondition === null;
    });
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
 * A stock save this page queued for the book before the deletion is refused
 * when it fires. A stock edit this page cannot observe, sent by another page
 * or dispatched before the owner attached, can still recreate the book.
 */
async function deleteWorkshopWorldbook(
  runOwnerWrite: OwnerWriteRunner,
  frame: TavernFrame,
  saves: ReturnType<TavernFrame['observeNativeSaves']>,
  store: PersistedWorldbookStore,
  worldbookName: unknown,
  expectedRaw: unknown,
  assertCanSubmit?: () => void,
): Promise<void> {
  if (typeof worldbookName !== 'string' || !worldbookName.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)) {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  if (typeof expectedRaw !== 'string' && !isRecord(expectedRaw)) {
    throw new TypeError('Workshop Worldbook precondition is invalid');
  }
  workshopTavernWorldbookNameSchema.parse(worldbookName);
  const { precondition } = snapshotWorldbookPrecondition(expectedRaw);
  return runOwnerWrite('managed worldbook deletion', async (write) => {
    let retired: { restore(): void } | undefined;
    let deleted: unknown;
    try {
      deleted = await withMutationSubmission(assertCanSubmit, async (onSubmissionStarted) => {
        await reloadUnlistedWorldbookNames(write, frame, [worldbookName]);
        const native = await readForWrite(write, 'checkWorldbookCache', () => frame.loadWorldbookDeletion(worldbookName), worldbookName);
        const readExpected = async () => {
          const state = await readWorldbookBeforeWrite(write, store, worldbookName);
          if (state.status !== 'present' || !matchesExpectedWorldbookRaw(state.raw, precondition)) {
            throwMutationConflict('Workshop Worldbook target changed');
          }
          return state.raw;
        };
        if (native.flush) {
          // Tauri 2.3 can already be saving this book. Drain its native queue
          // only after checking the disk revision and the actual data it would flush.
          saves.assertWorldbookIdle(worldbookName);
          const before = await readExpected();
          native.check(cached => compareWorldbookWorkingCopy(cached, before)?.evidence);
          await readForWrite(write, 'flushWorldInfoSaves', native.flush, worldbookName);
        }
        const raw = await readExpected();
        const checkCached = createCachedWorldbookChecker(frame.ownerWindow, worldbookName, raw);
        return frame.deleteWorldbook(worldbookName, { onSubmissionStarted: () => {
          native.check(checkCached);
          if (!native.serialized) saves.assertWorldbookIdle(worldbookName);
          onSubmissionStarted();
          // A stock save queued before this deletion holds the cached object;
          // it can no longer recreate the book.
          retired = native.retire?.();
        } });
      });
    } finally {
      // Only a deletion SillyTavern acknowledged keeps the cached object
      // retired; otherwise the book may remain and its editor must save it.
      if (deleted !== true) retired?.restore();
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
 * Ledger, user entries and unmodelled fields survive. Maintenance's final inspection compares the resulting persisted book.
 */
async function detachWorkshopWorldbookBinding(
  runOwnerWrite: OwnerWriteRunner,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  worldbookName: unknown,
  expectedRaw: unknown,
  assertCanSubmit?: () => void,
): Promise<void> {
  if (typeof worldbookName !== 'string' || !worldbookName.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX)) {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  if (typeof expectedRaw !== 'string') {
    throw new TypeError('Workshop Worldbook precondition is invalid');
  }
  workshopTavernWorldbookNameSchema.parse(worldbookName);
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
    await saveWorkshopWorldbook(write, frame, store, {
      name: worldbookName, data: targetData, expectedRaw, assertCanSubmit,
    });
  });
  // Editor refresh is best-effort UI work after the native save finishes.
  frame.requestWorldbookEditorReload(worldbookName);
}

function toPersistedJsonValue(value: unknown, message: string): unknown {
  try {
    return JSON.parse(JSON.stringify(value)) as unknown;
  } catch (error) {
    throw new TypeError(message, { cause: error });
  }
}

async function readPersistedCharacterForWrite(
  write: HostOperationScope,
  frame: TavernFrame,
  avatar: string,
): Promise<unknown> {
  return readForWrite(
    write,
    'readPersistedCharacter',
    (signal) => readPersistedCharacter(frame, avatar, signal),
  );
}

/** The stored character, once it holds the expected Regex collection. */
async function confirmCharacterRegexPersistence(
  write: HostOperationScope,
  frame: TavernFrame,
  avatar: string,
  expected: readonly unknown[],
): Promise<unknown> {
  const persisted = await readPersistedCharacterForWrite(write, frame, avatar);
  const regexes = readCharacterRegexesFromPayload(persisted);
  const persistedExpected = toPersistedJsonValue(
    expected,
    'SillyTavern character persistence was not confirmed',
  );
  if (!sameHostValue(regexes, persistedExpected)) {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
  }
  return persisted;
}

/**
 * Admits a character write only while Tavern Helper has no save of the card
 * in flight, and returns the check that no Helper save started from the
 * admitted card before SillyTavern replaced it with the written one.
 *
 * Helper posts the loaded card's complete extensions (see
 * `loadedHelperSettingsMatch`). A save already in flight carries the
 * collections this write replaces; landing after it, the save would restore
 * them after Workshop confirmed the write. The writer's own refresh replaces
 * the loaded card, so the evidence is read from the card the write was
 * admitted against: a field that changed there, unless storage already holds
 * the value Helper set, is a save that can still land. A Helper release that
 * saves into another file cannot replace this card's write.
 */
function admitCharacterWriteAgainstHelperSaves(
  frame: TavernFrame,
  { character, avatar }: ReturnType<typeof getCurrentCharacterRegexState>,
  persistedBefore: unknown,
): (persistedAfter: unknown) => void {
  if (helperSavesCurrentCard(frame, character, avatar) === false) return () => undefined;
  if (!loadedHelperSettingsMatch(character, persistedBefore)) {
    throwMutationConflict('Tavern Helper has not saved its character settings yet', 'cache-diverged');
  }
  return (persistedAfter) => {
    if (
      !loadedHelperSettingsMatch(character, persistedBefore)
      && !loadedHelperSettingsMatch(character, persistedAfter)
    ) {
      throw new WorkshopTavernHostError(
        'readback-mismatch',
        'A Tavern Helper character save started during the write and can still replace it',
      );
    }
  };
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
): string | Record<string, unknown> | undefined {
  const raw = character.json_data;
  if (typeof raw === 'string') return raw;
  const data = character.data;
  return isRecord(data) ? data : undefined;
}

function parseCharacterJsonDataRegexScripts(raw: string): unknown {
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
  const matchesPersistedRegexes = (regexes: unknown) => Array.isArray(regexes) && sameHostValue(regexes, persistedExpected);
  // The live reader above treats a malformed collection as empty. Check its raw shape on stripped cards.
  const cardMatches = typeof refreshedCard === 'string'
    ? matchesPersistedRegexes(parseCharacterJsonDataRegexScripts(refreshedCard))
    : refreshedCard !== undefined && Array.isArray(characterDataRegexScripts(refreshedCard));
  if (!cardMatches) {
    throw new WorkshopTavernHostError(
      'character-response-invalid',
      'SillyTavern character editor state was not synchronized',
    );
  }
  const editorJsonData = readCurrentCharacterEditorJsonData(frame.window);
  // A native edit rebuilds the card without scoped Regexes when the form has no JSON.
  const editorMatches = typeof refreshedCard === 'string'
    ? editorJsonData === refreshedCard
    : matchesPersistedRegexes(editorJsonData === '' ? [] : parseCharacterJsonDataRegexScripts(editorJsonData));
  if (!editorMatches) {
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

function otherCharacterRows(rows: readonly unknown[], characterId: string): readonly unknown[] {
  const name = workshopTavernCharacterLinkKey(characterId);
  return rows.filter(row => !isRecord(row) || row.name !== name);
}

async function mutateWorkshopCharacterRegexes(
  write: HostOperationScope,
  frame: TavernFrame,
  input: unknown,
  getOneCharacter: WorkshopTavernCharacterRefresh,
  assertCanSubmit?: () => void,
): Promise<void> {
  return withMutationSubmission(assertCanSubmit, async (onSubmissionStarted) => {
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
          throwMutationConflict('Workshop character Regex mutation is incompatible', 'target-exists');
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

    const persistedCharacterBefore = await readPersistedCharacterForWrite(
      write,
      frame,
      mutation.target.avatar,
    );
    const persistedBefore = readCharacterRegexesFromPayload(persistedCharacterBefore);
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
    const assertNoHelperSaveSince = admitCharacterWriteAgainstHelperSaves(
      frame,
      writeState,
      persistedCharacterBefore,
    );
    await frame.mergeCharacterAttributes(
      mutation.target.avatar,
      { extensions: { regex_scripts: persistedOrderedRaw } },
      { onSubmissionStarted },
    );
    const persistedAfter = await confirmCharacterRegexPersistence(
      write,
      frame,
      mutation.target.avatar,
      persistedOrderedRaw,
    );
    await getOneCharacter(mutation.target.avatar);
    assertNoHelperSaveSince(persistedAfter);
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
  });
}

/** The current book with each change applied, or a conflict when it no longer matches the capture. */
function worldbookWithEntriesEnabled(
  currentData: unknown,
  changes: ReturnType<typeof parseWorldbookEnabledChanges>,
): Record<string, unknown> {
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
  runOwnerWrite: OwnerWriteRunner,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  name: unknown,
  input: unknown,
  captured?: Readonly<{ rawFingerprint: unknown }>,
  assertCanSubmit?: () => void,
): Promise<void> {
  if (typeof name !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  workshopTavernWorldbookNameSchema.parse(name);
  await runOwnerWrite('worldbook entries write', async (write) => {
    let expectedRaw: unknown;
    let data: Record<string, unknown>;
    try {
      const changes = parseWorldbookEnabledChanges(input);
      if (captured === undefined) {
        const state = await readWorldbookBeforeWrite(write, store, name);
        expectedRaw = state.status === 'present' ? state.raw : null;
      } else {
        if (typeof captured.rawFingerprint !== 'string') {
          throw new TypeError('Workshop Worldbook preflight raw is invalid');
        }
        expectedRaw = JSON.parse(captured.rawFingerprint);
      }
      data = worldbookWithEntriesEnabled(expectedRaw, changes);
    } catch (cause) {
      if (isMutationConflict(cause)) throw cause;
      throwMutationNotSubmitted(cause);
    }
    await saveWorkshopWorldbook(write, frame, store, {
      name, data, expectedRaw,
      verifyPersistence: captured === undefined,
      assertCanSubmit,
    });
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
async function saveAndConfirmAdditionalBindings(
  write: HostOperationScope,
  frame: TavernFrame,
  characterId: string,
  target: readonly string[],
  otherRows: readonly unknown[],
  onSubmissionStarted: () => void,
  /** On the write's `timers.now()` clock. */
  deadline: number,
): Promise<void> {
  const saves = watchHostEvent(write, frame.ownerFirstEvents, 'settings_updated');
  await frame.setCharacterAdditionalWorldbooks(target, { onSubmissionStarted });
  frame.scheduleSettingsSave();
  const expected = distinctWorldbookNames(target);
  for (;;) {
    // Saves that arrive together are checked by one read.
    const saved = await saves.next(deadline);
    // Saves that keep arriving past the deadline get one last read, not more.
    const expired = saved === null || write.timers.now() >= deadline;
    const rows = decodePersistedCharLore(await readForWrite(
      write,
      'readPersistedSettings',
      (signal) => readPersistedTavernSettings(frame, signal),
    ));
    const persisted = additionalBindingsFromRows(rows, characterId);
    // Both sides in the form SillyTavern reads: a distinct, non-empty set.
    if (sameHostValue(distinctWorldbookNames(persisted), expected)
      && sameHostValue(otherCharacterRows(rows, characterId), otherRows)) return;
    if (expired) {
      // The readback decoded, so a mismatch is not malformed settings.
      throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern settings persistence was not confirmed');
    }
  }
}

/** The form the adapter observes: SillyTavern reads additional books as a distinct, non-empty set. */
function distinctWorldbookNames(names: unknown): unknown {
  return Array.isArray(names) ? [...new Set(names.filter((name) => name !== ''))] : names;
}

function distinctBindings(bindings: unknown): unknown {
  return isRecord(bindings)
    ? { ...bindings, additional: distinctWorldbookNames(bindings.additional) }
    : bindings;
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
async function rebindWorkshopCharacterWorldbooks(
  runOwnerWrite: OwnerWriteRunner,
  frame: TavernFrame,
  expectedCharacterId: unknown,
  expectedBindingsInput: unknown,
  targetBindingsInput: unknown,
  saves: ReturnType<TavernFrame['observeNativeSaves']>,
  assertCanSubmit?: () => void,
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
  let slot: Awaited<ReturnType<typeof prepareBindingWrite>> | undefined;
  let claimed = false;
  let confirmed = false;
  let drain: Promise<void> | null | undefined;
  let finish: ReturnType<typeof saves.beginBindingSave> | undefined;
  try {
    await runOwnerWrite('character binding write', (write) => withMutationSubmission(assertCanSubmit, async (submitted) => {
      const factory = frame.ownerWindow.indexedDB;
      if (factory) slot = await prepareBindingWrite(factory);
      await reloadUnlistedWorldbookNames(write, frame, targetBindings.additional);
      assertCanSubmit?.();
      const checkWrites = await readForWrite(write, 'checkSettingsWrites', saves.checkSettingsWrites);
      const liveRows = await readForWrite(write, 'loadCharacterBindingRows', () => frame.loadCharacterBindingRows());
      const settings = await readForWrite(write, 'readPersistedSettings', signal => readPersistedTavernSettings(frame, signal));
      // This top-level revision is supplied by the Tauri settings endpoint, outside the user settings JSON.
      const revisionAware = isRecord(settings) && settings.tauritavern_settings_revision != null;
      if (!slot && !revisionAware) throwMutationConflict('Exclusive access to Tavern settings is unavailable');
      const rows = decodePersistedCharLore(settings);
      const additional = additionalBindingsFromRows(rows, expectedCharacterId);
      if (!sameHostValue(distinctWorldbookNames(additional), expectedBindings.additional)) {
        throwMutationConflict('Workshop character bindings changed');
      }
      // Helper's setter replaces the links of whichever card is current when it
      // runs, and SillyTavern selects another card before it announces the chat
      // change, so the target is checked again as the setter is called.
      const assertTargetCanSubmit = () => {
        checkWrites(revisionAware);
        if (
          !sameHostValue(liveRows(), rows)
          || frame.readCurrentCharacterId() !== expectedCharacterId
          || !sameHostValue(distinctBindings(frame.readCharacterWorldbooks()), expectedBindings)
        ) {
          throwMutationConflict('Workshop character binding target changed');
        }
        submitted();
        if (claimed) finish = saves.beginBindingSave();
      };
      if (slot && !revisionAware) {
        await slot.claim();
        claimed = true;
      }
      const deadline = write.timers.now() + HOST_READ_TIMEOUT_MS;
      await saveAndConfirmAdditionalBindings(
        write,
        frame,
        expectedCharacterId,
        targetBindings.additional,
        otherCharacterRows(rows, expectedCharacterId),
        assertTargetCanSubmit, deadline,
      );
      drain = finish?.();
      finish = undefined;
      if (drain) await withHostReadDeadline(write, {
        hostOperation: 'waitForSettingsReceipt', timeoutMs: Math.max(0, deadline - write.timers.now()),
      }, () => drain!);
    }));
    confirmed = true;
  } finally {
    if (finish) drain = finish();
    if (slot) {
      if (!claimed || drain === null) slot.close();
      else if (!confirmed && drain) {
        // An unknown outcome retains the durable claim. A positive late
        // receipt releases it without delaying the caller.
        void drain.then(slot.release).catch(slot.close);
      } else await slot.release();
    }
  }
}

const pendingWorldbooks = Symbol.for('@daoyuan/workshop/tavern/pending-worldbooks');
type WorldbookLoadOwner = Window & { [pendingWorldbooks]?: Map<string, Promise<unknown>> };

export function createWorkshopTavernOwnerBridge(
  sourceWindow: Window,
  characterRefresh?: WorkshopTavernCharacterRefresh,
  loadWorldInfoModule?: (owner: Window) => Promise<unknown>,
  options: WorkshopTavernOwnerBridgeOptions = {},
): Readonly<Record<string, unknown>> {
  const frame = connectTavernFrame(sourceWindow, loadWorldInfoModule);
  const timers = options.timers ?? systemTimers;
  const runOwnerWrite = ownerWriteRunner(timers, options.signal);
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
  const nativeSaves = frame.observeNativeSaves();
  const persistedWorldbooks = createPersistedWorldbookStore(frame);
  Object.assign(bridge, createWorkshopReadBridge(frame, persistedWorldbooks));
  // In-flight host Worldbook loads, shared because they cannot be aborted.
  const owner: WorldbookLoadOwner = frame.ownerWindow;
  const events = frame.ownerEvents;
  const hostWorldbookLoads = owner[pendingWorldbooks] ??= new Map<string, Promise<unknown>>();
  bridge.createWorkshopReadScope = (scopeOptions?: unknown) => (
    createWorkshopReadScope(frame, readScopeFreshness(scopeOptions), hostWorldbookLoads, timers)
  );
  bridge.createOrReplaceWorldbook = durableWorldbookWriter(runOwnerWrite, frame, persistedWorldbooks);
  bridge.captureWorkshopRegexExecution = () => (
    captureWorkshopRegexExecution(frame)
  );
  bridge.getWorkshopGlobalRegexes = () => (
    readWorkshopGlobalRegexes(frame)
  );
  bridge.getWorkshopPresetRegexes = () => (
    readWorkshopPresetRegexes(frame)
  );
  bridge.mutateWorkshopCharacterRegexes = (input: unknown, assertCanSubmit?: () => void) => (
    runOwnerWrite('character regex write', (write) => (
      mutateWorkshopCharacterRegexes(write, frame, input, getOneCharacter, assertCanSubmit)
    ))
  );
  if (hasTavernHelperScriptCollection(frame)) {
    bridge.captureWorkshopScriptExecution = () => (
      captureWorkshopScriptExecution(frame)
    );
    bridge.mutateWorkshopCharacterScripts = (input: unknown, assertCanSubmit?: () => void) => (
      runOwnerWrite('character scripts write', (write) => (
        mutateWorkshopCharacterScripts(write, frame, input, getOneCharacter, assertCanSubmit)
      ))
    );
  }
  bridge.setWorkshopWorldbookEntriesEnabled = (
    name: unknown,
    changes: unknown,
    _rawFingerprint?: unknown,
    assertCanSubmit?: () => void,
  ) => setWorkshopWorldbookEntriesEnabled(
    runOwnerWrite, frame, persistedWorldbooks, name, changes, undefined, assertCanSubmit,
  );
  const rebind = (
    expectedCharacterId: unknown,
    expectedBindings: unknown,
    targetBindings: unknown,
    assertCanSubmit?: () => void,
  ) => rebindWorkshopCharacterWorldbooks(
    runOwnerWrite, frame, expectedCharacterId, expectedBindings, targetBindings, nativeSaves, assertCanSubmit,
  );
  bridge.rebindWorkshopCharacterWorldbooks = rebind;
  // Additive live ABI for installation maintenance; older adapters ignore it.
  bridge.describeWorkshopCharacterLinks = (input: unknown) => describeWorkshopCharacterLinks(
    frame,
    input,
    (signal) => readPersistedTavernSettings(frame, signal),
  );
  if (frame.has('loadWorldInfo')) {
    bridge.detachWorkshopWorldbookBinding = (name: unknown, expectedRaw: unknown, assertCanSubmit?: () => void) => (
      detachWorkshopWorldbookBinding(runOwnerWrite, frame, persistedWorldbooks, name, expectedRaw, assertCanSubmit)
    );
  }
  if (frame.has('deleteWorldbook')) {
    bridge.deleteWorldbook = (name: unknown, expectedRaw: unknown, assertCanSubmit?: () => void) => (
      deleteWorkshopWorldbook(runOwnerWrite, frame, nativeSaves, persistedWorldbooks, name, expectedRaw, assertCanSubmit)
    );
  }
  // The apply ABI uses its final durable capture for comparison. Historical
  // adapters use the individually verified writers above. Binding still
  // requires its own settings confirmation.
  bridge.applyWorldbookWrites = Object.freeze({
    checkWorldbookCache: (name: unknown, expectedRaw: unknown, options?: unknown) => (
      checkWorkshopWorldbookCache(frame, name, expectedRaw, options)
    ),
    createOrReplaceWorldbook: durableWorldbookWriter(runOwnerWrite, frame, persistedWorldbooks, true),
    setWorkshopWorldbookEntriesEnabled: (name: unknown, changes: unknown, rawFingerprint: unknown, assertCanSubmit?: () => void) => (
      setWorkshopWorldbookEntriesEnabled(runOwnerWrite, frame, persistedWorldbooks, name, changes, { rawFingerprint }, assertCanSubmit)
    ),
    rebindWorkshopCharacterWorldbooks: rebind,
  });
  bridge.onChatChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop chat listener must be a function');
    }
    return subscribeTavernEvent(
      timers,
      events,
      'chat_id_changed',
      listener as (...args: unknown[]) => void,
    );
  };
  bridge.readCurrentBindingIdentity = () => {
    const character = frame.readCurrentCharacterId();
    if (character == null) return null;
    const bindings = parseCharacterWorldbookBindings(distinctBindings(frame.readCharacterWorldbooks()));
    return { characterId: character, ...bindings };
  };
  bridge.onBindingCandidatesChanged = (listener: HostEventListener): TavernEventSubscription => {
    const scope = createHostOperationScope({ operation: 'character binding subscription', timers });
    try {
      subscribeHostEvent(scope, events, 'settings_updated', listener);
      subscribeHostEvent(scope, events, 'character_edited', listener);
    } catch (error) {
      scope.end();
      throw error;
    }
    return Object.freeze({ stop: () => scope.end() });
  };
  bridge.onWorldbookChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop Worldbook listener must be a function');
    }
    return subscribeTavernEvent(
      timers,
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
      timers,
      events,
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
    const clear = listener as (stoppedGenerationId?: string) => void;
    const subscriptions = ['generation_ended', 'generation_stopped'].map(
      (event) => subscribeTavernEvent(
        timers,
        events,
        event,
        // Tavern Helper stops one of its own requests with its generation ID;
        // the native end passes a message count and the native stop nothing.
        (generationId) => (event === 'generation_stopped' && isHelperGenerationId(generationId)
          ? clear(generationId)
          : clear()),
      ),
    );
    return Object.freeze({
      stop: () => subscriptions.forEach((subscription) => subscription.stop()),
    });
  };
  // Additive live ABI: Tavern Helper's own generate/generateRaw lifecycle. A
  // silent request ends only with js_generation_ended, without a native end.
  bridge.onHelperGeneration = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop Helper generation listener must be a function');
    }
    const notify = listener as (event: 'requested' | 'started' | 'ended', generationId: string) => void;
    const scope = createHostOperationScope({ operation: 'Helper generation subscription', timers });
    try {
      subscribeHostEvent(scope, events, 'js_generation_requested', (generationId) => {
        if (isHelperGenerationId(generationId)) notify('requested', generationId);
      });
      subscribeHostEvent(scope, events, 'js_generation_started', (generationId) => {
        if (isHelperGenerationId(generationId)) notify('started', generationId);
      });
      subscribeHostEvent(scope, events, 'js_generation_ended', (_message, generationId) => {
        if (isHelperGenerationId(generationId)) notify('ended', generationId);
      });
    } catch (error) {
      scope.end();
      throw error;
    }
    return Object.freeze({ stop: () => scope.end() });
  };
  // Additive live ABI: native World Info acceptance, after its activation gates.
  bridge.onWorldInfoActivated = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop World Info listener must be a function');
    }
    return subscribeTavernEvent(
      timers,
      events,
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
