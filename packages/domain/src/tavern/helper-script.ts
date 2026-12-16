import { z } from 'zod';

import {
  workshopContentNameSchema,
  workshopContentTextSchema,
} from '@daoyuan/domain/dymod/content-text';
import { workshopScriptDataSchemaV1, type ScriptEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { boundedIdentifierSchema } from './host-primitives';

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

/** The bound host ID and live switch are not part of a built-in script's original. */
export function builtinScriptOriginal<T extends Readonly<Record<string, unknown>>>(record: T, defaultEnabled: boolean) {
  const { id: _id, ...body } = record;
  return { ...body, enabled: defaultEnabled };
}

/** A released script installed under the host `id` its Ledger records. */
export function projectScriptEntryToObservedTavernHelperScriptV1(
  entry: ScriptEntryV1,
  id: string,
  enabled: boolean,
): WorkshopTavernObservedScriptV1 {
  const { type, ...script } = projectScriptEntryToTavernHelperScriptV1(entry, enabled);
  // Projection already validated the script. Installation supplies only its host ID.
  return { id: workshopTavernObservedScriptSchemaV1.shape.id.parse(id), ...script };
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

function isNativeRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Safe locators only. Raw items stay in the captured array, including unknown fields. */
export type TavernHelperUnusableScriptV1 = Readonly<{
  position: number;
  id: string | null;
  name: string | null;
  enabled: boolean | null;
}>;

const stableNativeIdSchema = z.unknown().refine(value => value !== undefined, 'A stable script ID is required')
  .pipe(z.coerce.string());
const nativeIdSchema = stableNativeIdSchema.pipe(workshopTavernObservedScriptSchemaV1.shape.id);
const diagnosticIdSchema = stableNativeIdSchema.pipe(boundedIdentifierSchema);
const readableTextSchema = z.coerce.string();
const nativeScriptSchema = z.object({
  type: z.literal('script').default('script'),
  id: stableNativeIdSchema,
  enabled: z.boolean().default(false),
  name: z.coerce.string().default(''),
  content: z.coerce.string().default(''),
  info: z.coerce.string().default(''),
  button: z.object({
    enabled: z.boolean().default(true),
    buttons: z.array(z.object({
      name: z.coerce.string(), visible: z.boolean(),
    })).default([]),
  }).default({ enabled: true, buttons: [] }),
  data: z.record(z.string(), z.unknown()).default({}).catch({}),
  export_with: z.object({
    data: z.boolean().catch(true), button: z.boolean().catch(true),
  }).default({ data: true, button: true }),
});
const nativeFolderSchema = z.object({
  type: z.literal('folder').default('folder'),
  id: stableNativeIdSchema,
  enabled: z.boolean().default(false), name: z.coerce.string().default(''),
  icon: z.string().optional(), color: z.string().optional(),
  scripts: z.array(z.unknown()).default([]),
});

export type TavernHelperNativeScriptV1 = z.infer<typeof nativeScriptSchema>;

/**
 * One script item as Tavern Helper's own `Script` parse loads it: native
 * defaults and coercions, unknown fields dropped, and none of Workshop's
 * observation limits. Null when Helper's parse rejects the item.
 */
export function parseTavernHelperNativeScriptV1(input: unknown): TavernHelperNativeScriptV1 | null {
  const parsed = nativeScriptSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

function readableScriptText(value: unknown, limit: number): string | null {
  if (value === undefined || typeof value === 'object' || typeof value === 'function') return null;
  const parsed = readableTextSchema.safeParse(value);
  return parsed.success ? parsed.data.replace(/[\p{Cc}\p{Cs}]/gu, '').slice(0, limit)
    .replace(/[\ud800-\udbff]$/u, '') : null;
}

/** Only top-level scripts are writable. All other IDs still occupy the namespace. */
export function visitTavernHelperScriptIdsV1(
  input: readonly unknown[],
  visit: (id: string, writableIndex: number | null) => void,
): void {
  const add = (raw: unknown, index: number | null) => {
    if (!isNativeRecord(raw)) return;
    const id = stableNativeIdSchema.safeParse(raw.id);
    if (id.success) visit(id.data, index);
  };
  input.forEach((raw, index) => {
    if (!isNativeRecord(raw)) return;
    add(raw, raw.type === 'script' ? index : null);
    if (Array.isArray(raw.scripts)) raw.scripts.forEach(item => add(item, null));
  });
}

export function collectTavernHelperScriptIdsV1(input: readonly unknown[]): readonly string[] {
  const ids: string[] = [];
  visitTavernHelperScriptIdsV1(input, id => ids.push(id));
  return ids;
}

export type TavernHelperScriptObservationReportV1 = Readonly<{
  trees: readonly TavernHelperScriptTreeObservationV1[];
  unusableItems: readonly TavernHelperUnusableScriptV1[];
  /** Whether Helper can accept the collection without changing any failed raw item. */
  activationSafe: boolean;
}>;

/** Native storage accepts values (such as lone surrogates) excluded from snapshot JSON. */
function sameScriptValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, index) => sameScriptValue(value, right[index]));
  }
  if (!isNativeRecord(left) || !isNativeRecord(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key)
    && sameScriptValue(left[key], right[key]));
}

/** Parse each stored item independently; neither a sibling nor a folder member short-circuits it. */
export function inspectTavernHelperScriptTreesV1(input: unknown): TavernHelperScriptObservationReportV1 | null {
  if (!Array.isArray(input)) return null;
  const trees: TavernHelperScriptTreeObservationV1[] = [];
  const unusableItems: TavernHelperUnusableScriptV1[] = [];
  let activationSafe = true;
  const fail = (raw: unknown, position: number) => {
    const record = isNativeRecord(raw) ? raw : {};
    const id = diagnosticIdSchema.safeParse(record.id);
    unusableItems.push({ position, id: id.success ? id.data : null,
      name: readableScriptText(record.name, 160),
      enabled: typeof record.enabled === 'boolean' ? record.enabled : null });
  };
  const script = (raw: unknown, position: number, nativeMembers?: TavernHelperNativeScriptV1[]) => {
    const parsed = nativeScriptSchema.safeParse(raw);
    if (!parsed.success) {
      activationSafe = false; fail(raw, position); return null;
    }
    nativeMembers?.push(parsed.data);
    const { type, ...native } = parsed.data;
    try {
      const observed = workshopTavernObservedScriptSchemaV1.parse(native);
      // Non-JSON fields are checked per item, like observation limits.
      requireCanonicalJson(observed);
      return observed;
    } catch {
      // Observation limits are independent from native acceptance. A failed
      // raw item must also survive Helper's own asynchronous save unchanged.
      activationSafe &&= sameScriptValue(raw, parsed.data);
      fail(raw, position); return null;
    }
  };
  input.forEach((raw: unknown, index: number) => {
    const position = index + 1;
    if (!isNativeRecord(raw) || (raw.type !== 'script' && raw.type !== 'folder')) {
      activationSafe = false;
      fail(raw, position); return;
    }
    if (raw.type === 'script') {
      const observed = script(raw, position);
      if (observed) trees.push({ kind: 'script', script: observed });
      return;
    }
    const folder = nativeFolderSchema.safeParse(raw);
    if (!folder.success) { activationSafe = false; fail(raw, position); }
    const members = Array.isArray(raw.scripts) ? raw.scripts : [];
    const id = nativeIdSchema.safeParse(raw.id);
    const nativeMembers: TavernHelperNativeScriptV1[] | undefined = !id.success && folder.success ? [] : undefined;
    members.forEach((member: unknown) => { script(member, position, nativeMembers); });
    if (nativeMembers && folder.success) {
      activationSafe &&= folder.data.icon !== undefined && folder.data.color !== undefined
        && sameScriptValue(raw, { ...folder.data, scripts: nativeMembers });
      fail(raw, position);
    }
    if (id.success) trees.push({ kind: 'folder', id: id.data, scriptIds: collectTavernHelperScriptIdsV1(members) });
  });
  return { trees: Object.freeze(trees), unusableItems: Object.freeze(unusableItems), activationSafe };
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
 * Parsed observations only. Item failures are available from the report;
 * null means the collection itself is not an array, never an invalid sibling.
 */
export function observeTavernHelperScriptTreesV1(
  input: unknown,
): readonly TavernHelperScriptTreeObservationV1[] | null {
  return inspectTavernHelperScriptTreesV1(input)?.trees ?? null;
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
  if (!isNativeRecord(button)) {
    return button === undefined ? rest : { ...rest, button };
  }
  const { buttons, ...buttonRest } = button;
  return { ...rest, button: buttonRest };
}
