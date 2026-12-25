import { isDeepStrictEqual } from 'node:util';

import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import * as z from 'zod';

/**
 * A structural comparison of two exact card sources: Worldbook entries keyed
 * by their numeric ID, Regexes keyed by UUID, Tavern Helper source scripts
 * keyed by name, and the remaining card fields. Contents are compared, never
 * evaluated.
 */
const worldbookEntrySchema = z.looseObject({
  id: z.number().int(),
  comment: z.string().optional(),
  content: z.string().optional(),
});
const regexScriptSchema = z.looseObject({
  id: z.string(),
  scriptName: z.string().optional(),
  findRegex: z.string().optional(),
  replaceString: z.string().optional(),
});
const sourceScriptSchema = z.looseObject({ name: z.string().optional() });
const cardSourceSchema = z.looseObject({
  data: z.looseObject({
    character_book: z.looseObject({ entries: z.array(worldbookEntrySchema) }),
    extensions: z.looseObject({
      regex_scripts: z.array(regexScriptSchema),
      tavern_helper: z.looseObject({ scripts: z.array(sourceScriptSchema).optional() }).optional(),
    }),
  }),
});

type Named = Readonly<{ id: string | number; name: string }>;
type Renamed = Named & Readonly<{ previousName: string }>;
type Changed = Named & Readonly<{ fields: readonly string[] }>;

export type CardSourceDiff = ReadonlyData<ReturnType<typeof diffCardSources>>;

/** Validate the core fields, then compare the original JSON. A parsed projection can lose own keys such as __proto__. */
function assertCardSource(value: unknown): asserts value is z.input<typeof cardSourceSchema> {
  cardSourceSchema.parse(value);
}

const IDENTITY_AND_CONTENT = {
  worldbook: new Set(['id', 'comment', 'content']),
  regex: new Set(['id', 'scriptName', 'findRegex', 'replaceString']),
};

function changedKeys(left: Readonly<Record<string, unknown>>, right: Readonly<Record<string, unknown>>, ignored: ReadonlySet<string>): string[] {
  return [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .filter((key) => !ignored.has(key) && (
      !Object.hasOwn(left, key) || !Object.hasOwn(right, key) || !isDeepStrictEqual(left[key], right[key])
    ))
    .sort();
}

/**
 * Match each occurrence once. The source order breaks ties for duplicate IDs
 * or script names. Reordering distinct keys has no effect.
 */
function pairByKey<T>(before: readonly T[], after: readonly T[], keyOf: (value: T) => string | number) {
  const positions = new Map<string | number, number[]>();
  for (let index = before.length - 1; index >= 0; index--) {
    const key = keyOf(before[index]!);
    const matches = positions.get(key);
    if (matches) matches.push(index);
    else positions.set(key, [index]);
  }
  const removed = new Map(before.entries());
  const added: T[] = [];
  const pairs: [T, T][] = [];
  for (const value of after) {
    const index = positions.get(keyOf(value))?.pop();
    if (index === undefined) added.push(value);
    else {
      removed.delete(index);
      pairs.push([before[index]!, value]);
    }
  }
  return { added, removed: [...removed.values()], pairs };
}

function diffById<T extends Readonly<Record<string, unknown>>>(
  before: readonly T[],
  after: readonly T[],
  keys: Readonly<{ id: (value: T) => string | number; name: (value: T) => string; content: (value: T) => unknown }>,
  ignored: ReadonlySet<string>,
) {
  const { added, removed, pairs } = pairByKey(before, after, keys.id);
  const named = (value: T): Named => ({ id: keys.id(value), name: keys.name(value) });
  const result = {
    added: added.map(named),
    removed: removed.map(named),
    renamed: [] as Renamed[],
    contentChanged: [] as Named[],
    settingsChanged: [] as Changed[],
  };
  for (const [old, value] of pairs) {
    if (keys.name(old) !== keys.name(value)) result.renamed.push({ ...named(value), previousName: keys.name(old) });
    if (!isDeepStrictEqual(keys.content(old), keys.content(value))) result.contentChanged.push(named(value));
    const fields = changedKeys(old, value, ignored);
    if (fields.length > 0) result.settingsChanged.push({ ...named(value), fields });
  }
  return result;
}

const COLLECTION_FIELDS = new Set(['character_book', 'extensions']);

export function diffCardSources(from: unknown, to: unknown) {
  assertCardSource(from);
  assertCardSource(to);

  const worldbook = diffById(from.data.character_book.entries, to.data.character_book.entries, {
    id: (entry) => entry.id,
    name: (entry) => entry.comment ?? '',
    content: (entry) => entry.content ?? '',
  }, IDENTITY_AND_CONTENT.worldbook);
  const regexDiff = diffById(from.data.extensions.regex_scripts, to.data.extensions.regex_scripts, {
    id: (script) => script.id,
    name: (script) => script.scriptName ?? '',
    content: (script) => [script.findRegex ?? '', script.replaceString ?? ''],
  }, IDENTITY_AND_CONTENT.regex);
  const rotated = pairByKey(regexDiff.added, regexDiff.removed, ({ name }) => name).pairs
    .map(([added, removed]) => ({ name: removed.name, previousId: String(removed.id), id: String(added.id) }));

  const scriptName = (script: z.input<typeof sourceScriptSchema>) => script.name ?? '';
  const scripts = pairByKey(
    from.data.extensions.tavern_helper?.scripts ?? [],
    to.data.extensions.tavern_helper?.scripts ?? [],
    scriptName,
  );
  const scriptIdentity = new Set(['name']);

  const extensionFields = changedKeys(from.data.extensions, to.data.extensions, new Set(['regex_scripts', 'tavern_helper']))
    .map((key) => `data.extensions.${key}`);
  const helperFields = changedKeys(from.data.extensions.tavern_helper ?? {}, to.data.extensions.tavern_helper ?? {}, new Set(['scripts']))
    .map((key) => `data.extensions.tavern_helper.${key}`);
  const dataFields = changedKeys(from.data, to.data, COLLECTION_FIELDS).map((key) => `data.${key}`);
  const bookFields = changedKeys(from.data.character_book, to.data.character_book, new Set(['entries']))
    .map((key) => `data.character_book.${key}`);
  const topFields = changedKeys(from, to, new Set(['data']));

  return {
    worldbook,
    regex: { ...regexDiff, rotated },
    sourceScripts: {
      added: scripts.added.map(scriptName),
      removed: scripts.removed.map(scriptName),
      changed: scripts.pairs.flatMap(([before, after]) => (
        changedKeys(before, after, scriptIdentity).length ? [scriptName(after)] : []
      )),
    },
    fields: [...topFields, ...dataFields, ...bookFields, ...extensionFields, ...helperFields],
  };
}

/** Counts for an envelope; the full diff belongs in a run artifact. */
export function summarizeCardSourceDiff(diff: CardSourceDiff) {
  return {
    worldbook: Object.fromEntries(Object.entries(diff.worldbook).map(([key, values]) => [key, values.length])),
    regex: Object.fromEntries(Object.entries(diff.regex).map(([key, values]) => [key, values.length])),
    sourceScripts: Object.fromEntries(Object.entries(diff.sourceScripts).map(([key, values]) => [key, values.length])),
    fields: diff.fields,
  };
}
