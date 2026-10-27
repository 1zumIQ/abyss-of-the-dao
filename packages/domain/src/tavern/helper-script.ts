import { z } from 'zod';

import {
  workshopContentNameSchema,
  workshopContentTextSchema,
} from '@daoyuan/domain/dymod/content-text';
import {
  workshopScriptDataSchemaV1,
  type ScriptEntryV1,
} from '@daoyuan/domain/dymod/content-schemas';

/**
 * Native Tavern Helper (JS-Slash-Runner) Script fields, verified against
 * `src/type/scripts.ts` at cee1fb4503679efeaba0def4d42d19eaf87bd29c. The host
 * `id` is a locator the Tavern Runtime assigns at installation; it is never a
 * Workshop entry identity, so neither direction of conversion carries it.
 */
const tavernHelperScriptButtonSchemaV1 = z.strictObject({
  name: workshopContentNameSchema,
  visible: z.boolean(),
});

export const workshopTavernHelperScriptSchemaV1 = z.strictObject({
  type: z.literal('script'),
  enabled: z.boolean(),
  name: workshopContentNameSchema,
  content: workshopContentTextSchema,
  info: workshopContentTextSchema,
  button: z.strictObject({
    enabled: z.boolean(),
    buttons: z.array(tavernHelperScriptButtonSchemaV1),
  }),
  data: workshopScriptDataSchemaV1,
  export_with: z.strictObject({
    data: z.boolean(),
    button: z.boolean(),
  }),
});

export type WorkshopTavernHelperScriptV1 = z.infer<typeof workshopTavernHelperScriptSchemaV1>;

/** Authored script fields, before Workshop text normalization and validation. */
export type TavernHelperScriptImportV1 = Omit<WorkshopTavernHelperScriptV1, 'type'>;

export type TavernHelperScriptImportFailureV1 = Readonly<{
  reason: 'folder' | 'not-script' | 'invalid-field';
  path: readonly (string | number)[];
}>;

/**
 * Top-level fields of a native `Script`. Its schema discards any other field,
 * so importers report them instead of carrying them.
 */
export const TAVERN_HELPER_SCRIPT_EXPORT_FIELDS_V1: ReadonlySet<string> = new Set([
  'type',
  'enabled',
  'name',
  'id',
  'content',
  'info',
  'button',
  'data',
  'export_with',
]);

/**
 * Native defaults apply only to absent fields. A present value of the wrong
 * type is rejected instead of being coerced or replaced by a native `catch`
 * fallback, so an import never silently changes authored behavior.
 */
const tavernHelperScriptExportSchemaV1 = z.object({
  type: z.literal('script').default('script'),
  enabled: z.boolean().default(false),
  name: z.string().default(''),
  content: z.string().default(''),
  info: z.string().default(''),
  button: z.object({
    enabled: z.boolean().default(true),
    buttons: z.array(z.object({ name: z.string(), visible: z.boolean() })).default([]),
  }).default({ enabled: true, buttons: [] }),
  data: workshopScriptDataSchemaV1.default({}),
  export_with: z.object({
    data: z.boolean().default(true),
    button: z.boolean().default(true),
  }).default({ data: true, button: true }),
});

/**
 * Reads one exported Tavern Helper script. Folders are rejected rather than
 * flattened: a folder is host organization, not one authored script.
 */
export function parseTavernHelperScriptExportV1(
  input: unknown,
): Readonly<{ success: true; script: TavernHelperScriptImportV1 }>
  | Readonly<{ success: false; failure: TavernHelperScriptImportFailureV1 }> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { success: false, failure: { reason: 'not-script', path: [] } };
  }
  if ('type' in input && input.type === 'folder') {
    return { success: false, failure: { reason: 'folder', path: ['type'] } };
  }
  if ('type' in input && input.type !== 'script') {
    return { success: false, failure: { reason: 'not-script', path: ['type'] } };
  }
  const parsed = tavernHelperScriptExportSchemaV1.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      failure: {
        reason: 'invalid-field',
        path: (parsed.error.issues[0]?.path ?? []).map(segment => (
          typeof segment === 'symbol' ? String(segment) : segment
        )),
      },
    };
  }
  const { type, ...script } = parsed.data;
  void type;
  return { success: true, script };
}

/**
 * Projects a released script onto the native host write shape. `enabled` is
 * the installed switch chosen by the reviewed plan; the entry's own `enabled`
 * is only the author default that plan starts from.
 */
export function projectScriptEntryToTavernHelperScriptV1(
  entry: ScriptEntryV1,
  enabled: boolean,
): WorkshopTavernHelperScriptV1 {
  return workshopTavernHelperScriptSchemaV1.parse({
    type: 'script',
    enabled,
    name: entry.name,
    content: entry.content,
    info: entry.info,
    button: entry.button,
    data: entry.data,
    export_with: entry.export_with,
  });
}

/**
 * One character script as Tavern Helper loads it: the native fields after its
 * own parse, with the host `id` that locates it in the character collection.
 */
export const workshopTavernObservedScriptSchemaV1 = z.strictObject({
  id: z.string().min(1).max(256),
  name: workshopContentNameSchema,
  enabled: z.boolean(),
  content: workshopContentTextSchema,
  info: workshopContentTextSchema,
  button: z.strictObject({
    enabled: z.boolean(),
    buttons: z.array(tavernHelperScriptButtonSchemaV1),
  }),
  data: workshopScriptDataSchemaV1,
  export_with: z.strictObject({
    data: z.boolean(),
    button: z.boolean(),
  }),
});

export type WorkshopTavernObservedScriptV1 = z.infer<typeof workshopTavernObservedScriptSchemaV1>;

/** A released script installed under the host `id` its Ledger records. */
export function projectScriptEntryToObservedTavernHelperScriptV1(
  entry: ScriptEntryV1,
  id: string,
  enabled: boolean,
): WorkshopTavernObservedScriptV1 {
  const { type, ...script } = projectScriptEntryToTavernHelperScriptV1(entry, enabled);
  void type;
  return workshopTavernObservedScriptSchemaV1.parse({ ...script, id });
}

/**
 * Top-level item of a character script collection, observed the way Tavern
 * Helper's `ScriptTree` parse at cee1fb45 loads it (`src/type/scripts.ts`):
 * absent fields take native defaults, `name`/`id`/`content`/`info` and button
 * names are coerced to strings, a non-object `data` becomes `{}`, a
 * non-boolean `export_with` switch becomes `true`, and unknown fields are
 * dropped. A folder keeps only the IDs that occupy the collection.
 */
export type TavernHelperScriptTreeObservationV1 =
  | Readonly<{ kind: 'script'; script: WorkshopTavernObservedScriptV1 }>
  | Readonly<{ kind: 'folder'; id: string; scriptIds: readonly string[] }>;

const HELPER_SCRIPT_INVALID = Symbol('invalid');
type NativeParse<Value> = Value | typeof HELPER_SCRIPT_INVALID;

function isNativeRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const nativeCoercedStringSchema = z.coerce.string();

/** Helper's `z.coerce.string()`, with `.default(fallback)` applied to an absent value. */
function nativeString(value: unknown, fallback: string | undefined): NativeParse<string> {
  if (value === undefined && fallback !== undefined) return fallback;
  const coerced = nativeCoercedStringSchema.safeParse(value);
  return coerced.success ? coerced.data : HELPER_SCRIPT_INVALID;
}

function nativeBoolean(value: unknown, fallback: boolean): NativeParse<boolean> {
  if (value === undefined) return fallback;
  return typeof value === 'boolean' ? value : HELPER_SCRIPT_INVALID;
}

function observeNativeScript(raw: unknown): NativeParse<WorkshopTavernObservedScriptV1> {
  if (!isNativeRecord(raw)) return HELPER_SCRIPT_INVALID;
  // Helper's `id` default is a fresh UUID on every load, never a durable locator.
  if (raw.id === undefined) return HELPER_SCRIPT_INVALID;
  const enabled = nativeBoolean(raw.enabled, false);
  const name = nativeString(raw.name, '');
  const id = nativeString(raw.id, undefined);
  const content = nativeString(raw.content, '');
  const info = nativeString(raw.info, '');
  const rawButton = raw.button === undefined ? {} : raw.button;
  if (!isNativeRecord(rawButton)) return HELPER_SCRIPT_INVALID;
  const buttonEnabled = nativeBoolean(rawButton.enabled, true);
  const rawButtons = rawButton.buttons === undefined ? [] : rawButton.buttons;
  if (!Array.isArray(rawButtons)) return HELPER_SCRIPT_INVALID;
  const buttons: Array<Readonly<{ name: string; visible: boolean }>> = [];
  for (const button of rawButtons) {
    if (!isNativeRecord(button) || typeof button.visible !== 'boolean') {
      return HELPER_SCRIPT_INVALID;
    }
    const buttonName = nativeString(button.name, undefined);
    if (buttonName === HELPER_SCRIPT_INVALID) return HELPER_SCRIPT_INVALID;
    buttons.push({ name: buttonName, visible: button.visible });
  }
  const rawExportWith = raw.export_with === undefined ? {} : raw.export_with;
  if (!isNativeRecord(rawExportWith)) return HELPER_SCRIPT_INVALID;
  if (
    enabled === HELPER_SCRIPT_INVALID
    || name === HELPER_SCRIPT_INVALID
    || id === HELPER_SCRIPT_INVALID
    || content === HELPER_SCRIPT_INVALID
    || info === HELPER_SCRIPT_INVALID
    || buttonEnabled === HELPER_SCRIPT_INVALID
  ) {
    return HELPER_SCRIPT_INVALID;
  }
  const observed = workshopTavernObservedScriptSchemaV1.safeParse({
    id,
    name,
    enabled,
    content,
    info,
    button: { enabled: buttonEnabled, buttons },
    data: isNativeRecord(raw.data) ? raw.data : {},
    export_with: {
      data: typeof rawExportWith.data === 'boolean' ? rawExportWith.data : true,
      button: typeof rawExportWith.button === 'boolean' ? rawExportWith.button : true,
    },
  });
  return observed.success ? observed.data : HELPER_SCRIPT_INVALID;
}

function observeNativeFolder(
  raw: Readonly<Record<string, unknown>>,
): NativeParse<TavernHelperScriptTreeObservationV1> {
  if (raw.id === undefined) return HELPER_SCRIPT_INVALID;
  const id = nativeString(raw.id, undefined);
  const enabled = nativeBoolean(raw.enabled, false);
  const name = nativeString(raw.name, '');
  const scripts = raw.scripts === undefined ? [] : raw.scripts;
  if (
    id === HELPER_SCRIPT_INVALID
    || enabled === HELPER_SCRIPT_INVALID
    || name === HELPER_SCRIPT_INVALID
    || (raw.icon !== undefined && typeof raw.icon !== 'string')
    || (raw.color !== undefined && typeof raw.color !== 'string')
    || !Array.isArray(scripts)
  ) {
    return HELPER_SCRIPT_INVALID;
  }
  const scriptIds: string[] = [];
  for (const nested of scripts) {
    // Folder members default their own discriminator to `script`.
    if (isNativeRecord(nested) && nested.type !== undefined && nested.type !== 'script') {
      return HELPER_SCRIPT_INVALID;
    }
    const script = observeNativeScript(nested);
    if (script === HELPER_SCRIPT_INVALID) return HELPER_SCRIPT_INVALID;
    scriptIds.push(script.id);
  }
  return Object.freeze({ kind: 'folder', id, scriptIds: Object.freeze(scriptIds) });
}

/**
 * Reads the raw collection from a character's `data.extensions` the way
 * Tavern Helper's character settings store reads it (`getSettings`,
 * `src/store/settings/character.ts` at cee1fb45): an absent `tavern_helper`
 * field or `scripts` holds no scripts, and an entry-list field is read as an
 * object. Null is a collection Helper would not load as stored: a field it
 * cannot read, or pre-`tavern_helper` fields (`TavernHelper_scripts`,
 * `TavernHelper_characterScriptVariables`) that Helper first migrates.
 */
export function readTavernHelperCharacterScriptCollectionV1(
  extensions: unknown,
): readonly unknown[] | null {
  if (extensions === undefined) return [];
  if (!isNativeRecord(extensions)) return null;
  const settings = extensions.tavern_helper;
  if (settings === undefined) {
    return extensions.TavernHelper_scripts === undefined
      && extensions.TavernHelper_characterScriptVariables === undefined
      ? []
      : null;
  }
  let record: unknown = settings;
  if (Array.isArray(settings)) {
    try {
      record = Object.fromEntries(settings as Iterable<readonly [PropertyKey, unknown]>);
    } catch {
      return null;
    }
  }
  if (!isNativeRecord(record)) return null;
  const scripts = record.scripts;
  if (scripts === undefined) return [];
  return Array.isArray(scripts) ? scripts : null;
}

/**
 * Observes a whole character collection. Tavern Helper replaces a collection
 * with any unreadable item by an empty one (`CharacterSettings.scripts`
 * `.catch([])` in `src/type/settings.ts`), so one invalid item makes the
 * collection unreadable instead of being skipped.
 */
export function observeTavernHelperScriptTreesV1(
  input: unknown,
): readonly TavernHelperScriptTreeObservationV1[] | null {
  if (!Array.isArray(input)) return null;
  const observed: TavernHelperScriptTreeObservationV1[] = [];
  for (const raw of input) {
    if (!isNativeRecord(raw)) return null;
    let item: NativeParse<TavernHelperScriptTreeObservationV1>;
    if (raw.type === 'script') {
      const script = observeNativeScript(raw);
      item = script === HELPER_SCRIPT_INVALID
        ? HELPER_SCRIPT_INVALID
        : Object.freeze({ kind: 'script', script });
    } else if (raw.type === 'folder') {
      item = observeNativeFolder(raw);
    } else {
      // The `ScriptTree` discriminated union requires an explicit type.
      item = HELPER_SCRIPT_INVALID;
    }
    if (item === HELPER_SCRIPT_INVALID) return null;
    observed.push(item);
  }
  return Object.freeze(observed);
}

/**
 * Script fields a running script rewrites through Tavern Helper's own APIs
 * after it starts: `data` (script variables, `src/function/variables.ts`),
 * `button.buttons` (`_replaceScriptButtons`) and `info` (`_replaceScriptInfo`,
 * both `src/function/script.ts`). Helper persists those writes
 * asynchronously, so they are local runtime state rather than evidence that
 * the stored collection changed. This removes them from a raw or observed
 * collection item, recursing into folder members.
 */
export function omitTavernHelperScriptRuntimeStateV1(item: unknown): unknown {
  if (!isNativeRecord(item)) return item;
  if (item.type === 'folder') {
    return {
      ...item,
      ...(Array.isArray(item.scripts)
        ? { scripts: item.scripts.map(omitTavernHelperScriptRuntimeStateV1) }
        : {}),
    };
  }
  const { data, info, button, ...rest } = item;
  void data;
  void info;
  if (!isNativeRecord(button)) {
    return button === undefined ? rest : { ...rest, button };
  }
  const { buttons, ...buttonRest } = button;
  void buttons;
  return { ...rest, button: buttonRest };
}
