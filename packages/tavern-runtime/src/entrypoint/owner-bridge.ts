import type { CharacterSaveReceipt } from '../host-operations/worldbook-persistence';
import { isHostRecord as isRecord } from '../host-operations/values';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Result from 'effect/Result';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { runnerOnTimers } from '@daoyuan/effect-kit/timer-runner';
import { runnerTimers } from '@daoyuan/effect-kit/timers';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { digestSha256Hex, digestSha256HexSync } from '@daoyuan/crypto/sha256';
import { canonicalJsonEquals, encodeCanonicalJsonBytes } from '@daoyuan/schema/canonical-json';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import * as z from 'zod';
import {
  sameHostValue,
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  parseWorkshopManagedEntryMarkerV1,
  type WorkshopTavernEditorCheck,
  type WorkshopTavernGlobalResetSummaryV1,
  type WorkshopTavernUnconfirmedWrite,
  type WorkshopTavernRecordedCacheConflictEvidenceV1,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { inspectTavernHelperScriptTreesV1, omitTavernHelperScriptRuntimeStateV1, visitTavernHelperScriptIdsV1 } from '@daoyuan/domain/tavern/helper-script';

import { withHostReadDeadline } from '../host-operations/deadline';
import { isTavernGenerating } from '../host-operations/native-reply';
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
import { createFailureTally, type FailureTally } from '../host-operations/failure-tally';
import { createHostOperationScope, type HostOperationScope } from '../host-operations/scope';
import { workshopTavernFailureReporter } from '../runtime/console-diagnostics';
import {
  connectTavernFrame,
  type TavernFrame,
  type TavernFrameCapability,
} from '../host-operations/tavern-frame';
import {
  isWorkshopWorldbookName,
  WORKSHOP_TAVERN_EXTRA_KEY,
  workshopTavernInstallationLedgerCodec,
  workshopTavernCharacterIdSchema,
  withoutBindingEntries,
  workshopTavernCharacterLinkKey,
  workshopTavernWorldbookNameSchema,
} from '../domain';
import {
  characterRegexMutationSchema,
  characterScriptMutationSchema,
  type CharacterRegexMutation,
  type CharacterScriptMutation,
} from '../shared/character-bridge';
import { distinctBindings, distinctWorldbookNames, worldbookSwitchSchema } from '../shared/worldbook-bridge';
import { WorkshopBootstrapError } from './bootstrap-error';
import type { WorkshopTavernCharacterRefresh } from './character-refresh';
import { createWorkshopChatRefresh, loadSillyTavernScript, type SillyTavernScriptLoader } from './chat-refresh';
import {
  readOptionalSignal,
  readScopeFreshness,
  hasTavernHelperScriptCollection,
  createWorkshopReadBridge,
  createWorkshopReadScope,
  createReadTimings,
} from './capture-read-scope';
import { prepareBindingWrite, type BindingWriteSlot } from './binding-write-slot';
import { hostCall, kernelTask, thrownAsFailure } from '../shared/host-effect';
import { describeWorkshopCharacterLinks, isCompleteRosterCard } from './character-links';
import {
  captureWorkshopRegexExecution,
  getExtensionSettings,
  readCharacterPoolGeneration,
  readWorkshopGlobalRegexes,
  readWorkshopPresetRegexes,
  setCharacterPoolScanInput,
} from './owner-host-state';
import {
  type PersistedWorldbookStore,
  type PersistedSettingsReader,
  type WorkshopWorldbookState,
  cloneHostValue,
  getCurrentCharacterRegexState,
  isExactPersistedJson,
  samePersistedHostValue,
  compareWorldbookWorkingCopy,
  isParsedWorldbookBaseline,
  parsedWorldbookBaseline,
  worldbookHistoryJson,
  worldbookBodyBytes,
  type AcknowledgedWorldbookWrite,
  type ParsedWorldbookBaseline,
  parseCharacterWorldbookBindings,
  createPersistedWorldbookStore,
  readWorkshopWorldbookState,
  materializeManagedWorldbookRaw,
  rewriteWorkshopWorldbookEntriesRaw,
  readCharacterRegexesFromPayload,
  withoutHostAssignedRegexIds,
  characterExtensions,
  persistedSettingsReader,
  type BindingSettings,
  additionalBindingsFromRows,
  assertCharacterScriptTreesWritable,
  readCharacterScriptTrees,
  readHelperCharacterKey,
  helperSavesCurrentCard,
  loadedHelperSettingsMatch,
  sameCharacterScriptsIgnoringRuntimeState,
  coversQueuedScripts,
} from './owner-host';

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
  'reloadCurrentChat',
  'saveSettingsDebounced',
];

type TavernEventSubscription = Readonly<{
  stop(): void;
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

function parseMutation<Schema extends z.ZodType>(schema: Schema, input: unknown, message: string): z.output<Schema> {
  const result = schema.safeParse(input);
  if (!result.success) throw new TypeError(message);
  return result.data;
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
  const positions = new Map<string, number | null>();
  visitTavernHelperScriptIdsV1(stored, (id, index) => {
    positions.set(id, positions.has(id) ? null : index);
  });
  const topLevelScriptIndex = (id: string): number => {
    const index = positions.get(id);
    if (index == null) {
      throwMutationConflict('Workshop character script target changed', {
        origin: 'mutation-incompatible', checkpoint: 'script-mutation',
      });
    }
    return index;
  };
  const replacements = new Map<number, unknown>();
  const removed = new Set<number>();
  const appended: unknown[] = [];
  for (const id of mutation.removals) removed.add(topLevelScriptIndex(id));
  for (const update of mutation.updates) {
    if (update.mode === 'replace' && !update.existing) {
      if (positions.has(update.id)) {
        throwMutationConflict('Workshop character script target changed', {
          origin: 'target-exists', checkpoint: 'script-mutation', conflict: 'target-exists',
        });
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
 * A target script item as JSON persists it: the item itself when a round
 * trip provably returns it unchanged, else its persisted copy, which must
 * equal it. `copy` always copies, detaching values the caller supplied.
 */
function exactPersistedScriptItem(item: unknown, copy: boolean): unknown {
  if (!copy && isExactPersistedJson(item)) return item;
  const persisted = toPersistedJsonValue(item, 'Tavern Helper character scripts are incompatible');
  if (!sameHostValue(item, persisted)) {
    throw new WorkshopTavernHostError('schema-invalid', 'Tavern Helper character scripts are incompatible');
  }
  return persisted;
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
 *
 * A target persistence already holds is not written again: Helper only loads
 * it. That completes an earlier write whose activation never ran, after the
 * same identity and unsaved-edit checks as any write.
 */
function mutateWorkshopCharacterScripts(
  writes: OwnerWrites,
  write: HostOperationScope,
  frame: TavernFrame,
  input: unknown,
  getOneCharacter: WorkshopTavernCharacterRefresh,
  assertCanSubmit?: () => void,
): Effect.Effect<void, unknown> {
  return withMutationSubmission(assertCanSubmit, (onSubmissionStarted) => Effect.gen(function* () {
    const mutation = parseMutation(
      characterScriptMutationSchema, input, 'Workshop character script mutation is invalid',
    );
    const initialState = getCurrentCharacterRegexState(frame);
    if (
      !Object.is(initialState.characterId, mutation.target.sessionIndex)
      || initialState.avatar !== mutation.target.avatar
    ) {
      throwMutationConflict('Workshop character script mutation is incompatible', {
        origin: 'character-changed', checkpoint: 'script-admission',
      });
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
    const persistedBefore = yield* readPersistedCharacterForWrite(writes, write, frame, mutation.target.avatar);
    assertCharacterScriptTreesWritable(persistedBefore);
    const stored = readCharacterScriptTrees(persistedBefore);
    // Running scripts may have saved their own data, buttons or info since the
    // capture; any other change means the reviewed collection is stale.
    if (!sameCharacterScriptsIgnoringRuntimeState(stored, mutation.expectedRawTrees)) {
      throwMutationConflict('Workshop character script target changed', {
        origin: 'persisted-target-changed', checkpoint: 'script-persisted-read',
      });
    }
    const writeState = getCurrentCharacterRegexState(frame);
    if (
      !Object.is(writeState.characterId, mutation.target.sessionIndex)
      || writeState.avatar !== mutation.target.avatar
    ) {
      throwMutationConflict('Workshop character script mutation is incompatible', {
        origin: 'character-changed', checkpoint: 'script-pre-write',
      });
    }
    // A Helper save still in flight would later overwrite this write with the
    // collection it loaded, so the loaded card must equal persistence exactly.
    if (!samePersistedHostValue(readCharacterScriptTrees(writeState.character), stored)) {
      throwMutationConflict('Tavern Helper character scripts have unsaved changes', {
        origin: 'working-copy-diverged', checkpoint: 'script-pre-write', conflict: 'cache-diverged',
      });
    }
    const assertNoHelperSaveSince = admitCharacterWriteAgainstHelperSaves(frame, writeState, persistedBefore);
    // Stored items come from this write's own readback; the target reuses
    // each one JSON already writes exactly and copies the supplied scripts.
    // Frozen, it is the readback's reference whatever the payload's reader does.
    const supplied = new Set<unknown>(mutation.updates.flatMap(update => (
      update.mode === 'replace' ? [update.fields] : []
    )));
    const target = deepFreeze(applyCharacterScriptMutation(stored, mutation).map(item => (
      exactPersistedScriptItem(item, supplied.has(item))
    )));
    const targetReport = inspectTavernHelperScriptTreesV1(target)!;
    // Helper's setter parses every supplied item before replacing its store.
    // Only activation is refused when it cannot preserve a stored item; read
    // observations and operations on other Tavern collections stay available.
    if (!targetReport.activationSafe) {
      throw new WorkshopTavernHostError('target-scripts-not-writable',
        'Tavern Helper cannot activate the target without rejecting a stored script item');
    }
    if (sameHostValue(target, stored)) {
      // Still the task of the identity and unsaved-edit checks above.
      onSubmissionStarted();
      activateCharacterScripts(frame, target, targetReport);
      return;
    }
    // The form is reconciled after the write; without one, nothing is written.
    findCharacterEditor(frame.window);
    yield* hostCall(() => frame.mergeCharacterAttributes(
      mutation.target.avatar,
      { extensions: { tavern_helper: { scripts: target } } },
      { onSubmissionStarted },
    ));
    const persistedAfter = yield* readPersistedCharacterForWrite(writes, write, frame, mutation.target.avatar);
    const persisted = readCharacterScriptTrees(persistedAfter);
    if (!sameHostValue(persisted, target)) {
      throw unconfirmedWrite('script-persistence', 'SillyTavern character persistence was not confirmed');
    }
    // Helper's next save writes SillyTavern's loaded card, so it must hold the
    // confirmed collection before Helper's store does.
    yield* hostCall(() => getOneCharacter(mutation.target.avatar));
    // Before Helper's store receives the collection: a save from the
    // admitted card would replace the confirmed one with Helper's own.
    assertNoHelperSaveSince(persistedAfter);
    const loaded = getCurrentCharacterRegexState(frame);
    const changed = !Object.is(loaded.characterId, mutation.target.sessionIndex)
      || loaded.avatar !== mutation.target.avatar;
    if (changed || !sameHostValue(readCharacterScriptTrees(loaded.character), target)) {
      throw unconfirmedWrite(
        changed ? 'script-character-changed' : 'script-loaded',
        'SillyTavern did not load the confirmed character scripts',
        'character-scripts-unsynchronized',
      );
    }
    // The check above and this activation run in one task, so the store
    // that receives the collection belongs to the confirmed character.
    // A late durable write still changes the base of the next native form save.
    reconcileCharacterEditor(frame, loaded.character, writeState.character.chat);
    assertCanSubmit?.();
    activateCharacterScripts(frame, target, targetReport);
  }));
}

/** Hands the confirmed collection to Helper and confirms that Helper loaded it. */
function activateCharacterScripts(
  frame: TavernFrame,
  target: readonly unknown[],
  targetReport: NonNullable<ReturnType<typeof inspectTavernHelperScriptTreesV1>>,
): void {
  frame.replaceCharacterScriptTrees(cloneHostValue(frame.window, target));
  const active: unknown = frame.readScriptTrees('character');
  if (
    !Array.isArray(active)
    || !sameHostValue(inspectTavernHelperScriptTreesV1(active)!.trees, targetReport.trees)
  ) {
    throw unconfirmedWrite(
      'script-helper',
      'Tavern Helper did not load the confirmed character scripts',
      'character-scripts-unsynchronized',
    );
  }
}

function characterEditorSynchronizationError(hostPhase: WorkshopTavernEditorCheck, cause?: unknown): WorkshopTavernHostError {
  return Object.assign(new WorkshopTavernHostError(
    'character-response-invalid',
    'SillyTavern character editor state was not synchronized',
    cause === undefined ? undefined : { cause },
  ), { hostOperation: 'refreshCharacterEditor', hostPhase });
}

/**
 * SillyTavern's character form (`#form_create`). Its native save posts the
 * hidden card JSON (`#character_json_data`) as the base of the whole stored
 * card, extensions included, to the card `#avatar_url_pole` names while the
 * form edits one. `editedAvatar` is undefined while it creates a card.
 */
type CharacterEditor = Readonly<{ json: { value: string }; editedAvatar: string | undefined; selectedChat: unknown }>;

function findCharacterEditor(sourceWindow: Window): CharacterEditor {
  const visited = new Set<Window>();
  let candidate: Window | undefined = sourceWindow;
  while (candidate !== undefined && !visited.has(candidate)) {
    visited.add(candidate);
    try {
      const document = (candidate as Window & Record<string, unknown>).document;
      if (isRecord(document) && typeof document.querySelector === 'function') {
        const query = (selector: string): unknown => document.querySelector.call(document, selector);
        const form = query('#form_create');
        const json = query('#character_json_data');
        const avatar = query('#avatar_url_pole');
        const chat = query('#selected_chat_pole');
        if (
          isRecord(form) && typeof form.getAttribute === 'function'
          && isRecord(json) && typeof json.value === 'string'
          && isRecord(avatar) && typeof avatar.value === 'string'
        ) {
          return {
            json: json as { value: string },
            editedAvatar: form.getAttribute.call(form, 'actiontype') === 'editcharacter' ? avatar.value : undefined,
            selectedChat: isRecord(chat) ? chat.value : undefined,
          };
        }
      }
      const parentWindow: Window | undefined = (candidate as Window & { parent?: Window }).parent;
      candidate = parentWindow === candidate ? undefined : parentWindow;
    } catch {
      candidate = undefined;
    }
  }
  throw characterEditorSynchronizationError('editor-unavailable');
}

/**
 * Gives a form that edits the written card the confirmed card's JSON, as
 * selecting the card does, so a later native save keeps every extension the
 * write left in place: Helper's variables and other extensions included,
 * whatever the form held before. The visible fields, and the drafts typed
 * into them, are separate inputs and stay. A form that edits another card,
 * or creates one, is left alone; selecting this card fills it from the
 * refreshed card. Called in the task of the identity check that read
 * `character`, so the JSON is the card SillyTavern just loaded.
 */
function reconcileCharacterEditor(frame: TavernFrame, character: Record<string, unknown>, previousChat: unknown): void {
  const editor = findCharacterEditor(frame.window);
  if (editor.editedAvatar !== character.avatar) return;
  const json = character.json_data;
  if (typeof json !== 'string' || json === '') throw characterEditorSynchronizationError('card-json');
  // A dropped-in PNG can lack a stored chat. SillyTavern then invents a new
  // timestamped name on every GET. Keep the open chat in memory only while
  // the same card's form still selects it. Never replace a stored choice.
  if (typeof previousChat === 'string' && previousChat !== ''
    && previousChat === editor.selectedChat && previousChat !== character.chat) {
    let raw: unknown;
    try { raw = JSON.parse(json); }
    catch (error) { throw characterEditorSynchronizationError('card-json', error); }
    if (isRecord(raw) && raw.chat == null) character.chat = previousChat;
  }
  editor.json.value = json;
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

function distinctWorldbookEntries(changes: readonly { uid: number }[]): boolean {
  return new Set(changes.map(({ uid }) => uid)).size === changes.length;
}

const worldbookSwitches = z.array(worldbookSwitchSchema).refine(distinctWorldbookEntries);
const worldbookRewrites = z.array(worldbookSwitchSchema.extend({
  entry: z.custom<Readonly<Record<string, unknown>>>(isRecord).optional(),
})).refine(distinctWorldbookEntries);

/** Tavern Helper names each generate/generateRaw request with a nonempty string. */
function isHelperGenerationId(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** The only books the owner deletes or detaches: a valid name in the Workshop namespace. */
function requireWorkshopWorldbookName(name: unknown): string {
  if (typeof name !== 'string' || !isWorkshopWorldbookName(name)) {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  return workshopTavernWorldbookNameSchema.parse(name);
}

/** A subscription its consumer owns through the bridge's shipped `{ stop }` shape. */
function subscribeTavernEvent(
  timers: TimerPort,
  events: HostEventSource,
  listeners: Readonly<Record<string, HostEventListener>>,
): TavernEventSubscription {
  const subscription = createHostOperationScope({ operation: `${Object.keys(listeners).join(', ')} subscription`, timers });
  try {
    for (const [event, listener] of Object.entries(listeners)) subscribeHostEvent(subscription, events, event, listener);
  } catch (error) {
    // A later event that cannot be registered must not leave the earlier ones attached.
    subscription.end();
    throw error;
  }
  return Object.freeze({ stop: () => subscription.end() });
}

export type WorkshopTavernOwnerBridgeOptions = Readonly<{
  /** Runs the owner's Effects: its writes, waits and chat refresh. Defaults to the live runner. */
  runner?: EffectRunner;
  /**
   * @deprecated Pass `runner`. Builds the runner from these timers when no
   * runner is given, and remains the clock of the host-operations kernel the
   * owner drives, as tests' virtual timers are.
   */
  timers?: TimerPort;
  /** The bridge's lifetime: when it aborts, every owner write still running ends with its reason. */
  signal?: AbortSignal;
  /** Loads SillyTavern's evaluated `script.js` for its chat save state; tests pass a double. */
  loadSillyTavernScript?: SillyTavernScriptLoader;
}>;

type OwnerRead<T> = Effect.Effect<T, unknown>
  | ((track: ReturnType<typeof createReadTimings>['track']) => Effect.Effect<T, unknown>);

/** How the owner runs its writes, and the reads around them. */
type OwnerWrites = Readonly<{
  runner: EffectRunner;
  /**
   * Runs a write as one owner operation. Its reads, confirmation subscription
   * and timers end with it, however it ends; the write call itself never
   * receives a signal. Failures reach the caller, which owns reporting.
   */
  run<T>(operation: string, write: (scope: HostOperationScope) => Effect.Effect<T, unknown>): Effect.Effect<T, unknown>;
  /**
   * One owner read before or after a write, bounded by the host read deadline.
   * Its requests are aborted when the deadline expires or the write ends, so an
   * abandoned read starts no later stage.
   */
  read<T>(
    write: HostOperationScope,
    hostOperation: string,
    read: OwnerRead<T>,
    worldbookName?: string,
  ): Effect.Effect<T, unknown>;
}>;

/** A card the reset changes: what each part becomes, or null for a part it leaves alone. */
type GlobalResetCharacter = Readonly<{
  avatar: string;
  clearsPrimary: boolean;
  additional: readonly string[] | null;
  regexes: readonly unknown[] | null;
  scripts: readonly unknown[] | null;
}>;

type GlobalResetWorldbook = Readonly<{ name: string; raw: unknown }>;

type GlobalResetHostPlan = Readonly<{
  planHash: string;
  summary: WorkshopTavernGlobalResetSummaryV1;
  characters: readonly GlobalResetCharacter[];
  worldbooks: readonly GlobalResetWorldbook[];
  scriptIds: ReadonlySet<string>;
  /** What the preview could not read, which the reset adds its failed writes to. */
  tally: FailureTally;
}>;

function globalResetCharacterPrimary(input: unknown): string | null {
  const primary = isRecord(input) ? characterExtensions(input)?.world : undefined;
  return typeof primary === 'string' && isWorkshopWorldbookName(primary) ? primary : null;
}

function globalResetRawEntries(raw: unknown): readonly unknown[] {
  if (!isRecord(raw) || !isRecord(raw.entries)) return [];
  return Object.values(raw.entries);
}

function globalResetLedgerScriptIds(raw: unknown): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const entry of globalResetRawEntries(raw)) {
    if (!isRecord(entry) || !isRecord(entry.extra)) continue;
    const decoded = workshopTavernInstallationLedgerCodec.safeDecode(entry.extra[WORKSHOP_TAVERN_EXTRA_KEY]);
    if (!decoded.success) continue;
    for (const pkg of decoded.data.data.packages) {
      for (const item of pkg.entries) if (item.kind === 'script') ids.add(item.scriptId);
    }
  }
  return ids;
}

function globalResetRegexes(raw: readonly unknown[]): readonly unknown[] {
  return raw.filter((item) => !isRecord(item) || parseWorkshopManagedEntryMarkerV1(item.scriptName) === null);
}

function globalResetScripts(raw: readonly unknown[], scriptIds: ReadonlySet<string>): readonly unknown[] {
  return raw.filter((item) => !isRecord(item) || item.type !== 'script' || typeof item.id !== 'string' || !scriptIds.has(item.id));
}

function ownerWrites(runner: EffectRunner, timers: TimerPort, signal: AbortSignal | undefined): OwnerWrites {
  return Object.freeze({
    runner,
    run: <T>(operation: string, write: (scope: HostOperationScope) => Effect.Effect<T, unknown>) => Effect.acquireUseRelease(
      Effect.sync(() => createHostOperationScope({ operation, timers, ...(signal === undefined ? {} : { signal }) })),
      write,
      (scope) => Effect.sync(() => { scope.end(); }),
    ),
    read: <T>(write: HostOperationScope, hostOperation: string, read: OwnerRead<T>, worldbookName?: string) => (
      hostCall(() => {
        const deadline = { hostOperation, ...(worldbookName === undefined ? {} : { worldbookName }) };
        if (typeof read !== 'function') return withHostReadDeadline(write, deadline, kernelTask(runner, read));
        const { track, describeWorkshopReads } = createReadTimings(write.timers);
        return withHostReadDeadline(write, { ...deadline, describeRequests: describeWorkshopReads }, kernelTask(runner, read(track)));
      })
    ),
  });
}

/** Bounds the host reads of a whole library, as SillyTavern's own character loads go. */
const GLOBAL_RESET_READ_CONCURRENCY = 4;

const prepareGlobalReset = Effect.fn('tavern.prepare-global-reset')(function* (
  frame: TavernFrame,
  readSettings: PersistedSettingsReader,
): Effect.fn.Return<GlobalResetHostPlan, unknown> {
  const settings = yield* readSettings();
  const { rows } = settings;
  const store = createPersistedWorldbookStore(frame, () => Effect.succeed(settings));
  const names = (yield* store.listNames()).filter(isWorkshopWorldbookName);
  const roster = yield* hostCall(() => frame.fetchCharacters());
  // An unreadable roster is not an empty one: the reset would leave every card behind.
  if (!Array.isArray(roster)) {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character list is invalid');
  }
  // A complete roster row is the stored card; the others need an addressed read.
  const cards = new Map<string, Effect.Effect<unknown, unknown>>();
  const addCard = (avatar: string, row?: Readonly<Record<string, unknown>>) => {
    if (cards.has(avatar) || !workshopTavernCharacterIdSchema.safeParse(avatar).success) return;
    cards.set(avatar, row !== undefined && isCompleteRosterCard(row)
      ? Effect.succeed(row)
      : hostCall(() => frame.fetchCharacter(avatar)));
  };
  for (const row of roster) {
    if (isRecord(row) && typeof row.avatar === 'string') addCard(row.avatar, row);
  }
  for (const row of rows) {
    if (isRecord(row) && typeof row.name === 'string') addCard(`${row.name}.png`);
  }
  const tally = createFailureTally();
  let unrecognized = 0;
  let failures = 0;
  // The cards' scripts are recognized by the Ledgers, so the books are read first.
  const worldbooks: GlobalResetWorldbook[] = [];
  const scriptIds = new Set<string>();
  const books = yield* Effect.forEach(names, (name) => Effect.result(store.read(name)), {
    concurrency: GLOBAL_RESET_READ_CONCURRENCY,
  });
  for (const [index, name] of names.entries()) {
    const raw = books[index]!;
    if (Result.isFailure(raw)) {
      unrecognized += 1;
      tally.add('worldbook-read', raw.failure);
      continue;
    }
    worldbooks.push({ name, raw: raw.success });
    for (const id of globalResetLedgerScriptIds(raw.success)) scriptIds.add(id);
  }
  const characters: GlobalResetCharacter[] = [];
  const confirmedCharacters: unknown[] = [];
  let regexes = 0;
  let scripts = 0;
  let retained = 0;
  const reads = yield* Effect.forEach(cards, ([avatar, read]) => read.pipe(
    Effect.result, Effect.map((card) => [avatar, card] as const),
  ), { concurrency: GLOBAL_RESET_READ_CONCURRENCY });
  for (const [avatar, card] of reads) {
    if (Result.isFailure(card)) {
      failures += 1;
      tally.add('character-read', card.failure);
      continue;
    }
    try {
      const primary = globalResetCharacterPrimary(card.success);
      const additional = additionalBindingsFromRows(rows, avatar);
      const rawRegexes = readCharacterRegexesFromPayload(card.success);
      let rawScripts: readonly unknown[] | null = null;
      try {
        rawScripts = readCharacterScriptTrees(card.success);
      } catch (error) {
        unrecognized += 1;
        tally.add('character-scripts-read', error);
      }
      const keptAdditional = additional.filter((name) => !isWorkshopWorldbookName(name));
      const keptRegexes = globalResetRegexes(rawRegexes);
      const keptScripts = rawScripts === null ? null : globalResetScripts(rawScripts, scriptIds);
      const removedRegexes = rawRegexes.length - keptRegexes.length;
      const removedScripts = (rawScripts?.length ?? 0) - (keptScripts?.length ?? 0);
      regexes += removedRegexes;
      scripts += removedScripts;
      retained += keptScripts?.length ?? 0;
      if (primary === null && keptAdditional.length === additional.length && removedRegexes === 0 && removedScripts === 0) continue;
      characters.push({
        avatar,
        clearsPrimary: primary !== null,
        additional: keptAdditional.length === additional.length ? null : keptAdditional,
        regexes: removedRegexes === 0 ? null : keptRegexes,
        scripts: removedScripts === 0 ? null : keptScripts,
      });
      confirmedCharacters.push({
        avatar, primary, additional, regexes: rawRegexes,
        // A running script saving its own data is not a change to what the user confirmed.
        scripts: rawScripts?.map(omitTavernHelperScriptRuntimeStateV1) ?? null,
      });
    } catch (error) {
      failures += 1;
      tally.add('character-read', error);
    }
  }
  const summary = {
    characters: Math.min(cards.size, WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards),
    worldbooks: Math.min(worldbooks.length, WORKSHOP_TAVERN_READ_LIMITS.worldbookNames),
    regexes: Math.min(regexes, WORKSHOP_TAVERN_READ_LIMITS.entries),
    scripts: Math.min(scripts, WORKSHOP_TAVERN_READ_LIMITS.entries),
    unrecognized: Math.min(unrecognized, WORKSHOP_TAVERN_READ_LIMITS.entries),
    retained: Math.min(retained, WORKSHOP_TAVERN_READ_LIMITS.entries),
    failures: Math.min(failures, WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards),
  } satisfies WorkshopTavernGlobalResetSummaryV1;
  const planHash = digestSha256HexSync(encodeCanonicalJsonBytes({
    characters: confirmedCharacters,
    worldbooks: worldbooks.map(({ name, raw }) => [name, raw]),
  }));
  if (tally.first() !== undefined) console.warn('[DaoYuan Workshop] The global reset cannot read every object.', tally.rows());
  return Object.freeze({ planHash, summary, characters, worldbooks, scriptIds, tally });
}, thrownAsFailure);

const applyGlobalReset = Effect.fn('tavern.apply-global-reset')(function* (
  writes: OwnerWrites,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  readSettings: PersistedSettingsReader,
  saves: ReturnType<TavernFrame['observeNativeSaves']>,
  plan: GlobalResetHostPlan,
  expectedPlanHash: string,
  assertCanSubmit?: () => void,
): Effect.fn.Return<void, unknown> {
  if (plan.planHash !== expectedPlanHash) {
    throwMutationConflict('Global Reset plan changed', { origin: 'plan-changed', checkpoint: 'global-reset-admission' });
  }
  const { tally } = plan;
  let failures = plan.summary.failures;
  // An object is left behind because an earlier step failed, so that step is the cause.
  const incomplete = (message: string) => Object.assign(
    new WorkshopTavernHostError('readback-mismatch', message, { cause: tally.first() }),
    { failedSteps: tally.rows() },
  );
  for (const { avatar, clearsPrimary, additional, regexes, scripts } of plan.characters) {
    const result = yield* Effect.result(writes.run('global character reset', (write) => Effect.gen(function* () {
      if (clearsPrimary || regexes !== null || scripts !== null) {
        yield* writes.read(write, 'globalCharacterMerge', hostCall(() => frame.mergeCharacterAttributes(avatar, {
          extensions: {
            ...(clearsPrimary ? { world: null } : {}),
            ...(regexes === null ? {} : { regex_scripts: regexes }),
            ...(scripts === null ? {} : { tavern_helper: { scripts } }),
          },
        }, { onSubmissionStarted: assertCanSubmit })));
      }
      if (additional !== null) {
        const bindings = yield* writes.read(write, 'globalCharacterBindings', hostCall(() => frame.loadCharacterBindings()));
        const setter = bindings.nativeSetter();
        if (!setter) {
          throw new WorkshopTavernHostError('host-capability-unavailable', 'SillyTavern cannot save character Worldbook bindings');
        }
        assertCanSubmit?.();
        yield* hostCall(() => setter.set(workshopTavernCharacterLinkKey(avatar), additional));
      }
    }).pipe(thrownAsFailure)));
    if (Result.isFailure(result)) {
      failures += 1;
      tally.add('character-write', result.failure);
    }
  }
  for (const book of plan.worldbooks) {
    const result = yield* Effect.result(deleteWorkshopWorldbook(writes, frame, saves, store, book.name, book.raw, assertCanSubmit));
    if (Result.isFailure(result)) {
      failures += 1;
      tally.add('worldbook-delete', result.failure);
    }
  }
  const afterSettings = yield* readSettings();
  const { rows: afterRows } = afterSettings;
  const afterCards = yield* Effect.forEach(plan.characters, ({ avatar }) => hostCall(() => frame.fetchCharacter(avatar)), {
    concurrency: GLOBAL_RESET_READ_CONCURRENCY,
  });
  for (const [index, character] of plan.characters.entries()) {
    const after = afterCards[index];
    if (globalResetCharacterPrimary(after) !== null) throw incomplete('Global Reset left a primary Workshop binding');
    const afterRegexes = readCharacterRegexesFromPayload(after);
    if (globalResetRegexes(afterRegexes).length !== afterRegexes.length) {
      throw incomplete('Global Reset left a Workshop Regex');
    }
    // Script trees the preview could not read were left as they are.
    if (character.scripts !== null) {
      const afterScripts = readCharacterScriptTrees(after);
      if (globalResetScripts(afterScripts, plan.scriptIds).length !== afterScripts.length) {
        throw incomplete('Global Reset left a Workshop Script');
      }
    }
    if (additionalBindingsFromRows(afterRows, character.avatar)
      .some(isWorkshopWorldbookName)) {
      throw incomplete('Global Reset left a Workshop character binding');
    }
  }
  const remaining = (yield* createPersistedWorldbookStore(frame, () => Effect.succeed(afterSettings)).listNames())
    .filter(isWorkshopWorldbookName);
  if (remaining.length > 0 || failures > 0) {
    throw incomplete(`Global Workshop Reset left unhandled objects (${remaining.length} books, ${failures} failures)`);
  }
}, thrownAsFailure);

/** Fails with what `raise` throws: the host-operation errors keep their throwing constructors. */
function failWith(raise: () => never): Effect.Effect<never, unknown> {
  return Effect.try({ try: raise, catch: (error) => error });
}

/** What a step fails with before anything was submitted: its mutation conflict, or anything else as not submitted. */
function notSubmitted(cause: unknown): Effect.Effect<never, unknown> {
  return isMutationConflict(cause) ? Effect.fail(cause) : failWith(() => throwMutationNotSubmitted(cause));
}

/** A write's preparation, which submits nothing. */
function beforeSubmission<T>(preparation: Effect.Effect<T, unknown>): Effect.Effect<T, unknown> {
  return preparation.pipe(thrownAsFailure, Effect.catch(notSubmitted));
}

/**
 * Record submission at the host call, after checking that the action is still
 * current. A failure before submission, a thrown one included, is wrapped as
 * not submitted unless it is a mutation conflict.
 */
function withMutationSubmission<T>(
  assertCanSubmit: (() => void) | undefined,
  operation: (onSubmissionStarted: () => void) => Effect.Effect<T, unknown>,
): Effect.Effect<T, unknown> {
  return Effect.suspend(() => {
    let submitted = false;
    return operation(() => {
      assertCanSubmit?.();
      submitted = true;
    }).pipe(
      thrownAsFailure,
      Effect.catch((cause) => (submitted ? Effect.fail(cause) : notSubmitted(cause))),
    );
  }).pipe(thrownAsFailure);
}

/**
 * Rereads a Worldbook whose settings index entry this operation already proved.
 * SillyTavern answers a missing file with `{ entries: {} }`, so content equal
 * to any other value also proves that the file still exists; only a
 * comparison with that placeholder reloads the settings index.
 */
function rereadWorkshopWorldbook(
  writes: OwnerWrites,
  write: HostOperationScope,
  store: PersistedWorldbookStore,
  worldbookName: string,
  expected: unknown,
): Effect.Effect<unknown, unknown> {
  if (!sameHostValue(expected, { entries: {} })) {
    return writes.read(write, 'readWorkshopWorldbook',
      track => track('worldbook', onResponse => store.read(worldbookName, onResponse)), worldbookName);
  }
  return readWorldbookBeforeWrite(writes, write, store, worldbookName).pipe(
    Effect.map((state) => (state.status === 'present' ? state.raw : undefined)),
  );
}

// The native cache is shared across cards and bridges on the same page.
// Keep only the latest compact comparison pair for each surviving book.
const acknowledgedWorldbookWrites = new WeakMap<Window, Map<string, AcknowledgedWorldbookWrite>>();

/**
 * Detach a mutable host object before any asynchronous work or in-place
 * native edit. JSON and a parsed baseline of captured JSON are already
 * immutable and stay as they are.
 */
function snapshotWorldbookPrecondition(expectedRaw: unknown): unknown {
  if (!isRecord(expectedRaw) || isParsedWorldbookBaseline(expectedRaw)) return expectedRaw;
  try {
    const json = JSON.stringify(expectedRaw);
    if (json !== undefined) return json;
  } catch (cause) {
    throwMutationNotSubmitted(cause);
  }
  throwMutationNotSubmitted(new TypeError('Workshop Worldbook precondition is invalid'));
}

/** Detach both revisions before yielding. Native SHA-256 runs outside the synchronous submission guard. */
const worldbookHistory = Effect.fn('tavern.worldbook-history')(function* (precondition: unknown, data: unknown) {
  const texts = new Map<string, number>();
  const identify = (text: string) => {
    if (!texts.has(text)) texts.set(text, texts.size);
    return String(texts.get(text));
  };
  const baseline = isParsedWorldbookBaseline(precondition) ? precondition.book
    : typeof precondition === 'string' ? JSON.parse(precondition) as unknown : { entries: {} };
  const replaced = worldbookHistoryJson(baseline, identify);
  const written = worldbookHistoryJson(data, identify);
  if (!texts.size) return { replaced, written };

  const digests = yield* Effect.forEach(texts.keys(), text =>
    hostCall(() => digestSha256Hex(worldbookBodyBytes(text))), { concurrency: 2 });
  function resolve(json: string): string {
    return JSON.stringify(JSON.parse(json, (key, value: unknown) =>
      key === 'content' && typeof value === 'string' && !value.startsWith('=')
        ? value[0] + digests[Number(value.slice(1))]!
        : value));
  }
  return { replaced: resolve(replaced), written: resolve(written) };
}, thrownAsFailure);

function createCachedWorldbookChecker(
  ownerWindow: Window,
  name: string,
  expectedRaw: unknown,
): (cached: unknown) => WorkshopTavernRecordedCacheConflictEvidenceV1 | null {
  const baseline = expectedRaw ?? { entries: {} };
  // A late native read can cache the revision this page's last acknowledged write replaced.
  const readSuperseded = () => acknowledgedWorldbookWrites.get(ownerWindow)?.get(name);
  return (cached) => compareWorldbookWorkingCopy(cached, baseline, readSuperseded);
}

/**
 * Read-only preflight check of SillyTavern's active `worldInfoCache` against
 * the durable preflight document, using the same comparator and page-local
 * superseded-read tolerance as `saveWorkshopWorldbook`.
 */
function checkWorkshopWorldbookCache(
  frame: TavernFrame,
  worldbookName: unknown,
  expectedRaw: unknown,
  options?: unknown,
): Effect.Effect<void, unknown> {
  return Effect.suspend(() => {
    if (typeof worldbookName !== 'string') {
      throw new TypeError('Workshop Worldbook name is invalid');
    }
    if (expectedRaw !== null && typeof expectedRaw !== 'string' && !isRecord(expectedRaw)) {
      throw new TypeError('Workshop Worldbook precondition is invalid');
    }
    workshopTavernWorldbookNameSchema.parse(worldbookName);
    const signal = readOptionalSignal(options);
    const ifAvailable = isRecord(options) && options.ifAvailable === true;
    if (ifAvailable && !frame.has('loadWorldInfo')) return Effect.void;
    const checkCached = createCachedWorldbookChecker(frame.ownerWindow, worldbookName, expectedRaw);
    return hostCall(() => frame.checkWorldbookCache(worldbookName, checkCached, signal));
  }).pipe(thrownAsFailure);
}

/**
 * The native write stays pending until persistence settles. The controller owns
 * the user-visible deadline and retains its writer across a timeout. Historical
 * bridge callers also require an independent comparison with the stored file.
 */
const saveWorkshopWorldbook = Effect.fn('tavern.save-worldbook')(function* (
  writes: OwnerWrites,
  write: HostOperationScope,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  target: Readonly<{
    name: string;
    data: Readonly<Record<string, unknown>>;
    expectedRaw: unknown;
    verifyPersistence?: boolean;
    assertCanSubmit?: () => void;
  }>,
) {
  const { name, data, expectedRaw } = target;
  // Historical callers can pass the very object the native save updates in place;
  // detach it into an immutable JSON snapshot before submission so live edits cannot alias it.
  const precondition = snapshotWorldbookPrecondition(expectedRaw);
  const checkCached = createCachedWorldbookChecker(frame.ownerWindow, name, precondition);
  // Unrepresentable history never authorizes a superseded cache. A failed
  // history projection must not change the outcome of a native write.
  const history = yield* Effect.option(worldbookHistory(precondition, data));
  yield* withMutationSubmission(target.assertCanSubmit, (onSubmissionStarted) => hostCall(() => frame.saveWorldbook(name, data, {
    checkCached,
    onSubmissionStarted,
    scope: write,
  })));
  if (history._tag === 'Some') {
    const acknowledged = acknowledgedWorldbookWrites.get(frame.ownerWindow) ?? new Map<string, AcknowledgedWorldbookWrite>();
    acknowledged.set(name, history.value);
    acknowledgedWorldbookWrites.set(frame.ownerWindow, acknowledged);
  } else {
    acknowledgedWorldbookWrites.get(frame.ownerWindow)?.delete(name);
  }
  if (target.verifyPersistence) {
    const persisted = yield* rereadWorkshopWorldbook(writes, write, store, name, data);
    if (!sameHostValue(persisted, data)) {
      throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern Worldbook persistence mismatch');
    }
  }
}, thrownAsFailure);

/**
 * The fresh index and body read before a Worldbook write. It is bounded by
 * the host read deadline and aborted when it expires, so a late settings
 * response starts no body request. Nothing has been submitted when it fails,
 * so the failure is reported before submission.
 */
function readWorldbookBeforeWrite(
  writes: OwnerWrites,
  write: HostOperationScope,
  store: PersistedWorldbookStore,
  worldbookName: string,
): Effect.Effect<WorkshopWorldbookState, unknown> {
  return writes.read(
    write,
    'readWorkshopWorldbookSnapshot',
    track => readWorkshopWorldbookState({
      listNames: () => track('settings', onResponse => store.listNames(onResponse)),
      read: name => track('worldbook', onResponse => store.read(name, onResponse)),
    }, worldbookName),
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
  let captured: unknown;
  try {
    captured = JSON.parse(expected);
  } catch {
    return false;
  }
  try {
    return canonicalJsonEquals(raw, captured);
  } catch {
    // Native objects can contain undefined and NaN until Tavern persists them.
    return samePersistedHostValue(raw, captured);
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
  writes: OwnerWrites,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  applyPreflightCaptured = false,
) {
  const writeWorldbook = Effect.fn('tavern.write-worldbook')(function* (
    worldbookName: unknown,
    targetEntries: unknown,
    options: unknown,
    expectedRaw: unknown,
    assertCanSubmit?: () => void,
  ) {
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
    const precondition = snapshotWorldbookPrecondition(expectedRaw);
    return yield* writes.run('managed worldbook write', (write) => Effect.gen(function* () {
      const target = yield* Effect.gen(function* () {
        if (precondition === null) {
          // Native creation refuses names that differ only by case or accents,
          // including on filesystems that would address the same file.
          const names = yield* writes.read(write, 'readWorkshopWorldbookSnapshot',
            track => track('settings', onResponse => store.listNames(onResponse)), worldbookName);
          const nameKey = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase();
          const key = nameKey(worldbookName);
          if (names.some((name) => nameKey(name) === key)) {
            throwMutationConflict('Workshop Worldbook name already exists', {
              origin: 'target-exists', checkpoint: 'worldbook-create', conflict: 'target-exists',
            });
          }
        } else if (!applyPreflightCaptured) {
          const state = yield* readWorldbookBeforeWrite(writes, write, store, worldbookName);
          if (state.status !== 'present' || !matchesExpectedWorldbookRaw(state.raw, precondition)) {
            throwMutationConflict('Workshop Worldbook target changed', {
              origin: 'persisted-target-changed', checkpoint: 'worldbook-persisted-read',
            });
          }
        }
        // One parse of the precondition serves the target, the history and
        // a conflicting cache.
        const book: unknown = typeof precondition === 'string' ? JSON.parse(precondition) : precondition;
        const data = materializeManagedWorldbookRaw(targetEntries, book);
        return {
          data,
          expectedRaw: typeof precondition === 'string' ? capturedWorldbookBaseline(precondition, book) : precondition,
        };
      }).pipe(beforeSubmission);
      yield* saveWorkshopWorldbook(writes, write, frame, store, {
        name: worldbookName,
        data: target.data,
        expectedRaw: target.expectedRaw,
        verifyPersistence: !applyPreflightCaptured,
        assertCanSubmit,
      });
      // Apply binds the new book next. Its list check already reloads missing
      // names, so starting a second full settings download here races it.
      if (precondition === null && frame.has('updateWorldInfoList')
        && (!applyPreflightCaptured || !frame.has('getWorldbookNames'))) {
        yield* Effect.forkDetach(hostCall(() => frame.reloadWorldbookNames()).pipe(
          // Standalone creation and hosts without a list reader still refresh
          // best-effort. A reload failure cannot undo the committed file.
          Effect.ignore,
        ), { startImmediately: true });
      }
      frame.requestWorldbookEditorReload(worldbookName);
      return precondition === null;
    }));
  }, thrownAsFailure);
  return (
    worldbookName: unknown,
    targetEntries: unknown,
    options: unknown,
    expectedRaw: unknown,
    assertCanSubmit?: () => void,
  ): Promise<boolean> => runPromise(
    writeWorldbook(worldbookName, targetEntries, options, expectedRaw, assertCanSubmit),
    { runner: writes.runner },
  );
}

/**
 * Tavern Helper's `setCurrentCharLorebooks` refuses the whole target when
 * SillyTavern's list lacks any of its books, after the caller has counted the
 * write as submitted, so its refusal would leave the binding's outcome
 * unknown. The same list, read as the setter is called, refuses it before
 * submission instead. A card can keep a link to a book deleted outside
 * SillyTavern's editor, which does not prune `charLore`; that link is the
 * user's, so it is neither dropped nor rebound, and nothing is written until
 * the user removes it or the book returns (#1196).
 */
function assertTargetWorldbooksListed(frame: TavernFrame, target: readonly string[]): void {
  if (!frame.has('getWorldbookNames')) return;
  const listed: unknown = frame.readWorldbookNames();
  if (!Array.isArray(listed) || listsAllWorldbooks(listed, target)) return;
  throw new WorkshopTavernHostError('worldbook-missing', 'SillyTavern does not list a Worldbook the character binding names');
}

function listsAllWorldbooks(listed: readonly unknown[], names: readonly string[]): boolean {
  if (names.length < 2) return names.length === 0 || listed.includes(names[0]);
  const known = new Set(listed);
  return names.every((name) => known.has(name));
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
 * is still unlisted is refused at submission. Nothing has been submitted
 * when a reload fails.
 */
const reloadUnlistedWorldbookNames = Effect.fn('tavern.reload-worldbook-names')(function* (
  writes: OwnerWrites,
  write: HostOperationScope,
  frame: TavernFrame,
  worldbookNames: readonly string[],
) {
  if (!frame.has('getWorldbookNames')) return;
  for (let reloads = 0; reloads < WORLDBOOK_LIST_RELOADS; reloads += 1) {
    const listed: unknown = frame.readWorldbookNames();
    if (!Array.isArray(listed) || listsAllWorldbooks(listed, worldbookNames)) return;
    if (!frame.has('updateWorldInfoList')) return;
    yield* writes.read(write, 'updateWorldInfoList', hostCall(() => frame.reloadWorldbookNames()));
  }
}, thrownAsFailure);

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
const deleteWorkshopWorldbook = Effect.fn('tavern.delete-worldbook')(function* (
  writes: OwnerWrites,
  frame: TavernFrame,
  saves: ReturnType<TavernFrame['observeNativeSaves']>,
  store: PersistedWorldbookStore,
  name: unknown,
  expectedRaw: unknown,
  assertCanSubmit?: () => void,
) {
  const worldbookName = requireWorkshopWorldbookName(name);
  if (typeof expectedRaw !== 'string' && !isRecord(expectedRaw)) {
    throw new TypeError('Workshop Worldbook precondition is invalid');
  }
  const precondition = snapshotWorldbookPrecondition(expectedRaw);
  yield* writes.run('managed worldbook deletion', (write) => Effect.gen(function* () {
    let retired: { restore(): void } | undefined;
    const readExpected = Effect.gen(function* () {
      const state = yield* readWorldbookBeforeWrite(writes, write, store, worldbookName);
      if (state.status !== 'present' || !matchesExpectedWorldbookRaw(state.raw, precondition)) {
        throwMutationConflict('Workshop Worldbook target changed', {
          origin: 'persisted-target-changed', checkpoint: 'worldbook-persisted-read',
        });
      }
      return state.raw;
    });
    const deleted = yield* withMutationSubmission(assertCanSubmit, (onSubmissionStarted) => Effect.gen(function* () {
      yield* reloadUnlistedWorldbookNames(writes, write, frame, [worldbookName]);
      const native = yield* writes.read(
        write, 'checkWorldbookCache', hostCall(() => frame.loadWorldbookDeletion(worldbookName)), worldbookName,
      );
      if (native.flush) {
        // Tauri 2.3 can already be saving this book. Drain its native queue
        // only after checking the disk revision and the actual data it would flush.
        saves.assertWorldbookIdle(worldbookName);
        const before = yield* readExpected;
        native.check(cached => compareWorldbookWorkingCopy(cached, before));
        yield* writes.read(write, 'flushWorldInfoSaves', hostCall(native.flush), worldbookName);
      }
      const raw = yield* readExpected;
      const checkCached = createCachedWorldbookChecker(frame.ownerWindow, worldbookName, raw);
      return yield* hostCall(() => frame.deleteWorldbook(worldbookName, { onSubmissionStarted: () => {
        native.check(checkCached);
        if (!native.serialized) saves.assertWorldbookIdle(worldbookName);
        onSubmissionStarted();
        // A stock save queued before this deletion holds the cached object;
        // it can no longer recreate the book.
        retired = native.retire?.();
      } }));
    })).pipe(
      // Only a deletion SillyTavern acknowledged keeps the cached object
      // retired; otherwise the book may remain and its editor must save it.
      Effect.onExit((exit) => Effect.sync(() => {
        if (!Exit.isSuccess(exit) || exit.value !== true) retired?.restore();
      })),
    );
    if (deleted !== true) {
      throw new WorkshopTavernHostError('host-response-invalid', 'SillyTavern Worldbook deletion was not confirmed');
    }
    acknowledgedWorldbookWrites.get(frame.ownerWindow)?.delete(worldbookName);
    const after = yield* readWorldbookBeforeWrite(writes, write, store, worldbookName);
    if (after.status !== 'absent') {
      throw new WorkshopTavernHostError('readback-mismatch', 'SillyTavern Worldbook deletion was not confirmed');
    }
  }).pipe(thrownAsFailure));
}, thrownAsFailure);

/**
 * Removes only the Binding control entries from a Workshop book. The fresh
 * raw book must still be `expectedRaw` (the capture's `rawFingerprint`); the
 * save keeps every other stored entry and field exactly as read, so the
 * Ledger, user entries and unmodelled fields survive. Maintenance's final inspection compares the resulting persisted book.
 */
const detachWorkshopWorldbookBinding = Effect.fn('tavern.detach-worldbook-binding')(function* (
  writes: OwnerWrites,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  name: unknown,
  expectedRaw: unknown,
  assertCanSubmit?: () => void,
) {
  const worldbookName = requireWorkshopWorldbookName(name);
  if (typeof expectedRaw !== 'string') {
    throw new TypeError('Workshop Worldbook precondition is invalid');
  }
  yield* writes.run('managed worldbook detach', (write) => Effect.gen(function* () {
    const targetData = yield* Effect.gen(function* () {
      const state = yield* readWorldbookBeforeWrite(writes, write, store, worldbookName);
      if (
        state.status !== 'present'
        || !matchesExpectedWorldbookRaw(state.raw, expectedRaw)
        || !isRecord(state.raw)
        || !isRecord(state.raw.entries)
      ) {
        throwMutationConflict('Workshop Worldbook target changed', {
          origin: 'persisted-target-changed', checkpoint: 'worldbook-persisted-read',
        });
      }
      return withoutBindingEntries({ ...state.raw, entries: state.raw.entries });
    }).pipe(beforeSubmission);
    yield* saveWorkshopWorldbook(writes, write, frame, store, {
      name: worldbookName, data: targetData, expectedRaw, assertCanSubmit,
    });
  }));
  // Editor refresh is best-effort UI work after the native save finishes.
  frame.requestWorldbookEditorReload(worldbookName);
}, thrownAsFailure);

function toPersistedJsonValue(value: unknown, message: string): unknown {
  try {
    return JSON.parse(JSON.stringify(value)) as unknown;
  } catch (error) {
    throw new TypeError(message, { cause: error });
  }
}

function readPersistedCharacterForWrite(
  writes: OwnerWrites,
  write: HostOperationScope,
  frame: TavernFrame,
  avatar: string,
): Effect.Effect<unknown, unknown> {
  return writes.read(
    write,
    'readPersistedCharacter',
    track => track('character', onResponse => hostCall(signal => frame.fetchCharacter(avatar, { signal, onResponse }))),
  );
}

/**
 * The stored Regex collection with a mutation applied, or a conflict when an
 * addressed item is missing, duplicated or no longer the expected value. One
 * pass indexes the collection; order and items without an ID stay as stored.
 * Unchanged items are the stored values themselves; each written item is
 * normalized through JSON on its own, so one changed rule does not carry the
 * rest of the collection through another round trip.
 */
function applyCharacterRegexMutation(
  stored: readonly unknown[],
  mutation: CharacterRegexMutation,
): readonly unknown[] {
  const incompatible = (): never => throwMutationConflict('Workshop character Regex mutation is incompatible', {
    origin: 'mutation-incompatible', checkpoint: 'regex-mutation',
  });
  const positions = new Map<unknown, number | null>();
  stored.forEach((raw, index) => {
    if (isRecord(raw)) positions.set(raw.id, positions.has(raw.id) ? null : index);
  });
  const positionOf = (id: string): number | undefined => {
    const index = positions.get(id);
    return index === null ? incompatible() : index;
  };
  const next: unknown[] = [...stored];
  const removed = new Set<number>();
  for (const removal of mutation.removals) {
    const index = positionOf(removal.id);
    const existing = index === undefined ? undefined : stored[index] as Record<string, unknown>;
    if (
      existing === undefined
      || existing.scriptName !== removal.scriptName
      || !samePersistedHostValue(existing, removal.expected)
    ) {
      incompatible();
    }
    removed.add(index!);
  }
  const appended: unknown[] = [];
  const written = new Set<unknown>();
  for (const update of mutation.updates) {
    const index = positionOf(update.id);
    const existing = index === undefined ? undefined : stored[index] as Record<string, unknown>;
    if (update.expected === null) {
      if (existing !== undefined) {
        throwMutationConflict('Workshop character Regex mutation is incompatible', {
          origin: 'target-exists', checkpoint: 'regex-mutation', conflict: 'target-exists',
        });
      }
    } else if (
      existing === undefined
      || existing.scriptName !== update.expectedScriptName
      || !samePersistedHostValue(existing, update.expected)
    ) {
      incompatible();
    }
    if (update.mode === 'merge' && existing === undefined) incompatible();
    const replacement = {
      ...(update.mode === 'merge' ? existing : undefined),
      ...update.fields,
      id: update.id,
      scriptName: update.scriptName,
    };
    written.add(replacement);
    if (index === undefined) appended.push(replacement);
    else next[index] = replacement;
  }
  const result = [...next.filter((_, index) => !removed.has(index)), ...appended];

  const ordered = new Set<unknown>(mutation.managedOrderIds);
  const byId = new Map<unknown, unknown>();
  for (const raw of result) {
    if (isRecord(raw) && ordered.has(raw.id)) byId.set(raw.id, raw);
  }
  if (byId.size !== ordered.size) incompatible();
  let orderIndex = 0;
  return result.map((raw) => {
    if (!isRecord(raw) || !ordered.has(raw.id)) return raw;
    const id = mutation.managedOrderIds[orderIndex++];
    return id === undefined ? incompatible() : byId.get(id);
  }).map(raw => (written.has(raw) ? toPersistedJsonValue(raw, 'SillyTavern character Regex data is incompatible') : raw));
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
  frame.observeNativeSaves().assertCharacterIdle?.(avatar);
  if (helperSavesCurrentCard(frame, character, avatar) === false) return () => undefined;
  if (!loadedHelperSettingsMatch(character, persistedBefore)) {
    throwMutationConflict('Tavern Helper has not saved its character settings yet', {
      origin: 'working-copy-diverged', checkpoint: 'helper-save-fence', conflict: 'cache-diverged',
    });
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

function otherCharacterRows(rows: readonly unknown[], characterId: string): readonly unknown[] {
  const name = workshopTavernCharacterLinkKey(characterId);
  return rows.filter(row => !isRecord(row) || row.name !== name);
}

/**
 * The only writer of the current character's scoped Regexes. The collection
 * is persisted, read back and loaded into SillyTavern's character memory, and
 * a form editing the card takes the confirmed card, so a later native form
 * save keeps it. Re-rendering the chat with the new Regexes is the
 * controller's, once the whole apply is verified and recorded.
 */
function mutateWorkshopCharacterRegexes(
  writes: OwnerWrites,
  write: HostOperationScope,
  frame: TavernFrame,
  input: unknown,
  getOneCharacter: WorkshopTavernCharacterRefresh,
  assertCanSubmit?: () => void,
): Effect.Effect<void, unknown> {
  return withMutationSubmission(assertCanSubmit, (onSubmissionStarted) => Effect.gen(function* () {
    const mutation = parseMutation(
      characterRegexMutationSchema, input, 'Workshop character Regex mutation is invalid',
    );
    const isTargetCharacter = (state: ReturnType<typeof getCurrentCharacterRegexState>) => (
      Object.is(state.characterId, mutation.target.sessionIndex) && state.avatar === mutation.target.avatar
    );
    const loadsRegexes = (state: ReturnType<typeof getCurrentCharacterRegexState>, regexes: readonly unknown[]) => (
      samePersistedHostValue(withoutHostAssignedRegexIds(state.regexes, regexes), regexes)
    );
    const sessionMatches = (state: ReturnType<typeof getCurrentCharacterRegexState>, regexes = mutation.expectedRawRegexes) => (
      isTargetCharacter(state) && loadsRegexes(state, regexes)
    );
    // The current card, then its loaded Regexes, against the reviewed collection.
    const assertSessionMatches = (
      state: ReturnType<typeof getCurrentCharacterRegexState>,
      checkpoint: 'regex-admission' | 'regex-pre-write',
    ) => {
      if (!isTargetCharacter(state)) {
        throwMutationConflict('Workshop character Regex mutation is incompatible', { origin: 'character-changed', checkpoint });
      }
      if (!loadsRegexes(state, mutation.expectedRawRegexes)) {
        throwMutationConflict('Workshop character Regex mutation is incompatible', { origin: 'working-copy-diverged', checkpoint });
      }
    };
    assertSessionMatches(getCurrentCharacterRegexState(frame), 'regex-admission');
    // The one detached persisted copy of the reviewed collection. It and the
    // target sharing its unchanged items are frozen, so a host that mutates
    // the submitted payload cannot change what the readback is compared with.
    const expected = deepFreeze(toPersistedJsonValue(
      mutation.expectedRawRegexes,
      'SillyTavern character Regex data is incompatible',
    ) as readonly unknown[]);
    const target = deepFreeze(applyCharacterRegexMutation(expected, mutation));

    const persistedBefore = yield* readPersistedCharacterForWrite(writes, write, frame, mutation.target.avatar);
    if (!sameHostValue(readCharacterRegexesFromPayload(persistedBefore), expected)) {
      throwMutationConflict('Workshop character Regex target changed', {
        origin: 'persisted-target-changed', checkpoint: 'regex-persisted-read',
      });
    }
    const writeState = getCurrentCharacterRegexState(frame);
    assertSessionMatches(writeState, 'regex-pre-write');
    // The form is reconciled after the write; without one, nothing is written.
    findCharacterEditor(frame.window);
    const { avatar } = mutation.target;
    const assertNoHelperSaveSince = admitCharacterWriteAgainstHelperSaves(frame, writeState, persistedBefore);
    // Helper can post the old Regex array while our merge or getOneCharacter is
    // in flight. Keep its own save intact. Reapply only the narrow Regex merge
    // after that exact extension snapshot has reached the same character.
    const saves: CharacterSaveReceipt[] = [];
    const stop = frame.observeNativeSaves().watchCharacterSaves?.((save) => {
      if (save.avatar === avatar) saves.push(save);
    });
    if (stop) write.defer(stop);
    const merge = () => hostCall(() => frame.mergeCharacterAttributes(
      avatar, { extensions: { regex_scripts: target } }, { onSubmissionStarted },
    ));
    const refresh = (persisted: unknown) => {
      if (!sameHostValue(readCharacterRegexesFromPayload(persisted), target)) {
        throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
      }
      return hostCall(() => getOneCharacter(avatar));
    };
    yield* merge();
    let persisted = yield* readPersistedCharacterForWrite(writes, write, frame, avatar);
    if (!saves.length) yield* refresh(persisted);
    const overlap = saves[0];
    if (overlap) {
      const assertStable = () => {
        if (saves.length !== 1) {
          throw unconfirmedWrite('character-saved-again', 'Character changed again during Regex confirmation');
        }
      };
      const delivered = yield* writes.read(write, 'characterExtensionSave', hostCall(() => overlap.delivered));
      if (!delivered || !overlap.extensions) {
        throw unconfirmedWrite(
          delivered ? 'overlapping-save-without-extensions' : 'overlapping-save-undelivered',
          'Concurrent character save was not confirmed',
        );
      }
      persisted = yield* readPersistedCharacterForWrite(writes, write, frame, avatar);
      assertStable();
      const latest = { extensions: JSON.parse(overlap.extensions) as unknown };
      const stored = readCharacterRegexesFromPayload(persisted);
      const current = getCurrentCharacterRegexState(frame);
      const settingsMatch = loadedHelperSettingsMatch(latest, persisted)
        && loadedHelperSettingsMatch(writeState.character, persisted);
      if (!settingsMatch || (!sessionMatches(current) && !sessionMatches(current, target))) {
        throw unconfirmedWrite(
          settingsMatch ? 'session-changed' : 'overlapping-save-mismatch',
          'Concurrent character save was not confirmed',
        );
      }
      if (sameHostValue(stored, expected) && !sameHostValue(stored, target)
        && sameHostValue(readCharacterRegexesFromPayload(latest), expected)
        && !loadedHelperSettingsMatch(latest, persistedBefore)) {
        yield* merge();
        persisted = yield* readPersistedCharacterForWrite(writes, write, frame, avatar);
        assertStable();
      }
      yield* refresh(persisted);
      assertStable();
    }
    assertNoHelperSaveSince(persisted);
    const loaded = getCurrentCharacterRegexState(frame);
    if (
      !Object.is(loaded.characterId, mutation.target.sessionIndex)
      || loaded.avatar !== mutation.target.avatar
      || !sameHostValue(withoutHostAssignedRegexIds(loaded.regexes, target), target)
    ) {
      throw new WorkshopTavernHostError(
        'character-response-invalid',
        'SillyTavern character Regex state was not synchronized',
      );
    }
    reconcileCharacterEditor(frame, loaded.character, writeState.character.chat);
  }));
}

/**
 * Why a submitted write has no proof. None of these says that the write was
 * not stored, so none makes it safe to submit again.
 */
function unconfirmedWrite(
  unconfirmed: WorkshopTavernUnconfirmedWrite,
  message: string,
  reason: 'readback-mismatch' | 'character-scripts-unsynchronized' = 'readback-mismatch',
): WorkshopTavernHostError {
  return Object.assign(new WorkshopTavernHostError(reason, message), { unconfirmed });
}

/** Captured JSON and its parse, which a target built from it has proven a Worldbook's shape. */
function capturedWorldbookBaseline(json: string, book: unknown): ParsedWorldbookBaseline {
  const baseline = parsedWorldbookBaseline(json, book);
  if (baseline === null) {
    throwMutationConflict('SillyTavern Worldbook target changed', {
      origin: 'persisted-target-changed', checkpoint: 'worldbook-preflight',
    });
  }
  return baseline;
}

/**
 * The current book with each change applied, or a conflict when it no longer
 * matches the capture. Against the apply's preflight capture a mismatch means
 * the changes do not fit the book they were built from; against a fresh read,
 * that the stored book changed.
 */
function worldbookWithChanges(
  currentData: unknown,
  changes: z.output<typeof worldbookRewrites>,
  basis: 'preflight' | 'persisted-read',
): Record<string, unknown> {
  function changed(): never {
    return throwMutationConflict('SillyTavern Worldbook target changed', basis === 'preflight'
      ? { origin: 'mutation-incompatible', checkpoint: 'worldbook-preflight' }
      : { origin: 'persisted-target-changed', checkpoint: 'worldbook-persisted-read' });
  }
  return rewriteWorkshopWorldbookEntriesRaw(currentData, changes) ?? changed();
}

const setWorkshopWorldbookEntriesEnabled = Effect.fn('tavern.set-worldbook-entries-enabled')(function* (
  writes: OwnerWrites,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  name: unknown,
  input: unknown,
  captured?: Readonly<{ rawFingerprint: unknown }>,
  assertCanSubmit?: () => void,
) {
  if (typeof name !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  workshopTavernWorldbookNameSchema.parse(name);
  yield* writes.run('worldbook entries write', (write) => Effect.gen(function* () {
    const { expectedRaw, data } = yield* Effect.gen(function* () {
      const changes = parseMutation(worldbookSwitches, input, 'Workshop Worldbook changes are invalid');
      if (captured === undefined) {
        const state = yield* readWorldbookBeforeWrite(writes, write, store, name);
        const expected = state.status === 'present' ? state.raw : null;
        return { expectedRaw: expected, data: worldbookWithChanges(expected, changes, 'persisted-read') };
      }
      if (typeof captured.rawFingerprint !== 'string') {
        throw new TypeError('Workshop Worldbook preflight raw is invalid');
      }
      // One parse of the captured bytes serves the target, the history and
      // a conflicting cache; the target copies only what it changes.
      const expected: unknown = JSON.parse(captured.rawFingerprint);
      const data = worldbookWithChanges(expected, changes, 'preflight');
      return { expectedRaw: capturedWorldbookBaseline(captured.rawFingerprint, expected), data };
    }).pipe(beforeSubmission);
    yield* saveWorkshopWorldbook(writes, write, frame, store, {
      name, data, expectedRaw,
      verifyPersistence: captured === undefined,
      assertCanSubmit,
    });
  }));
  // Editor refresh is best-effort UI work after the native save finishes.
  frame.requestWorldbookEditorReload(name);
}, thrownAsFailure);

/**
 * The apply's in-place writer: rewrites existing entries of one book from
 * the preflight capture, switches and content alike, in one save. Each entry
 * keeps its UID, name, display position, `extra` and host-only fields.
 */
const rewriteWorkshopWorldbookEntries = Effect.fn('tavern.rewrite-worldbook-entries')(function* (
  writes: OwnerWrites,
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  name: unknown,
  input: unknown,
  rawFingerprint: unknown,
  assertCanSubmit?: () => void,
) {
  if (typeof name !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  workshopTavernWorldbookNameSchema.parse(name);
  yield* writes.run('worldbook entries write', (write) => Effect.gen(function* () {
    const { expectedRaw, data } = yield* Effect.gen(function* () {
      const changes = parseMutation(worldbookRewrites, input, 'Workshop Worldbook changes are invalid');
      if (typeof rawFingerprint !== 'string') {
        throw new TypeError('Workshop Worldbook preflight raw is invalid');
      }
      const expected: unknown = JSON.parse(rawFingerprint);
      const data = worldbookWithChanges(expected, changes, 'preflight');
      return { expectedRaw: capturedWorldbookBaseline(rawFingerprint, expected), data };
    }).pipe(beforeSubmission);
    yield* saveWorkshopWorldbook(writes, write, frame, store, {
      name, data, expectedRaw,
      verifyPersistence: false,
      assertCanSubmit,
    });
  }));
  // Editor refresh is best-effort UI work after the native save finishes.
  frame.requestWorldbookEditorReload(name);
}, thrownAsFailure);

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
const saveAndConfirmAdditionalBindings = Effect.fn('tavern.confirm-additional-bindings')(function* (
  writes: OwnerWrites,
  write: HostOperationScope,
  frame: TavernFrame,
  characterId: string,
  target: readonly string[],
  otherRows: readonly unknown[],
  submit: Effect.Effect<void, unknown>,
  settingsGeneration: (() => number | undefined) | undefined,
  /** On the write's `timers.now()` clock. */
  deadline: number,
) {
  const saves = watchHostEvent(write, frame.ownerFirstEvents, 'settings_updated');
  yield* submit;
  const expected = distinctWorldbookNames(target);
  let announced = false;
  for (;;) {
    // Saves that arrive together are checked by one read.
    const saved = yield* hostCall(() => saves.next(deadline));
    // Saves that keep arriving past the deadline get one last read, not more.
    const expired = saved === null || write.timers.now() >= deadline;
    announced ||= saved !== null;
    const revision = settingsGeneration?.();
    const settings = yield* writes.read(write, 'readPersistedSettings', track => track('settings', persistedSettingsReader(frame)));
    const { rows } = settings;
    const persisted = additionalBindingsFromRows(rows, characterId);
    // Both sides in the form SillyTavern reads: a distinct, non-empty set.
    const targetStored = sameHostValue(distinctWorldbookNames(persisted), expected);
    if (targetStored && sameHostValue(otherCharacterRows(rows, characterId), otherRows)) return { settings, revision };
    if (expired) {
      // The readback decoded, so a mismatch is not malformed settings.
      throw unconfirmedWrite(
        targetStored ? 'other-bindings-changed' : announced ? 'persisted-mismatch' : 'save-not-announced',
        'SillyTavern settings persistence was not confirmed',
      );
    }
  }
}, thrownAsFailure);

// Use the same target and untouched rows as the normal readback. Keep the
// Worldbook names out of the cross-tab reservation.
function bindingDigest(rows: readonly unknown[], characterId: string, target = additionalBindingsFromRows(rows, characterId)) {
  return digestSha256Hex(encodeCanonicalJsonBytes({
    additional: distinctWorldbookNames(target),
    otherRows: otherCharacterRows(rows, characterId),
  }));
}

/**
 * Additional bindings live in settings. Helper also submits the character
 * form, which can overwrite another tab's edits and trigger a full PNG
 * rewrite and reload. Prefer the active World Info module's settings setter.
 */
const rebindWorkshopCharacterWorldbooks = Effect.fn('tavern.rebind-character-worldbooks')(function* (
  writes: OwnerWrites,
  frame: TavernFrame,
  expectedCharacterId: unknown,
  expectedBindingsInput: unknown,
  targetBindingsInput: unknown,
  saves: ReturnType<TavernFrame['observeNativeSaves']>,
  assertCanSubmit?: () => void,
  onConfirmed?: (settings: BindingSettings, revision: number) => void,
) {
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
  ) {
    throwMutationConflict('Workshop character binding target is unavailable', {
      origin: 'host-api-unavailable', checkpoint: 'binding-admission',
    });
  }
  if (frame.readCurrentCharacterId() !== expectedCharacterId) {
    throwMutationConflict('Workshop character binding target changed', {
      origin: 'character-changed', checkpoint: 'binding-admission',
    });
  }
  const currentBindings: unknown = frame.readCharacterWorldbooks();
  if (!sameHostValue(distinctBindings(currentBindings), expectedBindings)) {
    throwMutationConflict('Workshop character bindings changed', {
      origin: 'working-copy-diverged', checkpoint: 'binding-admission',
    });
  }
  if (targetBindings.primary !== expectedBindings.primary) {
    throw new TypeError('Workshop character primary binding is immutable');
  }
  let slot: BindingWriteSlot | undefined;
  let claimed = false;
  let drain: Promise<void> | null | undefined;
  let finish: ReturnType<typeof saves.beginBindingSave> | undefined;
  const written = yield* Effect.exit(writes.run('character binding write', (write) => withMutationSubmission(
    assertCanSubmit,
    (submitted) => Effect.gen(function* () {
      const initiallyIdle = saves.settingsGeneration?.() !== undefined;
      // Stock needs the generation from before the GET. Only the GET tells
      // us whether the host already implements conditional writes.
      let storageError: unknown;
      slot = yield* Effect.suspend(() => {
        const factory = frame.ownerWindow.indexedDB;
        return factory ? prepareBindingWrite(factory) : Effect.succeed(undefined);
      }).pipe(
        thrownAsFailure,
        Effect.catch((error) => Effect.sync(() => {
          storageError = error;
          return undefined;
        })),
      );
      yield* reloadUnlistedWorldbookNames(writes, write, frame, targetBindings.additional);
      assertCanSubmit?.();
      const live = yield* writes.read(write, 'loadCharacterBindingRows', hostCall(() => frame.loadCharacterBindings()));
      // A different tab can save links while the native list is downloading.
      // Fence this page's writes around a fresh read after the list settles.
      const readSettings = () => writes.read(
        write, 'readPersistedSettings', track => track('settings', persistedSettingsReader(frame)),
      );
      const fence = (drain: boolean) => writes.read(write, 'checkSettingsWrites', hostCall(() => saves.checkSettingsWrites(drain)));
      let checkWrites = yield* fence(initiallyIdle);
      const generation = saves.settingsGeneration?.();
      const settings = yield* readSettings();
      const { revisionAware } = settings;
      if (!revisionAware && !slot) {
        if (storageError !== undefined) throw new Error('Binding storage is unavailable', { cause: storageError });
        throwMutationConflict('Exclusive access to Tavern settings is unavailable', {
          origin: 'exclusive-write-unavailable', checkpoint: 'binding-settings-read',
        });
      }
      const { rows } = settings;
      let persistedNames = settings.world_names;
      const additional = additionalBindingsFromRows(rows, expectedCharacterId);
      if (!sameHostValue(distinctWorldbookNames(additional), expectedBindings.additional)) {
        throwMutationConflict('Workshop character bindings changed', {
          origin: 'persisted-target-changed', checkpoint: 'binding-settings-read',
        });
      }
      if (slot && !revisionAware) {
        const pending = slot.pending;
        const readback = pending ? yield* hostCall(() => bindingDigest(rows, pending.characterId)) : undefined;
        const digest = yield* hostCall(() => bindingDigest(rows, expectedCharacterId, targetBindings.additional));
        yield* slot.claim({ characterId: expectedCharacterId, digest }, readback);
        claimed = true;
        // A stock settings POST can cross the GET or the IndexedDB claim. Keep
        // the claim and refresh once before submission, never replay the setter.
        if (generation !== undefined && generation !== saves.settingsGeneration?.()) {
          checkWrites = yield* fence(true);
          const fresh = yield* readSettings();
          if (!sameHostValue(fresh.rows, rows)) {
            throwMutationConflict('Workshop character bindings changed', {
              origin: 'persisted-target-changed', checkpoint: 'binding-settings-refresh',
            });
          }
          persistedNames = fresh.world_names;
        }
      }
      // SillyTavern selects another card before announcing the chat change.
      // Check the current target immediately before calling either setter.
      const assertTargetCanSubmit = () => {
        checkWrites(revisionAware);
        if (frame.readCurrentCharacterId() !== expectedCharacterId) {
          throwMutationConflict('Workshop character binding target changed', {
            origin: 'character-changed', checkpoint: 'binding-pre-setter',
          });
        }
        if (
          !sameHostValue(live.rows(), rows)
          || !sameHostValue(distinctBindings(frame.readCharacterWorldbooks()), expectedBindings)
        ) {
          throwMutationConflict('Workshop character binding target changed', {
            origin: 'working-copy-diverged', checkpoint: 'binding-pre-setter',
          });
        }
        assertTargetWorldbooksListed(frame, targetBindings.additional);
        submitted();
        if (claimed) finish = saves.beginBindingSave();
      };
      const submit = Effect.gen(function* () {
        const native = live.nativeSetter();
        const target = targetBindings.additional;
        if (native?.menuType === 'create') {
          throwMutationConflict('SillyTavern is editing a new character', {
            origin: 'new-character-editor', checkpoint: 'binding-native-setter',
          });
        }
        // The native setter trims names. Keep Helper's exact names on hosts
        // where the native operation is absent or would change the target.
        if (!native || typeof native.menuType !== 'string' || target.some(name => name.trim() !== name)) {
          yield* hostCall(() => frame.setCharacterAdditionalWorldbooks(target, { onSubmissionStarted: assertTargetCanSubmit }));
          frame.scheduleSettingsSave();
          return;
        }
        // charSetAuxWorlds schedules settings itself but accepts missing books.
        const key = workshopTavernCharacterLinkKey(expectedCharacterId);
        const nonempty = target.filter(Boolean);
        const listed = (names: unknown) => Array.isArray(names) && listsAllWorldbooks(names, nonempty);
        if (!key || !listed(native.worldNames) || !listed(persistedNames)) {
          throwMutationConflict('Workshop character binding target is unavailable', {
            origin: 'target-unlisted', checkpoint: 'binding-native-setter',
          });
        }
        yield* hostCall(() => {
          assertTargetCanSubmit();
          return native.set(key, target);
        });
      });
      const deadline = write.timers.now() + HOST_READ_TIMEOUT_MS;
      const confirmed = yield* saveAndConfirmAdditionalBindings(
        writes,
        write,
        frame,
        expectedCharacterId,
        targetBindings.additional,
        otherCharacterRows(rows, expectedCharacterId),
        submit, saves.settingsGeneration, deadline,
      );
      drain = finish?.();
      finish = undefined;
      const receipt = drain;
      if (receipt) {
        yield* hostCall(() => withHostReadDeadline(write, {
          hostOperation: 'waitForSettingsReceipt', timeoutMs: Math.max(0, deadline - write.timers.now()),
        }, () => receipt));
      } else if (receipt === undefined && claimed && confirmed.revision !== undefined) {
        onConfirmed?.(confirmed.settings, confirmed.revision);
      }
    }),
  )));
  const confirmed = Exit.isSuccess(written);
  if (finish) drain = finish();
  const reserved = slot;
  if (reserved) {
    if (!claimed || (drain === null && !confirmed)) reserved.close();
    else if (!confirmed && drain) {
      // An unknown outcome retains the durable claim. A positive late
      // receipt releases it without delaying the caller.
      const receipt = drain;
      yield* Effect.forkDetach(hostCall(() => receipt).pipe(
        Effect.andThen(reserved.release),
        // The write already failed as unconfirmed; without a receipt its claim stays.
        Effect.catchCause(() => Effect.sync(() => { reserved.close(); })),
      ), { startImmediately: true });
    } else yield* reserved.release;
  }
  return yield* written;
}, thrownAsFailure);

const pendingWorldbooks = Symbol.for('@daoyuan/workshop/tavern/pending-worldbooks');
type WorldbookLoadOwner = Window & { [pendingWorldbooks]?: Map<string, Promise<unknown>> };

export function createWorkshopTavernOwnerBridge(
  sourceWindow: Window,
  characterRefresh?: WorkshopTavernCharacterRefresh,
  loadWorldInfoModule?: (owner: Window) => Promise<unknown>,
  options: WorkshopTavernOwnerBridgeOptions = {},
): Readonly<Record<string, unknown>> {
  const frame = connectTavernFrame(sourceWindow, loadWorldInfoModule);
  const runner = options.runner ?? (options.timers === undefined ? liveRunner : runnerOnTimers(options.timers));
  const timers = options.timers ?? runnerTimers(runner);
  const writes = ownerWrites(runner, timers, options.signal);
  const run = <A>(effect: Effect.Effect<A, unknown>): Promise<A> => runPromise(effect, { runner });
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
  const nativeSaves = frame.observeNativeSaves(coversQueuedScripts);
  const persistedWorldbooks = createPersistedWorldbookStore(frame);
  const readSettings = persistedSettingsReader(frame);
  Object.assign(bridge, createWorkshopReadBridge(frame, persistedWorldbooks, runner));
  // In-flight host Worldbook loads, shared because they cannot be aborted.
  const owner: WorldbookLoadOwner = frame.ownerWindow;
  const events = frame.ownerEvents;
  const hostWorldbookLoads = owner[pendingWorldbooks] ??= new Map<string, Promise<unknown>>();
  // A key belongs to one apply, never to the whole page. Older adapters,
  // standalone bindings and repair actions supply no key.
  const bindingReads = new WeakMap<object, { settings: BindingSettings; revision: number }>();
  bridge.createWorkshopReadScope = (scopeOptions?: unknown) => {
    const freshness = readScopeFreshness(scopeOptions);
    const key = isRecord(scopeOptions) ? scopeOptions.bindingReadback : undefined;
    const saved = isRecord(key) ? bindingReads.get(key) : undefined;
    if (isRecord(key)) bindingReads.delete(key);
    const settings = freshness === 'durable' && saved && saved.revision === nativeSaves.settingsGeneration?.()
      ? saved.settings : undefined;
    return createWorkshopReadScope(frame, freshness, hostWorldbookLoads, runner, timers, settings);
  };
  bridge.createOrReplaceWorldbook = durableWorldbookWriter(writes, frame, persistedWorldbooks);
  bridge.captureWorkshopRegexExecution = () => (
    captureWorkshopRegexExecution(frame)
  );
  bridge.getWorkshopGlobalRegexes = () => (
    readWorkshopGlobalRegexes(frame)
  );
  bridge.getWorkshopPresetRegexes = () => (
    readWorkshopPresetRegexes(frame)
  );
  bridge.mutateWorkshopCharacterRegexes = (input: unknown, assertCanSubmit?: () => void) => run(
    writes.run('character regex write', (write) => (
      mutateWorkshopCharacterRegexes(writes, write, frame, input, getOneCharacter, assertCanSubmit)
    )),
  );
  if (hasTavernHelperScriptCollection(frame)) {
    bridge.captureWorkshopScriptExecution = () => (
      captureWorkshopScriptExecution(frame)
    );
    bridge.mutateWorkshopCharacterScripts = (input: unknown, assertCanSubmit?: () => void) => run(
      writes.run('character scripts write', (write) => (
        mutateWorkshopCharacterScripts(writes, write, frame, input, getOneCharacter, assertCanSubmit)
      )),
    );
  }
  bridge.setWorkshopWorldbookEntriesEnabled = (
    name: unknown,
    changes: unknown,
    _rawFingerprint?: unknown,
    assertCanSubmit?: () => void,
  ) => run(setWorkshopWorldbookEntriesEnabled(
    writes, frame, persistedWorldbooks, name, changes, undefined, assertCanSubmit,
  ));
  const rebind = (
    expectedCharacterId: unknown,
    expectedBindings: unknown,
    targetBindings: unknown,
    assertCanSubmit?: () => void,
    bindingReadback?: unknown,
  ) => run(rebindWorkshopCharacterWorldbooks(
    writes, frame, expectedCharacterId, expectedBindings, targetBindings, nativeSaves, assertCanSubmit,
    isRecord(bindingReadback) ? (settings, revision) => { bindingReads.set(bindingReadback, { settings, revision }); } : undefined,
  ));
  bridge.rebindWorkshopCharacterWorldbooks = rebind;
  // Additive live ABI for installation maintenance; older adapters ignore it.
  bridge.describeWorkshopCharacterLinks = (input: unknown) => run(describeWorkshopCharacterLinks(
    frame,
    input,
    readSettings,
  ));
  // The controller prepares again right before it applies, so the plan applied
  // is that fresh read. Applying reads nothing before its first write, and takes
  // the plan, so a finished reset does not keep the library's content.
  let globalResetPlan: GlobalResetHostPlan | null = null;
  bridge.prepareWorkshopGlobalReset = () => run(prepareGlobalReset(
    frame,
    readSettings,
  ).pipe(Effect.tap((plan) => Effect.sync(() => { globalResetPlan = plan; }))));
  bridge.applyWorkshopGlobalReset = (planHash: unknown, assertCanSubmit?: () => void) => {
    const plan = globalResetPlan;
    globalResetPlan = null;
    return run(plan === null
      ? Effect.fail(new WorkshopTavernHostError('host-capability-unavailable', 'Global Reset plan is unavailable'))
      : applyGlobalReset(
        writes,
        frame,
        persistedWorldbooks,
        readSettings,
        nativeSaves,
        plan,
        String(planHash),
        assertCanSubmit,
      ));
  };
  if (frame.has('loadWorldInfo')) {
    bridge.detachWorkshopWorldbookBinding = (name: unknown, expectedRaw: unknown, assertCanSubmit?: () => void) => run(
      detachWorkshopWorldbookBinding(writes, frame, persistedWorldbooks, name, expectedRaw, assertCanSubmit),
    );
  }
  if (frame.has('deleteWorldbook')) {
    bridge.deleteWorldbook = (name: unknown, expectedRaw: unknown, assertCanSubmit?: () => void) => run(
      deleteWorkshopWorldbook(writes, frame, nativeSaves, persistedWorldbooks, name, expectedRaw, assertCanSubmit),
    );
  }
  // The apply ABI uses its final durable capture for comparison. Historical
  // adapters use the individually verified writers above. Binding still
  // requires its own settings confirmation.
  bridge.applyWorldbookWrites = Object.freeze({
    checkWorldbookCache: (name: unknown, expectedRaw: unknown, options?: unknown) => run(
      checkWorkshopWorldbookCache(frame, name, expectedRaw, options),
    ),
    createOrReplaceWorldbook: durableWorldbookWriter(writes, frame, persistedWorldbooks, true),
    setWorkshopWorldbookEntriesEnabled: (name: unknown, changes: unknown, rawFingerprint: unknown, assertCanSubmit?: () => void) => run(
      setWorkshopWorldbookEntriesEnabled(writes, frame, persistedWorldbooks, name, changes, { rawFingerprint }, assertCanSubmit),
    ),
    rewriteWorkshopWorldbookEntries: (name: unknown, changes: unknown, rawFingerprint: unknown, assertCanSubmit?: () => void) => run(
      rewriteWorkshopWorldbookEntries(writes, frame, persistedWorldbooks, name, changes, rawFingerprint, assertCanSubmit),
    ),
    rebindWorkshopCharacterWorldbooks: rebind,
  });
  const chatRefresh = createWorkshopChatRefresh(
    frame,
    options.loadSillyTavernScript ?? loadSillyTavernScript,
    runner,
    (error) => {
      createHostOperationScope({ operation: 'manual chat reload', timers, reporter: workshopTavernFailureReporter }).fail(error);
    },
  );
  // The refresh's own notification is no chat change: listeners would only read
  // again what the verified apply just captured.
  bridge.onChatChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop chat listener must be a function');
    }
    return subscribeTavernEvent(timers, events, { chat_id_changed: (...args: unknown[]) => {
      if (!chatRefresh.isOwnReload()) (listener as (...args: unknown[]) => void)(...args);
    } });
  };
  // Additive live ABI: once an apply that changed scoped Regexes is verified
  // and recorded, its controller re-renders the chat so shown messages use them.
  bridge.reloadWorkshopChat = (expectedCharacterId: unknown): Promise<void> => run(
    chatRefresh.refresh(expectedCharacterId),
  );
  bridge.readCurrentBindingIdentity = () => {
    const character = frame.readCurrentCharacterId();
    if (character == null) return null;
    const bindings = parseCharacterWorldbookBindings(distinctBindings(frame.readCharacterWorldbooks()));
    return { characterId: character, ...bindings };
  };
  bridge.onBindingCandidatesChanged = (listener: HostEventListener): TavernEventSubscription => (
    subscribeTavernEvent(timers, events, { settings_updated: listener, character_edited: listener })
  );
  bridge.onWorldbookChanged = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop Worldbook listener must be a function');
    }
    return subscribeTavernEvent(timers, events, { worldinfo_updated: listener as HostEventListener });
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
    return subscribeTavernEvent(timers, events, {
      GENERATION_AFTER_COMMANDS: (type, _options, dryRun) => prepare(
        typeof type === 'string' ? type : 'normal',
        dryRun === true,
        isTavernGenerating(frame.ownerWindow),
      ),
    });
  };
  bridge.onGenerationEnd = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop generation listener must be a function');
    }
    const clear = listener as (stoppedGenerationId?: string) => void;
    return subscribeTavernEvent(timers, events, {
      // The native end passes a message count.
      generation_ended: () => clear(),
      // Tavern Helper stops one of its own requests with its generation ID; the native stop passes nothing.
      generation_stopped: (generationId) => (isHelperGenerationId(generationId) ? clear(generationId) : clear()),
    });
  };
  // Additive live ABI: Tavern Helper's own generate/generateRaw lifecycle. A
  // silent request ends only with js_generation_ended, without a native end.
  bridge.onHelperGeneration = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop Helper generation listener must be a function');
    }
    const notify = listener as (event: 'requested' | 'started' | 'ended', generationId: string) => void;
    return subscribeTavernEvent(timers, events, {
      js_generation_requested: (generationId) => {
        if (isHelperGenerationId(generationId)) notify('requested', generationId);
      },
      js_generation_started: (generationId) => {
        if (isHelperGenerationId(generationId)) notify('started', generationId);
      },
      js_generation_ended: (_message, generationId) => {
        if (isHelperGenerationId(generationId)) notify('ended', generationId);
      },
    });
  };
  // getSortedEntries awaits this event before collecting its per-scan arrays.
  if (frame.has('worldinfo_entries_loaded')) {
    bridge.onWorldInfoEntriesLoaded = (listener: HostEventListener) =>
      subscribeTavernEvent(timers, events, { worldinfo_entries_loaded: listener });
  }
  // Additive live ABI: native World Info acceptance, after its activation gates.
  bridge.onWorldInfoActivated = (listener: unknown): TavernEventSubscription => {
    if (typeof listener !== 'function') {
      throw new TypeError('Workshop World Info listener must be a function');
    }
    return subscribeTavernEvent(timers, events, { world_info_activated: listener as (...args: unknown[]) => void });
  };
  bridge.readCharacterPoolGeneration = () => (
    readCharacterPoolGeneration(frame)
  );
  bridge.setCharacterPoolScanInput = (text: unknown) => (
    setCharacterPoolScanInput(frame, text)
  );
  return Object.freeze(bridge);
}
