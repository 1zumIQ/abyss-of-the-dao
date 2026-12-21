/**
 * Tavern host access shared by capture read scopes and native writers: the
 * frame's character memory, raw-value copies, uncached persisted settings,
 * character and Worldbook readers, and their projections. It holds no state;
 * each caller owns its requests, freshness and confirmation.
 */
import { digestSha256HexSync } from '@daoyuan/crypto/sha256';
import { isHostRecord as isRecord } from '../host-operations/values';
import type { EditRequest, QueuedEditCoverage } from '../host-operations/worldbook-persistence';
import {
  WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT,
  sameHostValue,
  workshopTavernCacheConflictFieldNameSchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernCacheConflictDifferenceV1,
  type WorkshopTavernRecordedCacheConflictEvidenceV1,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import {
  visitTavernHelperScriptIdsV1,
  inspectTavernHelperScriptTreesV1,
  omitTavernHelperScriptRuntimeStateV1,
  parseTavernHelperNativeScriptV1,
  readTavernHelperCharacterScriptCollectionV1,
} from '@daoyuan/domain/tavern/helper-script';
import * as Effect from 'effect/Effect';
import { z } from 'zod';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import { parseJsonObjectMember } from '@daoyuan/schema/json-member';
import { characterWorldbookBindingsSchema } from '../shared/worldbook-bridge';

import { hostCall, thrownAsFailure } from '../shared/host-effect';
import {
  WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS,
  controlEntryKindOf,
  workshopTavernCharacterLinkKey,
  workshopTavernWorldbookNameSchema,
} from '../domain/durable-state';
import {
  CHARACTER_SCRIPT_DIFFERENCES,
  type CharacterScriptDifference,
  type CharacterScriptSynchronization,
} from '../domain/character-script-synchronization';
import { WORKSHOP_TAVERN_WORLD_BOOK_EXTRA_KEYS, worldbookImplicitFields } from '../domain/managed-worldbook-entry';
import { WorkshopTavernHostError } from '../host-operations/errors';
import type { TavernFrame, TavernResponseObserver } from '../host-operations/tavern-frame';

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

// The public Helper ABI spells these fields differently from the Workshop model.
const entryFields = workshopTavernWorldbookEntrySchemaV2.shape;
const helperWorldbookTarget = workshopTavernWorldbookEntrySchemaV2.extend({
  strategy: z.object({
    type: entryFields.strategy.shape.type,
    keys: entryFields.strategy.shape.keys,
    keys_secondary: entryFields.strategy.shape.keysSecondary,
    scan_depth: entryFields.strategy.shape.scanDepth,
  }),
  recursion: z.object({
    prevent_incoming: entryFields.recursion.shape.preventIncoming,
    prevent_outgoing: entryFields.recursion.shape.preventOutgoing,
    delay_until: entryFields.recursion.shape.delayUntil,
  }),
  useGroupScoring: z.boolean().nullable(),
  extra: z.record(z.string(), z.unknown()).optional(),
});

export const sessionWorldbookNamesSchema = z.array(z.string())
  .max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames);

const persistedWorldbookNamesResponseSchema = z.object({
  world_names: sessionWorldbookNamesSchema,
});

// `name` is the card's link key: its avatar file name without the extension.
const persistedCharacterBindingSchema = z.object({
  name: z.string().max(WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.characterId),
  extraBooks: z.array(z.string().max(WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.worldbookName))
    .max(WORKSHOP_TAVERN_READ_LIMITS.worldbooks).optional(),
});
const persistedCharacterBindingsSchema = z.object({
  world_info_settings: z.object({
    world_info: z.object({
      charLore: z.array(z.unknown()).optional(),
    }),
  }),
});

/** Persisted Worldbook reads; interrupting one aborts its request. */
export type PersistedWorldbookStore = Readonly<{
  listNames(): Effect.Effect<readonly string[], unknown>;
  read(worldbookName: string, onResponse?: TavernResponseObserver): Effect.Effect<unknown, unknown>;
}>;

/** An uncached settings read; interrupting it aborts its request. */
export type PersistedSettingsReader = () => Effect.Effect<unknown, unknown>;

export type CharacterWorldbookBindings = ReadonlyData<z.output<typeof characterWorldbookBindingsSchema>>;

export type WorkshopWorldbookState =
  | Readonly<{ status: 'absent' }>
  | Readonly<{ status: 'present'; raw: unknown }>;

export function cloneHostValue<T>(sourceWindow: Window, value: T): T {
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

export function getCurrentCharacterRegexState(frame: TavernFrame): Readonly<{
  characters: unknown;
  characterId: string | number;
  avatar: string;
  character: Record<string, unknown>;
  regexes: unknown[];
}> {
  const { characterId, characters } = frame.readCharacters();
  if (
    (typeof characterId !== 'string' && typeof characterId !== 'number')
    || (typeof characterId === 'number' && !Number.isFinite(characterId))
  ) {
    throw new WorkshopTavernHostError('character-unavailable', 'SillyTavern character is unavailable');
  }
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
    characters,
    characterId,
    avatar: character.avatar,
    character,
    regexes,
  };
}

/**
 * Whether the installed Tavern Helper identifies the current character by
 * avatar, as it has since 4.11.0, rather than by display name
 * (`src/store/scripts.ts`, `src/store/settings/character.ts`,
 * JS-Slash-Runner bf19f07d). Undefined when Helper states no version.
 */
function readTavernHelperKeysByAvatar(frame: TavernFrame): boolean | undefined {
  const version: unknown = frame.has('getTavernHelperVersion')
    ? frame.readTavernHelperVersion()
    : undefined;
  const release = typeof version === 'string' ? /^(\d+)\.(\d+)\.\d+/u.exec(version) : null;
  if (release === null) return undefined;
  const major = Number(release[1]);
  return major > 4 || (major === 4 && Number(release[2]) >= 11);
}

/**
 * Whether the installed Tavern Helper saves the loaded card into the card's
 * own file. Before 4.11.0 Helper posts its saves to `<name>.png`
 * (`writeExtensionField`, `src/util/tavern.ts` at 4.10.0), so a card stored
 * under another file name never receives them. Undefined when the version
 * is unknown.
 */
export function helperSavesCurrentCard(
  frame: TavernFrame,
  character: Readonly<Record<string, unknown>>,
  avatar: string,
): boolean | undefined {
  let byAvatar: boolean | undefined;
  try {
    byAvatar = readTavernHelperKeysByAvatar(frame);
  } catch { return undefined; }
  if (byAvatar !== false) return byAvatar;
  return typeof character.name === 'string' && `${character.name}.png` === avatar;
}

/**
 * How the running Tavern Helper release identifies the current character. A
 * name-keyed release keeps the previous card's store when the user switches
 * between cards sharing a display name, so such a card has no identity: null.
 */
export function readHelperCharacterKey(
  frame: TavernFrame,
  { characters, character, avatar }: ReturnType<typeof getCurrentCharacterRegexState>,
): Readonly<{ byAvatar: boolean; key: string }> | null {
  const byAvatar = readTavernHelperKeysByAvatar(frame);
  if (byAvatar === undefined) throw new TypeError('Tavern Helper version is unavailable');
  if (byAvatar) return Object.freeze({ byAvatar: true, key: avatar });
  const { name } = character;
  if (typeof name !== 'string') return null;
  const namesakes = Object.values(characters as object).filter((card: unknown) => (
    isRecord(card) && card.name === name
  ));
  return namesakes.length === 1 ? Object.freeze({ byAvatar: false, key: name }) : null;
}

/** Containers nested deeper than this leave the plain-data paths below to serialization. */
const PLAIN_JSON_DEPTH_LIMIT = 256;
/** An object member `JSON.stringify` drops. */
const OMITTED = Symbol('omitted');
/** A value only serializing can describe: a toJSON hook, another prototype or a BigInt. */
const UNSERIALIZED = Symbol('unserialized');
type PlainJsonForm = string | number | boolean | null | object | typeof OMITTED | typeof UNSERIALIZED;

/**
 * What `JSON.stringify` writes for a value, as far as it can be told without
 * serializing: a leaf, a plain array or object it walks, OMITTED for a
 * dropped object member, or UNSERIALIZED.
 */
function plainJsonForm(value: unknown, inArray: boolean): PlainJsonForm {
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value;
    case 'number':
      return Number.isFinite(value) ? value : null;
    case 'bigint':
      return UNSERIALIZED;
    case 'object': {
      if (value === null) return null;
      if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return UNSERIALIZED;
      if (Array.isArray(value)) return value as readonly unknown[];
      // Any realm's Object.prototype, or none.
      const prototype: unknown = Object.getPrototypeOf(value);
      return prototype === null || Object.getPrototypeOf(prototype) === null ? value : UNSERIALIZED;
    }
    case 'function':
      // A serializer on a callable still runs.
      if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return UNSERIALIZED;
      return inArray ? null : OMITTED;
    default:
      // undefined and symbols.
      return inArray ? null : OMITTED;
  }
}

const isEnumerableOwn = (value: object, key: string) => Object.prototype.propertyIsEnumerable.call(value, key);

/**
 * Whether two forms serialize to equal JSON as samePersistedHostValue
 * compares it, or undefined when only serializing can tell. A difference
 * between plain values is final: no toJSON hook below plain containers can
 * hide it, and a value that cannot be serialized compares unequal anyway.
 */
function samePlainJsonForm(left: PlainJsonForm, right: PlainJsonForm, depth: number): boolean | undefined {
  if (left === UNSERIALIZED || right === UNSERIALIZED) return undefined;
  if (typeof left !== 'object' || left === null || typeof right !== 'object' || right === null) {
    return left === right;
  }
  if (depth >= PLAIN_JSON_DEPTH_LIMIT) return undefined;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      const same = samePlainJsonForm(plainJsonForm(left[index], true), plainJsonForm(right[index], true), depth + 1);
      if (same !== true) return same;
    }
    return true;
  }
  const leftRecord = left as Readonly<Record<string, unknown>>;
  const rightRecord = right as Readonly<Record<string, unknown>>;
  for (const key of Object.keys(leftRecord)) {
    const value = plainJsonForm(leftRecord[key], false);
    if (value === OMITTED) continue;
    const other = isEnumerableOwn(rightRecord, key) ? plainJsonForm(rightRecord[key], false) : OMITTED;
    const same = samePlainJsonForm(value, other, depth + 1);
    if (same !== true) return same;
  }
  for (const key of Object.keys(rightRecord)) {
    const value = plainJsonForm(rightRecord[key], false);
    if (value === OMITTED) continue;
    if (!isEnumerableOwn(leftRecord, key) || plainJsonForm(leftRecord[key], false) === OMITTED) {
      return value === UNSERIALIZED ? undefined : false;
    }
  }
  return true;
}

/**
 * Whether a JSON round trip returns `value` unchanged as sameHostValue
 * compares it, decided without serializing. False also means unproven: the
 * caller then serializes.
 */
export function isExactPersistedJson(value: unknown): boolean {
  const exact = (item: unknown, depth: number): boolean => {
    switch (typeof item) {
      case 'string':
      case 'boolean':
        return true;
      case 'number':
        return Number.isFinite(item) && !Object.is(item, -0);
      case 'object': {
        if (item === null) return true;
        if (depth >= PLAIN_JSON_DEPTH_LIMIT || plainJsonForm(item, false) === UNSERIALIZED) return false;
        if (!Array.isArray(item)) return Object.values(item).every(member => exact(member, depth + 1));
        for (let index = 0; index < item.length; index += 1) {
          if (!(index in item) || !exact(item[index], depth + 1)) return false;
        }
        return true;
      }
      default:
        return false;
    }
  };
  try {
    return exact(value, 0);
  } catch {
    return false;
  }
}

/** samePersistedHostValue for plain data, or undefined when only serializing can tell. */
function samePlainJson(left: unknown, right: unknown): boolean | undefined {
  try {
    const a = plainJsonForm(left, false);
    const b = plainJsonForm(right, false);
    // JSON.stringify returns undefined for a top-level value it omits.
    if (a === OMITTED || b === OMITTED) return false;
    return samePlainJsonForm(a, b, 0);
  } catch {
    // A throwing getter or proxy trap: serializing decides.
    return undefined;
  }
}

/**
 * Compare what Tavern saves, including native toJSON hooks and NaN depths
 * saved as null. Plain data is compared in place, so equal multi-megabyte
 * collections are not serialized; anything else is serialized and parsed.
 */
export function samePersistedHostValue(left: unknown, right: unknown): boolean {
  const same = samePlainJson(left, right);
  if (same !== undefined) return same;
  try {
    const a = JSON.stringify(left);
    const b = JSON.stringify(right);
    return a !== undefined && b !== undefined && (a === b || sameHostValue(JSON.parse(a), JSON.parse(b)));
  } catch {
    return false;
  }
}

const AT_DEPTH_POSITION = WORLD_BOOK_POSITION_TYPES.indexOf('at_depth');
const EDITOR_GROUP_WEIGHT_MIN = 1;
const EDITOR_GROUP_WEIGHT_MAX = 10_000;
const EDITOR_TRIGGER_ORDER = ['normal', 'continue', 'impersonate', 'swipe', 'regenerate', 'quiet'] as const;
const CANONICAL_UINT = /^(?:0|[1-9][0-9]*)$/u;
/** SillyTavern skips a timed effect whose value is falsy. */
const isNoTimedEffect = (value: unknown) => value === undefined || value === null || value === 0;
const isDisabledRecursionDelay = (value: unknown) => isNoTimedEffect(value) || value === false;
const isFirstRecursionDelayLevel = (value: unknown) => value === true || value === 1;
/** SillyTavern filters by an inclusive filter only once it names a character or tag. */
const isEmptyInclusiveFilter = (value: unknown) => (
  isRecord(value)
  && !value.isExclude
  && Array.isArray(value.names) && value.names.length === 0
  && Array.isArray(value.tags) && value.tags.length === 0
);

/**
 * SillyTavern checks generation triggers with `includes`, and its multi-select
 * initializes selected options once each in DOM option order with `noSave`.
 */
function sameTriggerSet(value: unknown, persisted: unknown): boolean {
  if (persisted === undefined || persisted === null) return Array.isArray(value) && value.length === 0;
  if (!Array.isArray(value) || !Array.isArray(persisted)) return false;
  if (
    !value.every((item): item is string => typeof item === 'string')
    || !persisted.every((item): item is string => typeof item === 'string')
  ) return false;
  const actual = new Set(value);
  const stored = new Set(persisted);
  return actual.size === value.length
    && actual.size === stored.size
    && [...stored].every((trigger) => actual.has(trigger));
}

function isEditorTriggerSequence(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  let previous = -1;
  for (const item of value) {
    if (typeof item !== 'string') return false;
    const index = EDITOR_TRIGGER_ORDER.indexOf(item as (typeof EDITOR_TRIGGER_ORDER)[number]);
    if (index <= previous) return false;
    previous = index;
  }
  return true;
}

type HostRecord = Record<string, unknown>;

interface UnsavedEditorFieldRule {
  tolerates(cached: unknown, persisted: unknown, persistedEntry: HostRecord): boolean;
  originalDataPath?: readonly string[];
  /** Defaults to tolerates. Backfills and drawer handlers can produce different values. */
  mirrors?(cached: unknown, persisted: unknown): boolean;
}

function singleLineTextInput(originalDataPath: readonly string[]): UnsavedEditorFieldRule {
  return {
    tolerates: (cached, persisted) => typeof persisted === 'string'
      ? cached === persisted.replace(/[\r\n]+/gu, '')
      : (persisted === undefined || persisted === null) && cached === '',
    originalDataPath,
  };
}

const timedEffect = {
  tolerates: (cached: unknown, persisted: unknown) => isNoTimedEffect(cached) && isNoTimedEffect(persisted),
  mirrors: (cached: unknown) => typeof cached === 'number',
};
const isBoolean = (value: unknown) => typeof value === 'boolean';
const isNullableBoolean = (value: unknown) => value === null || typeof value === 'boolean';
const isTextareaString = (value: unknown) => typeof value === 'string' && !value.includes('\r');
const isNumber = (value: unknown) => typeof value === 'number';
const isProbabilityNumber = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 100;
const isScanDepthValue = (value: unknown) => value === null
  || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1000);
const isSelectiveLogicValue = (value: unknown) => typeof value === 'number'
  && Number.isInteger(value) && value >= 0 && value < WORLD_BOOK_SECONDARY_LOGIC.length;

/** Native noSave inputs and the paths their handlers pass to setWIOriginalDataValue. */
const unsavedEditorFieldRules = new Map<string, UnsavedEditorFieldRule>([
  ['sticky', { ...timedEffect, originalDataPath: ['extensions', 'sticky'] }],
  ['cooldown', { ...timedEffect, originalDataPath: ['extensions', 'cooldown'] }],
  ['delay', { ...timedEffect, originalDataPath: ['extensions', 'delay'] }],
  ['role', {
    tolerates: (cached, persisted, entry) => entry.position === AT_DEPTH_POSITION
      ? typeof cached === 'number' && cached === (persisted ?? 0)
      : cached === null,
  }],
  ['selective', {
    tolerates: (cached, persisted, entry) => cached === true && (
      persisted === true || Boolean(entry.constant) || !Array.isArray(entry.keysecondary) || entry.keysecondary.length === 0
    ),
    originalDataPath: ['selective'],
  }],
  ['addMemo', { tolerates: (cached, persisted) => cached === true || (persisted === undefined && cached === false) }],
  ['useProbability', {
    tolerates: (cached, persisted, entry) => cached === true && (Boolean(persisted) || entry.probability === 100),
  }],
  ['characterFilter', {
    tolerates: (cached, persisted) => cached === undefined
      ? persisted === null || isEmptyInclusiveFilter(persisted)
      : (persisted === undefined || persisted === null) && sameHostValue(cached, { isExclude: false, names: [], tags: [] }),
    originalDataPath: ['character_filter'],
    mirrors: (cached, persisted) => cached === undefined
      || (isRecord(cached) && sameHostValue(cached, persisted) && !isEmptyInclusiveFilter(cached)),
  }],
  ['group', {
    tolerates: (cached, persisted) => typeof persisted === 'string'
      ? cached === persisted.replace(/[\r\n]+/gu, '').trim()
      : (persisted === undefined || persisted === null) && cached === '',
    originalDataPath: ['extensions', 'group'],
  }],
  ['outletName', singleLineTextInput(['extensions', 'outlet_name'])],
  ['automationId', singleLineTextInput(['extensions', 'automation_id'])],
  ['groupWeight', {
    tolerates: (cached, persisted) => {
      if (persisted === undefined) return cached === 100;
      if (persisted === null) return cached === EDITOR_GROUP_WEIGHT_MIN;
      return typeof persisted === 'number'
        && cached === Math.min(EDITOR_GROUP_WEIGHT_MAX, Math.max(EDITOR_GROUP_WEIGHT_MIN, persisted));
    },
    originalDataPath: ['extensions', 'group_weight'],
  }],
  ['triggers', {
    tolerates: sameTriggerSet,
    originalDataPath: ['extensions', 'triggers'],
    mirrors: isEditorTriggerSequence,
  }],
  ['delayUntilRecursion', {
    tolerates: (cached, persisted) => ((cached === false || cached === 0) && isDisabledRecursionDelay(persisted))
      || (isFirstRecursionDelayLevel(cached) && isFirstRecursionDelayLevel(persisted)),
    originalDataPath: ['extensions', 'delay_until_recursion'],
    mirrors: (cached) => typeof cached === 'boolean' || (typeof cached === 'number' && cached > 0),
  }],
]);

/** Native noSave controls that mirror an unchanged entry field into originalData. */
const unchangedOriginalDataMirrors: readonly (readonly [string, readonly string[], (value: unknown) => boolean])[] = [
  ['comment', ['comment'], isTextareaString],
  ['content', ['content'], isTextareaString],
  ['order', ['insertion_order'], isNumber],
  ['probability', ['extensions', 'probability'], isProbabilityNumber],
  ['depth', ['extensions', 'depth'], isNumber],
  ['selectiveLogic', ['selectiveLogic'], isSelectiveLogicValue],
  ['scanDepth', ['extensions', 'scan_depth'], isScanDepthValue],
  ['groupOverride', ['extensions', 'group_override'], isBoolean],
  ['excludeRecursion', ['extensions', 'exclude_recursion'], isBoolean],
  ['preventRecursion', ['extensions', 'prevent_recursion'], isBoolean],
  ['caseSensitive', ['extensions', 'case_sensitive'], isNullableBoolean],
  ['matchWholeWords', ['extensions', 'match_whole_words'], isNullableBoolean],
  ['useGroupScoring', ['extensions', 'use_group_scoring'], isNullableBoolean],
  ['matchPersonaDescription', ['extensions', 'match_persona_description'], isBoolean],
  ['matchCharacterDescription', ['extensions', 'match_character_description'], isBoolean],
  ['matchCharacterPersonality', ['extensions', 'match_character_personality'], isBoolean],
  ['matchCharacterDepthPrompt', ['extensions', 'match_character_depth_prompt'], isBoolean],
  ['matchScenario', ['extensions', 'match_scenario'], isBoolean],
  ['matchCreatorNotes', ['extensions', 'match_creator_notes'], isBoolean],
  ['ignoreBudget', ['extensions', 'ignore_budget'], isBoolean],
];

function safeCacheConflictField(field: string): string | null {
  return workshopTavernCacheConflictFieldNameSchemaV1.safeParse(field).success ? field : null;
}

function fieldChange(cached: HostRecord, expected: HostRecord, field: string) {
  const hasCached = Object.hasOwn(cached, field);
  if (hasCached !== Object.hasOwn(expected, field)) return hasCached ? 'cached-only' : 'expected-only';
  return hasCached && !sameHostValue(cached[field], expected[field]) ? 'changed' : null;
}

function entryFieldChange(cached: HostRecord, expected: HostRecord, field: string) {
  const change = fieldChange(cached, expected, field);
  if (change !== null && unsavedEditorFieldRules.get(field)?.tolerates(
    cached[field], expected[field], expected,
  )) return 'editor-initialized';
  return change;
}

/**
 * Apply a native mirror to a private comparison copy of one imported entry,
 * only if the cached mirror holds that exact value. A nested record is
 * copied before it changes, so the durable book it came from stays intact.
 */
function applyEditorMirror(cached: HostRecord, expected: HostRecord, path: readonly string[], value: unknown): boolean {
  const key = path[0]!;
  if (path.length === 1) {
    if (!sameHostValue(cached[key], value)) return false;
    if (value === undefined) delete expected[key];
    else expected[key] = value;
    return true;
  }
  const child = cached[key];
  const stored = Object.hasOwn(expected, key) ? expected[key] : {};
  if (!isRecord(child) || !isRecord(stored)) return false;
  const copy = { ...stored };
  if (!applyEditorMirror(child, copy, path.slice(1), value)) return false;
  expected[key] = copy;
  return true;
}

/**
 * The native setter updates only the first imported entry with the same UID.
 * Mirrors apply to copies of the differing imported entries alone; neither
 * document changes.
 */
function matchesOriginalData(
  cached: unknown, expected: unknown, copyEntries: HostRecord, bookEntries: HostRecord,
): boolean {
  if (!isRecord(cached) || !isRecord(expected) || !Array.isArray(cached.entries)
    || !Array.isArray(expected.entries) || cached.entries.length !== expected.entries.length) return false;
  const expectedEntries: unknown[] = (expected.entries as readonly unknown[]).slice();
  const seen = new Set<unknown>();
  for (const [index, imported] of expected.entries.entries()) {
    if (!isRecord(imported) || seen.has(imported.uid)) continue;
    const uid = imported.uid;
    seen.add(uid);
    const mirror: unknown = cached.entries[index];
    if ((typeof uid !== 'number' && typeof uid !== 'string') || !isRecord(mirror)
      || mirror.uid !== uid || sameHostValue(mirror, imported)) continue;
    const original: HostRecord = { ...imported };
    expectedEntries[index] = original;
    const entry = copyEntries[uid];
    const stored = bookEntries[uid];
    if (!isRecord(entry) || !isRecord(stored) || entry.uid !== uid || stored.uid !== uid) continue;
    for (const [field, rule] of unsavedEditorFieldRules) {
      if (!rule.originalDataPath) continue;
      const value = entry[field];
      const storedValue = stored[field];
      const initialized = rule.tolerates(value, storedValue, stored);
      if (!(rule.mirrors?.(value, storedValue) ?? initialized)) continue;
      if (initialized || sameHostValue(value, storedValue)) {
        applyEditorMirror(mirror, original, rule.originalDataPath, value);
      }
    }
    for (const [field, path, isHandlerValue] of unchangedOriginalDataMirrors) {
      const value = entry[field];
      if (isHandlerValue(value) && sameHostValue(value, stored[field])) {
        applyEditorMirror(mirror, original, path, value);
      }
    }
    // SillyTavern's positionInput handler writes position, extensions.position and extensions.role together.
    if (
      typeof entry.position === 'number'
      && Number.isInteger(entry.position)
      && entry.position >= 0 && entry.position < WORLD_BOOK_POSITION_TYPES.length
      && sameHostValue(entry.position, stored.position)
      && (entry.position === AT_DEPTH_POSITION
        ? typeof entry.role === 'number' && Number.isInteger(entry.role)
          && entry.role >= 0 && entry.role < WORLD_BOOK_ROLES.length
          && entry.role === (stored.role ?? 0)
        : entry.role === null)
    ) {
      const mirroredPosition = entry.position === 0 ? 'before_char' : 'after_char';
      if (
        mirror.position === mirroredPosition
        && isRecord(mirror.extensions)
        && mirror.extensions.position === entry.position
        && sameHostValue(mirror.extensions.role, entry.role)
      ) {
        applyEditorMirror(mirror, original, ['position'], mirroredPosition);
        applyEditorMirror(mirror, original, ['extensions', 'position'], entry.position);
        applyEditorMirror(mirror, original, ['extensions', 'role'], entry.role);
      }
    }
    // SillyTavern's entryStateSelector writes constant and extensions.vectorized together.
    if (
      typeof entry.constant === 'boolean' && typeof entry.vectorized === 'boolean'
      && !(entry.constant && entry.vectorized)
      && sameHostValue(entry.constant, stored.constant)
      && sameHostValue(entry.vectorized, stored.vectorized)
      && mirror.constant === entry.constant
      && isRecord(mirror.extensions)
      && mirror.extensions.vectorized === entry.vectorized
    ) {
      applyEditorMirror(mirror, original, ['constant'], entry.constant);
      applyEditorMirror(mirror, original, ['extensions', 'vectorized'], entry.vectorized);
    }
  }
  return sameHostValue(cached, { ...expected, entries: expectedEntries });
}

function entryUid(key: string, entry: unknown): number | null {
  if (isRecord(entry) && typeof entry.uid === 'number' && Number.isSafeInteger(entry.uid) && entry.uid >= 0) {
    return entry.uid;
  }
  if (CANONICAL_UINT.test(key)) {
    const parsed = Number(key);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  return null;
}

function compareEntryKeys(left: string, right: string): number {
  const leftNumeric = CANONICAL_UINT.test(left);
  const rightNumeric = CANONICAL_UINT.test(right);
  if (leftNumeric && rightNumeric) {
    const delta = Number(left) - Number(right);
    if (delta !== 0) return delta;
  }
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

type WorldbookComparison = Readonly<{
  evidence: WorkshopTavernRecordedCacheConflictEvidenceV1;
  remaining?: Generator<WorkshopTavernCacheConflictDifferenceV1>;
}>;

function singleCacheConflict(difference: WorkshopTavernCacheConflictDifferenceV1): WorldbookComparison {
  return { evidence: { status: 'recorded', differences: [difference], truncated: false } };
}

function allKeys(cached: HostRecord, expected: HostRecord): string[] {
  return [...new Set([...Object.keys(cached), ...Object.keys(expected)])];
}

function* worldbookDifferences(
  copy: HostRecord, book: HostRecord, copyEntries: HostRecord, bookEntries: HostRecord,
): Generator<WorkshopTavernCacheConflictDifferenceV1> {
  for (const key of allKeys(copy, book).sort()) {
    if (key === 'entries') continue;
    const change = fieldChange(copy, book, key);
    if (change === null) continue;
    if (key === 'originalData' && change === 'changed'
      && matchesOriginalData(copy[key], book[key], copyEntries, bookEntries)) continue;
    yield { scope: 'book', change, field: safeCacheConflictField(key) };
  }

  // Report added or removed UIDs before differences such as shifted display indexes.
  const entryKeys = allKeys(copyEntries, bookEntries).sort(compareEntryKeys);
  for (const key of entryKeys) {
    if (!Object.hasOwn(bookEntries, key)) {
      yield { scope: 'entry', change: 'cached-only', uid: entryUid(key, copyEntries[key]) };
    } else if (!Object.hasOwn(copyEntries, key)) {
      yield { scope: 'entry', change: 'expected-only', uid: entryUid(key, bookEntries[key]) };
    }
  }
  for (const key of entryKeys) {
    if (!Object.hasOwn(copyEntries, key) || !Object.hasOwn(bookEntries, key)) continue;
    const entry = copyEntries[key];
    const stored = bookEntries[key];
    const uid = entryUid(key, stored) ?? entryUid(key, entry);
    if (!isRecord(entry) || !isRecord(stored)) {
      if (!sameHostValue(entry, stored)) yield { scope: 'entry', uid, change: 'shape-mismatch' };
      continue;
    }
    for (const field of allKeys(entry, stored).sort()) {
      const change = entryFieldChange(entry, stored, field);
      if (change !== null && change !== 'editor-initialized') {
        yield { scope: 'entry', uid, change, field: safeCacheConflictField(field) };
      }
    }
  }
}

function compareRevision(copy: unknown, book: unknown): WorldbookComparison | null {
  if (!isRecord(copy) || !isRecord(book)) return singleCacheConflict({ scope: 'book', change: 'shape-mismatch' });
  if (!isRecord(copy.entries) || !isRecord(book.entries)) {
    const change = fieldChange(copy, book, 'entries');
    return singleCacheConflict(change === null
      ? { scope: 'book', change: 'shape-mismatch' }
      : { scope: 'book', change, field: 'entries' });
  }

  const changes = worldbookDifferences(copy, book, copy.entries, book.entries);
  const differences: WorkshopTavernCacheConflictDifferenceV1[] = [];
  while (differences.length < WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT) {
    const next = changes.next();
    if (next.done) break;
    differences.push(next.value);
  }
  if (!differences.length) return null;
  const truncated = !changes.next().done;
  return {
    evidence: {
      status: 'recorded',
      entryCounts: { cached: Object.keys(copy.entries).length, expected: Object.keys(book.entries).length },
      differences,
      truncated,
    },
    remaining: truncated ? changes : undefined,
  };
}

/** Only two truncated reports need more work. Advance both until the shorter one ends. */
function hasFewerDifferences(candidate: WorldbookComparison, current: WorldbookComparison): boolean {
  if (!current.remaining) {
    return candidate.evidence.differences.length < current.evidence.differences.length;
  }
  if (!candidate.remaining) return true;
  while (!current.remaining.next().done) {
    if (candidate.remaining.next().done) return true;
  }
  return false;
}

/** JSON spelling distinguishes an unpaired surrogate from a literal replacement character. */
export function worldbookBodyBytes(text: string) {
  return new TextEncoder().encode(JSON.stringify(text));
}

/**
 * Late native reads still need field-level differences. Shorten only long
 * prose (including its originalData mirror) and keep the CR distinction used
 * by the editor's textarea rule. Tags distinguish literal input from proofs.
 */
export function worldbookHistoryJson(value: unknown, identify: (text: string) => string): string {
  return JSON.stringify(value, (key, field: unknown) => {
    if (key !== 'content' || typeof field !== 'string') return field;
    if (field.length < 1024) return '=' + field;
    return (field.includes('\r') ? '\r' : '#') + identify(field);
  });
}

export type AcknowledgedWorldbookWrite = Readonly<{ replaced: string; written: string }>;

/**
 * A durable revision as the exact JSON a write compares the live cache with,
 * and that JSON parsed, once proven a record whose entries are a record.
 * Nothing modifies the parsed book. It is the shape evidence that lets a
 * byte-identical cache pass without parsing anything, and the book a
 * conflicting cache is compared with.
 */
export type ParsedWorldbookBaseline = Readonly<{ json: string; book: Readonly<HostRecord> }>;

// Only baselines made here count: a historical caller's raw book can hold any keys.
const parsedBaselines = new WeakSet<ParsedWorldbookBaseline>();

/**
 * The baseline of `json` and `book`, its own `JSON.parse` result, or null
 * when that parse is not a Worldbook's shape. The caller keeps `book` from
 * every change, the native save's included.
 */
export function parsedWorldbookBaseline(json: string, book: unknown): ParsedWorldbookBaseline | null {
  if (!isRecord(book) || !isRecord(book.entries)) return null;
  const baseline = Object.freeze({ json, book });
  parsedBaselines.add(baseline);
  return baseline;
}

export function isParsedWorldbookBaseline(value: unknown): value is ParsedWorldbookBaseline {
  return typeof value === 'object' && value !== null && parsedBaselines.has(value as ParsedWorldbookBaseline);
}

/**
 * Compare one snapshot of the live cache with the durable book and, only on
 * conflict, its predecessor. `persisted` is the book, its JSON, or a parsed
 * baseline whose shape a caller already proved.
 */
export function compareWorldbookWorkingCopy(
  working: unknown,
  persisted: unknown,
  readSuperseded?: () => AcknowledgedWorldbookWrite | undefined,
): WorkshopTavernRecordedCacheConflictEvidenceV1 | null {
  const baseline = isParsedWorldbookBaseline(persisted) ? persisted : undefined;
  let copy: unknown;
  let book: unknown;
  try {
    const rawCopy = JSON.stringify(working);
    const rawBook = baseline?.json ?? (typeof persisted === 'string' ? persisted : JSON.stringify(persisted));
    if (rawCopy === undefined || rawBook === undefined) {
      return singleCacheConflict({ scope: 'book', change: 'shape-mismatch' }).evidence;
    }
    // Identical bytes parse to the baseline's proven shape.
    if (baseline !== undefined && rawCopy === rawBook) return null;
    copy = JSON.parse(rawCopy);
    if (rawCopy === rawBook && isRecord(copy) && isRecord(copy.entries)) return null;
    book = baseline?.book ?? JSON.parse(rawBook);
  } catch {
    return singleCacheConflict({ scope: 'book', change: 'uncomparable' }).evidence;
  }
  // compareRevision reads both documents without modifying either.
  const current = compareRevision(copy, book);
  if (!current) return null;
  const previous = isRecord(book) ? readSuperseded?.() : undefined;
  if (!previous) return current.evidence;
  // The final cache check must stay synchronous with submission. Digest
  // shared entry bodies only once, and only on a conflict with persistence.
  const digests = new Map<string, string>();
  const identify = (text: string) => {
    let digest = digests.get(text);
    if (digest === undefined) {
      digest = digestSha256HexSync(worldbookBodyBytes(text));
      digests.set(text, digest);
    }
    return digest;
  };
  const durable = worldbookHistoryJson(book, identify);
  if (durable !== previous.written && !sameHostValue(JSON.parse(durable), JSON.parse(previous.written))) {
    return current.evidence;
  }
  const superseded = compareRevision(JSON.parse(worldbookHistoryJson(copy, identify)), JSON.parse(previous.replaced));
  if (!superseded) return null;
  return hasFewerDifferences(superseded, current)
    ? { ...superseded.evidence, baseline: 'superseded' }
    : current.evidence;
}

export function parseCharacterWorldbookBindings(
  input: unknown,
): CharacterWorldbookBindings {
  const result = characterWorldbookBindingsSchema.safeParse(input);
  if (!result.success) {
    throw new WorkshopTavernHostError('character-bindings-invalid', 'Workshop character bindings are invalid');
  }
  return result.data;
}

export function createPersistedWorldbookStore(
  frame: TavernFrame,
  readSettings: PersistedSettingsReader = () => hostCall((signal) => readPersistedTavernSettings(frame, signal)),
): PersistedWorldbookStore {
  return Object.freeze({
    listNames: () => readSettings().pipe(
      Effect.flatMap((settings) => Effect.try({ try: () => decodePersistedWorldbookNames(settings), catch: (error) => error })),
    ),
    read: (worldbookName: string, onResponse?: TavernResponseObserver) => hostCall((signal) => (
      frame.fetchWorldbook(worldbookName, { signal, onResponse })
    )),
  });
}

/** The index decides whether the book exists; only a book it lists once is read. */
export const readWorkshopWorldbookState: (
  store: PersistedWorldbookStore,
  worldbookName: string,
  readBody?: PersistedWorldbookStore['read'],
) => Effect.Effect<WorkshopWorldbookState, unknown> = Effect.fn('tavern.read-worldbook-state')(function* (
  store: PersistedWorldbookStore,
  worldbookName: string,
  readBody: PersistedWorldbookStore['read'] = store.read,
) {
  workshopTavernWorldbookNameSchema.parse(worldbookName);
  const names = yield* store.listNames();
  const matches = names.filter((name) => name === worldbookName).length;
  if (matches === 0) return { status: 'absent' } as const;
  if (matches > 1) {
    throw new WorkshopTavernHostError('worldbook-name-duplicate', 'SillyTavern Worldbook target is ambiguous');
  }
  return {
    status: 'present',
    raw: yield* readBody(worldbookName),
  } as const;
}, thrownAsFailure);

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
    ...worldbookImplicitFields(raw),
    ...(raw.extra === undefined ? {} : { extra: raw.extra }),
  };
}

/**
 * One Workshop target entry as SillyTavern stores it, over the stored entry
 * with its UID, whose host-only fields stay. `extraOf` decides the stored
 * `extra` from the target's and the previous one; empty stores none.
 */
function rawWorldbookEntry(
  target: unknown,
  previous: ReadonlyMap<number, Readonly<Record<string, unknown>>>,
  displayIndex: unknown,
  extraOf: (extra: Readonly<Record<string, unknown>> | undefined, previousExtra: unknown) => Readonly<Record<string, unknown>>,
): Readonly<{ uid: number; entry: Record<string, unknown> }> {
  if (!isRecord(target)) throw new TypeError('Workshop Worldbook entry is invalid');
  const {
    uid, name, enabled, strategy, position, recursion, effect, extra, ...fields
  } = helperWorldbookTarget.parse({ ...target, ...worldbookImplicitFields(target) });
  const { extra: oldExtra, ...hostFields } = previous.get(uid) ?? {};
  const mergedExtra = extraOf(extra, oldExtra);
  return {
    uid,
    entry: {
      addMemo: true,
      characterFilter: { isExclude: false, names: [], tags: [] },
      ...hostFields,
      ...fields,
      uid,
      displayIndex,
      comment: name,
      disable: !enabled,
      constant: strategy.type === 'constant',
      selective: strategy.type !== 'constant',
      vectorized: strategy.type === 'vectorized',
      key: strategy.keys,
      keysecondary: strategy.keys_secondary.keys,
      selectiveLogic: WORLD_BOOK_SECONDARY_LOGIC.indexOf(strategy.keys_secondary.logic),
      scanDepth: strategy.scan_depth === 'same_as_global' ? null : strategy.scan_depth,
      position: WORLD_BOOK_POSITION_TYPES.indexOf(position.type),
      role: WORLD_BOOK_ROLES.indexOf(position.role),
      depth: position.depth,
      order: position.order,
      useProbability: true,
      excludeRecursion: recursion.prevent_incoming,
      preventRecursion: recursion.prevent_outgoing,
      delayUntilRecursion: recursion.delay_until ?? false,
      ...effect,
      ...(Object.keys(mergedExtra).length > 0 ? { extra: mergedExtra } : {}),
    },
  };
}

/**
 * A stored book with some entries rewritten in place. Each keeps its stored
 * key, UID, name, display position, `extra` and every host field Workshop
 * does not model; its behavior becomes the target's and its switch the
 * change's. A switch-only change flips the switch alone. A changed switch,
 * name or entry identity is a conflict with what the capture saw.
 */
export function rewriteWorkshopWorldbookEntriesRaw(
  currentData: unknown,
  changes: readonly Readonly<{ uid: number; expectedEnabled: boolean; enabled: boolean; entry?: unknown }>[],
): Record<string, unknown> | null {
  if (!isRecord(currentData) || !isRecord(currentData.entries)) return null;
  const stored = new Map<number, readonly [string, Readonly<Record<string, unknown>>] | null>();
  for (const [key, entry] of Object.entries(currentData.entries)) {
    if (isRecord(entry) && typeof entry.uid === 'number') {
      stored.set(entry.uid, stored.has(entry.uid) ? null : [key, entry]);
    }
  }
  // Copy only the envelope and changed entries, not every large entry body.
  const targetEntries = { ...currentData.entries };
  for (const change of changes) {
    const match = stored.get(change.uid);
    if (match == null) return null;
    const [key, current] = match;
    if (!current.disable !== change.expectedEnabled) return null;
    if (change.entry === undefined) {
      targetEntries[key] = { ...current, disable: !change.enabled };
      continue;
    }
    const { uid, entry } = rawWorldbookEntry(
      { ...(isRecord(change.entry) ? change.entry : {}), enabled: change.enabled },
      new Map([[change.uid, current]]),
      current.displayIndex,
      (_extra, previousExtra) => (isRecord(previousExtra) ? previousExtra : {}),
    );
    if (uid !== change.uid || entry.comment !== current.comment) {
      throw new TypeError('An in-place Worldbook rewrite cannot change the entry identity');
    }
    if (current.displayIndex === undefined) delete entry.displayIndex;
    targetEntries[key] = entry;
  }
  return { ...currentData, entries: targetEntries };
}

/**
 * Builds SillyTavern's save payload for an admitted Workshop target. The
 * captured raw book supplies host-only fields. Membership, display order and
 * Workshop-owned metadata come from the complete replacement.
 */
export function materializeManagedWorldbookRaw(
  targetEntries: readonly unknown[],
  expectedRaw: unknown,
): Readonly<Record<string, unknown>> {
  const book: unknown = typeof expectedRaw === 'string' ? JSON.parse(expectedRaw) : expectedRaw;
  if (book !== null && (!isRecord(book) || !isRecord(book.entries))) {
    throw new TypeError('Workshop Worldbook precondition is invalid');
  }
  const previous = new Map<number, Record<string, unknown>>();
  for (const entry of Object.values(book?.entries ?? {})) {
    if (!isRecord(entry) || typeof entry.uid !== 'number' || previous.has(entry.uid)) {
      throw new TypeError('Workshop Worldbook entry identity is invalid');
    }
    previous.set(entry.uid, entry);
  }

  const entries: Record<number, Record<string, unknown>> = {};
  for (const [displayIndex, target] of targetEntries.entries()) {
    const { uid, entry } = rawWorldbookEntry(target, previous, displayIndex, (extra, oldExtra) => {
      const retainedExtra = isRecord(oldExtra) ? { ...oldExtra } : {};
      for (const key of WORKSHOP_TAVERN_WORLD_BOOK_EXTRA_KEYS) delete retainedExtra[key];
      return { ...retainedExtra, ...extra };
    });
    if (Object.hasOwn(entries, uid)) throw new TypeError('Workshop Worldbook entry identity is duplicated');
    entries[uid] = entry;
  }
  // SillyTavern uses originalData to export the imported character book.
  // A complete replacement invalidates that copy.
  const { originalData: _originalData, ...metadata } = book ?? {};
  return { ...metadata, entries };
}

export function projectPersistedWorldbookEntries(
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
  // One malformed entry is the reader's to judge, not a failure of the whole book.
  const ordered = entries.map((entry, index) => {
    const displayIndex = isRecord(entry) ? entry.displayIndex ?? entry.uid : undefined;
    return {
      entry,
      index,
      displayIndex: typeof displayIndex === 'number' && Number.isFinite(displayIndex)
        ? displayIndex
        : Number.POSITIVE_INFINITY,
    };
  }).sort((left, right) => (
    left.displayIndex - right.displayIndex || left.index - right.index
  ));
  return Object.freeze(cloneHostValue(
    sourceWindow,
    ordered.map(({ entry }) => (isRecord(entry) ? projectPersistedWorldbookEntry(entry) : entry)),
  ));
}

/**
 * SillyTavern's Regex panel assigns a UUIDv4 in memory when the stored ID is
 * falsy. Restore the stored representation for comparison and unrelated writes.
 */
export function withoutHostAssignedRegexIds(current: unknown, persisted: unknown): unknown {
  if (!Array.isArray(current) || !Array.isArray(persisted) || current.length !== persisted.length) {
    return current;
  }
  return current.map((item: unknown, index) => {
    const stored: unknown = persisted[index];
    if (!isRecord(item) || !isRecord(stored) || stored.id
      || typeof item.id !== 'string' || !z.regexes.uuid4.test(item.id)) return item;
    const asStored: Record<string, unknown> = { ...item };
    if (Object.hasOwn(stored, 'id') && stored.id !== undefined) asStored.id = stored.id;
    else delete asStored.id;
    return asStored;
  });
}

export function readCharacterRegexesFromPayload(input: unknown): readonly unknown[] {
  if (!isRecord(input)) {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
  }
  const body = isRecord(input.data) ? input.data : input;
  const extensions = isRecord(body.extensions) ? body.extensions : undefined;
  const scopedRegexes = extensions?.regex_scripts;
  // SillyTavern reads anything but an array as no scoped Regex.
  return Array.isArray(scopedRegexes) ? scopedRegexes : [];
}

/**
 * Tavern Helper keeps a character's scripts in the card's own extension field
 * `data.extensions.tavern_helper` (`setting_field`, JS-Slash-Runner
 * `src/type/settings.ts` at cee1fb45), next to its character variables.
 */
const TAVERN_HELPER_CHARACTER_FIELD = 'tavern_helper';

function characterExtensions(input: unknown): Readonly<Record<string, unknown>> | undefined {
  if (!isRecord(input)) {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character data is unavailable');
  }
  const body = isRecord(input.data) ? input.data : input;
  return isRecord(body.extensions) ? body.extensions : undefined;
}

function characterScriptSettings(input: unknown): unknown {
  return characterExtensions(input)?.[TAVERN_HELPER_CHARACTER_FIELD];
}

/**
 * Whether SillyTavern's loaded card holds the Tavern Helper settings stored
 * in `persisted`. Helper saves a character by setting this field on the
 * loaded card and then posting the loaded card's complete extensions, Regex
 * included, to `/api/characters/edit` (`writeExtensionField`,
 * JS-Slash-Runner `src/util/tavern.ts` at 472b5b92). A loaded field that
 * differs from the stored one is therefore a save still in flight, and when
 * it lands it restores every extension it serialized. Helper loads a lazily
 * loaded card fully before it changes it, so such a card shows no save.
 */
export function loadedHelperSettingsMatch(
  character: Readonly<Record<string, unknown>>,
  persisted: unknown,
): boolean {
  if (character.shallow === true) return true;
  const loaded = characterScriptSettings(character);
  const stored = characterScriptSettings(persisted);
  if (loaded === undefined || stored === undefined) return loaded === stored;
  return samePersistedHostValue(loaded, stored);
}

/** Compare only a burst that has already queued behind an in-flight edit.
 * The last snapshot must retain every earlier change verbatim. Only runtime
 * updates to other scripts may be added. Never combine editor submissions. */
function helperSnapshot([, init]: EditRequest) {
  const body = init?.body;
  if (init?.signal || !body || typeof body !== 'object' || !('get' in body)) return;
  const raw = body.get('extensions');
  if (typeof raw !== 'string' || body.getAll('extensions').length !== 1) return;
  const extensions: unknown = JSON.parse(raw);
  if (!isRecord(extensions) || !isRecord(extensions.tavern_helper)) return;
  const { scripts, ...settings } = extensions.tavern_helper;
  if (!Array.isArray(scripts)) return;
  const fields = [...body].filter(([key]) => key !== 'extensions');
  if (fields.some(([, value]) => typeof value !== 'string')) return;
  return { scripts, rest: { fields, headers: [...new Headers(init.headers)], extensions: { ...extensions, tavern_helper: settings } } };
}

export const coversQueuedScripts: QueuedEditCoverage = (first, queued, next) => {
  try {
    const base = helperSnapshot(first);
    const before = helperSnapshot(queued);
    const after = helperSnapshot(next);
    if (!base || !before || !after || base.scripts.length !== before.scripts.length
      || before.scripts.length !== after.scripts.length
      || !sameHostValue(base.rest, before.rest) || !sameHostValue(before.rest, after.rest)) return false;
    let retained = false;
    let added = false;
    for (const [i, item] of before.scripts.entries()) {
      const original: unknown = base.scripts[i];
      const updated: unknown = after.scripts[i];
      // Each script may change in only one of the two pending snapshots.
      if (sameHostValue(original, item)) {
        if (sameHostValue(item, updated)) continue;
        added = true;
      } else {
        if (!sameHostValue(item, updated)) return false;
        retained = true;
      }
      if (!isRecord(item) || item.type !== 'script'
        || !sameHostValue(omitTavernHelperScriptRuntimeStateV1(original), omitTavernHelperScriptRuntimeStateV1(updated))) return false;
    }
    return retained && added;
  } catch {
    // Unrecognized forms are submitted individually, unchanged.
    return false;
  }
};

/** The raw script collection Helper loads for a character, or a schema failure. */
export function readCharacterScriptTrees(input: unknown): readonly unknown[] {
  const scripts = readTavernHelperCharacterScriptCollectionV1(characterExtensions(input));
  if (scripts === null) {
    throw new WorkshopTavernHostError('schema-invalid', 'Tavern Helper character scripts are incompatible');
  }
  return scripts;
}

/**
 * `/api/characters/merge-attributes` deep-merges objects and replaces arrays,
 * so a `{ scripts }` write keeps Helper's other character settings only when
 * the stored field is absent or an object. An entry-list field, which Helper
 * also reads, would be replaced together with its character variables.
 */
export function characterScriptTreesWritable(input: unknown): boolean {
  const settings = characterScriptSettings(input);
  return settings === undefined
    || (isRecord(settings) && (settings.scripts === undefined || Array.isArray(settings.scripts)));
}

/**
 * Refuses an unwritable settings field before any request. Capture reports
 * the same condition so a plan is refused before its first write; this check
 * covers a field whose shape changed after that capture.
 */
export function assertCharacterScriptTreesWritable(input: unknown): void {
  if (!characterScriptTreesWritable(input)) {
    throw new WorkshopTavernHostError('target-scripts-not-writable', 'Tavern Helper character scripts cannot be written exactly');
  }
}

/**
 * Whether two reads of one collection describe the same scripts once each
 * is loaded as Helper loads it, ignoring the state running scripts rewrite
 * and Helper persists asynchronously.
 */
export function sameCharacterScriptsIgnoringRuntimeState(
  left: readonly unknown[],
  right: readonly unknown[],
): boolean {
  const projectScript = (item: unknown, nested = false): unknown => {
    const native = nested && isRecord(item) && item.type === undefined ? { ...item, type: 'script' } : item;
    const tree = inspectTavernHelperScriptTreesV1([native])!.trees[0];
    // Failed items keep their entire raw value in CAS, including the failed field.
    return tree?.kind === 'script' ? omitTavernHelperScriptRuntimeStateV1(tree.script) : item;
  };
  const projectItem = (item: unknown): unknown => {
    if (isRecord(item) && item.type === 'folder') {
      // A failed child keeps its raw state without making a sibling's
      // transient runtime data part of the synchronization check.
      const scripts = Array.isArray(item.scripts) ? item.scripts.map(member => projectScript(member, true)) : [];
      const report = inspectTavernHelperScriptTreesV1([{ ...item, scripts: [] }])!;
      const folder = report.unusableItems.length === 0 ? report.trees[0] : undefined;
      // Folder presentation/defaults are outside the managed top-level scope.
      if (folder?.kind === 'folder' && (item.scripts === undefined || Array.isArray(item.scripts))) {
        return { ...folder, scripts };
      }
      return Array.isArray(item.scripts) ? { ...item, scripts } : item;
    }
    return projectScript(item);
  };
  return sameHostValue(left.map(projectItem), right.map(projectItem));
}

/** A collection item as the loaded/stored comparison sees it. */
type ComparedScriptItem =
  | Readonly<{ kind: 'script'; parsed: boolean; value: unknown }>
  | Readonly<{ kind: 'folder'; id: string; members: readonly ComparedScriptItem[] }>
  | Readonly<{ kind: 'raw'; value: unknown }>;

/**
 * A script as Helper loads it, without the state running scripts rewrite.
 * Workshop's observation limits play no part: they decide what a snapshot
 * can show, not whether two copies of one script agree.
 */
function compareScript(item: unknown, nested: boolean): ComparedScriptItem {
  const candidate = nested && isRecord(item) && item.type === undefined ? { ...item, type: 'script' } : item;
  const native = isRecord(candidate) && candidate.type === 'script'
    ? parseTavernHelperNativeScriptV1(candidate)
    : null;
  return native === null
    ? { kind: 'script', parsed: false, value: item }
    : { kind: 'script', parsed: true, value: omitTavernHelperScriptRuntimeStateV1(native) };
}

function compareItem(item: unknown): ComparedScriptItem {
  if (!isRecord(item) || item.type !== 'folder') {
    return isRecord(item) && item.type === 'script' ? compareScript(item, false) : { kind: 'raw', value: item };
  }
  const members = Array.isArray(item.scripts) ? item.scripts.map(member => compareScript(member, true)) : null;
  const report = inspectTavernHelperScriptTreesV1([{ ...item, scripts: [] }])!;
  const folder = report.unusableItems.length === 0 ? report.trees[0] : undefined;
  // Folder presentation/defaults are outside the managed top-level scope.
  if (folder?.kind === 'folder' && (item.scripts === undefined || members !== null)) {
    return { kind: 'folder', id: folder.id, members: members ?? [] };
  }
  return { kind: 'raw', value: members === null ? item : { ...item, scripts: members.map(comparable) } };
}

function comparable(item: ComparedScriptItem): unknown {
  return item.kind === 'folder' ? { folder: item.id, scripts: item.members.map(comparable) } : item.value;
}

/** Kind and ID, the identity Helper and the stored collection share. */
function scriptItemKey(item: unknown): string | null {
  if (!isRecord(item) || (item.type !== 'script' && item.type !== 'folder')) return null;
  const { id } = item;
  // Helper coerces a scalar ID to its string.
  if (typeof id !== 'string' && typeof id !== 'number' && typeof id !== 'boolean' && typeof id !== 'bigint') return null;
  return `${item.type}\u0000${String(id)}`;
}

const scriptFieldDifferences: Readonly<Record<string, CharacterScriptDifference>> = {
  enabled: 'enabled',
  name: 'name',
  content: 'content',
  button: 'button-enabled',
  export_with: 'export-with',
};

function scriptItemDifferences(
  loaded: ComparedScriptItem,
  stored: ComparedScriptItem,
  differences: Set<CharacterScriptDifference>,
): void {
  if (loaded.kind === 'folder' && stored.kind === 'folder') {
    const loadedKeys = loaded.members.map(member => member.kind === 'script' && member.parsed
      ? scriptItemKey(member.value) : null);
    const storedKeys = stored.members.map(member => member.kind === 'script' && member.parsed
      ? scriptItemKey(member.value) : null);
    if (!sameHostValue(loadedKeys, storedKeys)) {
      differences.add('folder-members');
      return;
    }
    loaded.members.forEach((member, index) => {
      if (!sameHostValue(comparable(member), comparable(stored.members[index]!))) {
        scriptItemDifferences(member, stored.members[index]!, differences);
      }
    });
    return;
  }
  if (loaded.kind !== 'script' || stored.kind !== 'script' || !loaded.parsed || !stored.parsed
    || !isRecord(loaded.value) || !isRecord(stored.value)) {
    differences.add('item-unparseable');
    return;
  }
  const loadedScript = loaded.value;
  const storedScript = stored.value;
  for (const field of new Set([...Object.keys(loadedScript), ...Object.keys(storedScript)])) {
    if (!sameHostValue(loadedScript[field], storedScript[field])) {
      differences.add(scriptFieldDifferences[field] ?? 'unclassified');
    }
  }
}

/**
 * How the scripts SillyTavern loaded for a card compare with the stored
 * collection. The loaded copy is compared as SillyTavern stores it: Helper
 * saves the loaded card's extensions as JSON, which drops undefined values
 * and stores non-finite numbers as null, so such values a running script
 * keeps in memory are not an unsaved edit. Each item is compared as Helper
 * loads it and without the state running scripts rewrite, which Helper
 * saves asynchronously. An item Helper cannot parse is compared whole.
 * The result carries counts and difference classes only.
 */
export function compareLoadedCharacterScripts(
  character: Readonly<Record<string, unknown>>,
  stored: readonly unknown[],
): CharacterScriptSynchronization {
  // A lazily loaded card holds only SillyTavern's list fields; with nothing
  // stored there is nothing it could hold back.
  if (character.shallow === true && stored.length > 0) return { loaded: 'missing', storedItemCount: stored.length };
  let loaded: readonly unknown[];
  try {
    loaded = JSON.parse(JSON.stringify(readCharacterScriptTrees(character))) as unknown[];
  } catch (error) {
    if (error instanceof WorkshopTavernHostError && error.reason !== 'schema-invalid') throw error;
    // Helper cannot load the field, or SillyTavern cannot store it as JSON.
    return { loaded: 'invalid', storedItemCount: stored.length };
  }
  const loadedItems = loaded.map(compareItem);
  const storedItems = stored.map(compareItem);
  const counts = { loaded: 'compared' as const, storedItemCount: stored.length, loadedItemCount: loaded.length };
  if (sameHostValue(loadedItems.map(comparable), storedItems.map(comparable))) {
    return { ...counts, differingItemCount: 0, differences: [] };
  }
  // Items that differ or exist on one side only; reordering alone moves none.
  const differences = new Set<CharacterScriptDifference>();
  if (loaded.length !== stored.length) differences.add('item-count');
  const loadedKeys = loaded.map(scriptItemKey);
  const storedKeys = stored.map(scriptItemKey);
  const unique = (keys: readonly (string | null)[], key: string | null) => (
    key !== null && keys.includes(key) && keys.indexOf(key) === keys.lastIndexOf(key)
  );
  const partners = new Map<number, number>();
  storedKeys.forEach((key, index) => {
    if (unique(storedKeys, key) && unique(loadedKeys, key)) partners.set(index, loadedKeys.indexOf(key));
  });
  const pairedLoaded = new Set(partners.values());
  // Items without a unique identity pair by position when their keys agree.
  storedKeys.forEach((key, index) => {
    if (!partners.has(index) && index < loaded.length && !pairedLoaded.has(index) && loadedKeys[index] === key) {
      partners.set(index, index);
      pairedLoaded.add(index);
    }
  });
  const unmatched = (stored.length - partners.size) + (loaded.length - pairedLoaded.size);
  if (unmatched > 0) differences.add('item-identity');
  const order = [...partners.entries()].sort(([left], [right]) => left - right).map(([, partner]) => partner);
  if (order.some((partner, index) => index > 0 && partner < order[index - 1]!)) differences.add('item-order');
  let differingItemCount = unmatched;
  for (const [index, partner] of partners) {
    if (sameHostValue(comparable(loadedItems[partner]!), comparable(storedItems[index]!))) continue;
    differingItemCount += 1;
    scriptItemDifferences(loadedItems[partner]!, storedItems[index]!, differences);
  }
  if (differences.size === 0) differences.add('unclassified');
  return {
    ...counts,
    differingItemCount,
    differences: CHARACTER_SCRIPT_DIFFERENCES.filter(difference => differences.has(difference)),
  };
}

/**
 * IDs of Helper's global and preset scripts, folders and folder members.
 * Helper rewrites a character script whose ID collides with one of them
 * (`src/panel/script/use_resolve_id_conflict.ts`), so new character script
 * IDs must avoid them.
 */
export function readTavernHelperScopeScriptIds(frame: TavernFrame): Readonly<{
  hostScriptIds: readonly string[]; hostScriptIdsComplete: boolean;
}> {
  const ids: string[] = [];
  let complete = true;
  for (const type of ['global', 'preset'] as const) {
    try {
      const trees: unknown = frame.readScriptTrees(type);
      if (Array.isArray(trees)) {
        visitTavernHelperScriptIdsV1(trees, (id) => {
          if (ids.length < WORKSHOP_TAVERN_READ_LIMITS.entries * 2) ids.push(id);
          else complete = false;
        });
      } else complete = false;
    } catch { complete = false; }
  }
  return { hostScriptIds: Object.freeze(ids), hostScriptIdsComplete: complete };
}

export function readPersistedCharacter(
  frame: TavernFrame,
  avatar: string,
  signal?: AbortSignal,
  onResponse?: TavernResponseObserver,
): Promise<unknown> {
  return frame.fetchCharacter(avatar, { signal, onResponse });
}

function decodePersistedWorldbookNames(input: unknown): readonly string[] {
  const responseResult = persistedWorldbookNamesResponseSchema.safeParse(input);
  if (!responseResult.success) {
    throw new WorkshopTavernHostError('settings-response-invalid', 'SillyTavern settings persistence was not confirmed');
  }
  const response = responseResult.data;
  return Object.freeze([...response.world_names]);
}

export function readPersistedTavernSettings(
  frame: TavernFrame,
  signal?: AbortSignal,
  onResponse?: TavernResponseObserver,
): Promise<unknown> {
  return frame.fetchSettings({ signal, onResponse });
}

/** The two settings fields used by a capture. Keep the already decoded rows
 * and drop the potentially very large settings string and preset arrays.
 * Only this owner constructs the projection. Host JSON still goes through
 * the normal decoders, including the world_names check at list access. */
export class BindingSettings {
  readonly world_names: unknown;
  readonly rows: readonly unknown[];

  constructor(response: unknown) {
    this.world_names = isRecord(response) ? response.world_names : undefined;
    this.rows = decodePersistedCharLore(response);
  }
}

/**
 * The settings document reduced to the one member binding reads use. The
 * document can hold the user's whole global Regex and script collections:
 * they are checked as JSON but never built. Text that is not one JSON object
 * is not a settings document and throws.
 */
function persistedWorldInfoSettings(settings: string): unknown {
  const member = parseJsonObjectMember(settings, 'world_info_settings');
  return member === undefined ? {} : { world_info_settings: member };
}

export function decodePersistedCharLore(input: unknown): readonly unknown[] {
  if (input instanceof BindingSettings) return input.rows;
  if (!isRecord(input) || typeof input.settings !== 'string') {
    throw new WorkshopTavernHostError('settings-response-invalid', 'SillyTavern settings persistence was not confirmed');
  }
  let decoded: unknown;
  try {
    decoded = persistedWorldInfoSettings(input.settings);
  } catch (cause) {
    throw new WorkshopTavernHostError('settings-json-invalid', 'SillyTavern settings persistence was not confirmed', { cause });
  }
  const settingsResult = persistedCharacterBindingsSchema.safeParse(decoded);
  if (!settingsResult.success) {
    throw new WorkshopTavernHostError('settings-response-invalid', 'SillyTavern settings persistence was not confirmed');
  }
  return settingsResult.data.world_info_settings.world_info.charLore ?? [];
}

export function projectPersistedAdditionalBindings(
  input: unknown,
  characterId: string,
): readonly string[] {
  return additionalBindingsFromRows(decodePersistedCharLore(input), characterId);
}

export function additionalBindingsFromRows(charLore: readonly unknown[], characterId: string): readonly string[] {
  const characterName = workshopTavernCharacterLinkKey(characterId);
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

/**
 * Every saved card link record as SillyTavern reads it: the first record of a
 * key is the one it applies, so a later duplicate links nothing. A record
 * SillyTavern could not read either is skipped.
 */
export function projectPersistedCharacterLinks(input: unknown): readonly Readonly<{
  characterKey: string;
  worldbookNames: readonly string[];
}>[] {
  const seen = new Set<string>();
  return decodePersistedCharLore(input).flatMap((record) => {
    if (!isRecord(record) || typeof record.name !== 'string' || seen.has(record.name)) return [];
    seen.add(record.name);
    const binding = persistedCharacterBindingSchema.safeParse(record);
    if (!binding.success) return [];
    return [{ characterKey: binding.data.name, worldbookNames: binding.data.extraBooks ?? [] }];
  });
}
