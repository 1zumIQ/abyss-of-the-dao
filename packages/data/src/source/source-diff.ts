import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

/**
 * A structural comparison of two exact card sources: Worldbook entries keyed
 * by their numeric ID, Regexes keyed by UUID, Tavern Helper source scripts
 * keyed by name, and the remaining card fields. Contents are compared, never
 * evaluated.
 */
const worldbookEntrySchema = z.looseObject({
  id: z.number().int(),
  comment: z.string().default(''),
  content: z.string().default(''),
});
const regexScriptSchema = z.looseObject({
  id: z.string(),
  scriptName: z.string().default(''),
  findRegex: z.string().default(''),
  replaceString: z.string().default(''),
});
const sourceScriptSchema = z.looseObject({ name: z.string().default('') });
const cardSourceSchema = z.looseObject({
  data: z.looseObject({
    character_book: z.looseObject({ entries: z.array(worldbookEntrySchema) }),
    extensions: z.looseObject({
      regex_scripts: z.array(regexScriptSchema),
      tavern_helper: z.looseObject({ scripts: z.array(sourceScriptSchema).default([]) }).optional(),
    }),
  }),
});

type Named = Readonly<{ id: string | number; name: string }>;
type Renamed = Named & Readonly<{ previousName: string }>;
type Changed = Named & Readonly<{ fields: readonly string[] }>;

export type CardSourceDiff = Readonly<{
  worldbook: Readonly<{
    added: readonly Named[];
    removed: readonly Named[];
    renamed: readonly Renamed[];
    contentChanged: readonly Named[];
    settingsChanged: readonly Changed[];
  }>;
  regex: Readonly<{
    added: readonly Named[];
    removed: readonly Named[];
    renamed: readonly Renamed[];
    /** A removed UUID whose script name reappears under a new UUID. */
    rotated: readonly Readonly<{ name: string; previousId: string; id: string }>[];
    contentChanged: readonly Named[];
    settingsChanged: readonly Changed[];
  }>;
  sourceScripts: Readonly<{ added: readonly string[]; removed: readonly string[]; changed: readonly string[] }>;
  /** Changed top-level card and `data` fields other than the compared collections. */
  fields: readonly string[];
}>;

const IDENTITY_AND_CONTENT = {
  worldbook: new Set(['id', 'comment', 'content']),
  regex: new Set(['id', 'scriptName', 'findRegex', 'replaceString']),
};

function changedKeys(left: Readonly<Record<string, unknown>>, right: Readonly<Record<string, unknown>>, ignored: ReadonlySet<string>): string[] {
  return [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .filter((key) => !ignored.has(key) && !isDeepStrictEqual(left[key], right[key]))
    .sort();
}

function diffById<T extends Readonly<Record<string, unknown>>>(
  before: readonly T[],
  after: readonly T[],
  keys: Readonly<{ id: (value: T) => string | number; name: (value: T) => string; content: (value: T) => unknown }>,
  ignored: ReadonlySet<string>,
) {
  const previous = new Map(before.map((value) => [keys.id(value), value]));
  const next = new Map(after.map((value) => [keys.id(value), value]));
  const named = (value: T): Named => ({ id: keys.id(value), name: keys.name(value) });
  const result = {
    added: after.filter((value) => !previous.has(keys.id(value))).map(named),
    removed: before.filter((value) => !next.has(keys.id(value))).map(named),
    renamed: [] as Renamed[],
    contentChanged: [] as Named[],
    settingsChanged: [] as Changed[],
  };
  for (const value of after) {
    const old = previous.get(keys.id(value));
    if (!old) continue;
    if (keys.name(old) !== keys.name(value)) result.renamed.push({ ...named(value), previousName: keys.name(old) });
    if (!isDeepStrictEqual(keys.content(old), keys.content(value))) result.contentChanged.push(named(value));
    const fields = changedKeys(old, value, ignored);
    if (fields.length > 0) result.settingsChanged.push({ ...named(value), fields });
  }
  return result;
}

const COLLECTION_FIELDS = new Set(['character_book', 'extensions']);

export function diffCardSources(fromInput: unknown, toInput: unknown): CardSourceDiff {
  const from = cardSourceSchema.parse(fromInput);
  const to = cardSourceSchema.parse(toInput);

  const worldbook = diffById(from.data.character_book.entries, to.data.character_book.entries, {
    id: (entry) => entry.id,
    name: (entry) => entry.comment,
    content: (entry) => entry.content,
  }, IDENTITY_AND_CONTENT.worldbook);
  const regexDiff = diffById(from.data.extensions.regex_scripts, to.data.extensions.regex_scripts, {
    id: (script) => script.id,
    name: (script) => script.scriptName,
    content: (script) => [script.findRegex, script.replaceString],
  }, IDENTITY_AND_CONTENT.regex);
  const rotated = regexDiff.removed.flatMap((removed) => {
    const added = regexDiff.added.find(({ name }) => name === removed.name);
    return added ? [{ name: removed.name, previousId: String(removed.id), id: String(added.id) }] : [];
  });

  const scriptsBefore = new Map((from.data.extensions.tavern_helper?.scripts ?? []).map((script) => [script.name, script]));
  const scriptsAfter = new Map((to.data.extensions.tavern_helper?.scripts ?? []).map((script) => [script.name, script]));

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
      added: [...scriptsAfter.keys()].filter((name) => !scriptsBefore.has(name)),
      removed: [...scriptsBefore.keys()].filter((name) => !scriptsAfter.has(name)),
      changed: [...scriptsAfter].filter(([name, script]) => scriptsBefore.has(name) && !isDeepStrictEqual(scriptsBefore.get(name), script))
        .map(([name]) => name),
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
