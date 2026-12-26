import 'server-only';

import * as z from 'zod';

import { agentWorkspaceRelativePath, type AgentWorkspaceFile } from '@daoyuan/agent-runtime/workspace';
import { wikiEntryKindSchema, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  WORKSHOP_RELEASE_ENTRY_ID_PREFIX,
  WORKSHOP_UUID_PATTERN,
  workshopEntryUuid,
} from '@daoyuan/content/workshop-identity';
import { DAOYUAN_CORE_ID } from '@daoyuan/domain/card-manifest';
import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  workshopEntryWikiKind,
  type WorkshopAddedEntry,
  type WorkshopEntityEntry,
} from '@daoyuan/domain/entry-content/facts';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * The frozen source of a generation run: the character and Worldbook entries
 * of one release, copied into the Agent's workspace when the run is prepared
 * and read there by the source tools. Nothing the Agent calls can change it,
 * and a later release never reaches a run that already started.
 */

/** Where the release's source sits in the Agent's workspace. */
export const WIKI_SOURCE_ROOT = '/workspace/source';
export const WIKI_SOURCE_PACKAGE_FILE = 'PACKAGE.md';
export const WIKI_SOURCE_ENTRY_INDEX_FILE = 'entries.json';
const ENTRY_DIRECTORY = 'entries';
/** The top-level entries of the source root, which preparing a run replaces. */
export const WIKI_SOURCE_MATERIAL_ROOTS: ReadonlySet<string> = new Set([WIKI_SOURCE_PACKAGE_FILE, WIKI_SOURCE_ENTRY_INDEX_FILE, ENTRY_DIRECTORY]);

export const WIKI_SOURCE_READ_TOOL = 'read_source_entry';
export const WIKI_SOURCE_SEARCH_TOOL = 'search_source_entries';

/** One character or Worldbook entry of the release, as its author wrote it. */
export type WikiSourceEntry = Readonly<{
  /** The entry's UUID, without the release's `entry_` prefix. */
  entryId: string;
  kind: WikiEntryKind;
  name: string;
  /** The Worldbook keys that trigger the entry. */
  keys: readonly string[];
  text: string;
}>;

export type WikiGenerationSource = Readonly<{
  package: Readonly<{
    id: string;
    displayName: string;
    summary: string;
    tags: readonly string[];
    readme: string | null;
  }>;
  version: string;
  /** The game core versions the release declares it runs with; null when it names none. */
  coreRange: string | null;
  /** In release order. */
  entries: readonly WikiSourceEntry[];
}>;

type ReleaseEntry = ReleaseDocument['entries'][string];

/**
 * Whether a release entry is a Wiki subject. A replacement patches another
 * owner's entry and has no document of its own.
 */
export function isWikiSubjectEntry(entry: ReleaseEntry): entry is WorkshopEntityEntry<WorkshopAddedEntry<ReleaseEntry>> {
  return !isWorkshopReplacementEntry(entry) && isWorkshopEntityEntry(entry);
}

/**
 * One entry of a release as a run reads it; null for an entry without a Wiki
 * document or outside the release's `entry_` keys.
 */
export function wikiSourceEntry(document: Pick<ReleaseDocument, 'entries'>, releaseEntryId: string): WikiSourceEntry | null {
  const entry = document.entries[releaseEntryId];
  if (entry === undefined || !isWikiSubjectEntry(entry)) return null;
  if (!releaseEntryId.startsWith(WORKSHOP_RELEASE_ENTRY_ID_PREFIX)) return null;
  return {
    entryId: workshopEntryUuid(releaseEntryId),
    kind: workshopEntryWikiKind(entry.type),
    name: entry.content.displayName,
    keys: entry.content.worldbook.keys,
    text: entry.content.worldbook.content,
  };
}

/**
 * The SHA-256 of what the Agent reads of one entry when it writes its
 * document: kind, name, Worldbook keys and text. Images and other entry
 * fields do not enter it, so two releases whose entry differs only there
 * give the same hash, and an Agent document written from one still
 * describes the other. Stored with the Agent revisions it was written from.
 */
export function wikiSourceMaterialHash(entry: WikiSourceEntry): string {
  return canonicalJsonSha256({ kind: entry.kind, name: entry.name, keys: entry.keys, text: entry.text });
}

/** What a run reads of a release: its package facts and every entry that has a Wiki document. */
export function wikiGenerationSource(document: ReleaseDocument): WikiGenerationSource {
  const ordered = new Set([...document.ordering.worldbookOrder, ...Object.keys(document.entries)]);
  const entries: WikiSourceEntry[] = [];
  for (const releaseEntryId of ordered) {
    const entry = wikiSourceEntry(document, releaseEntryId);
    if (entry !== null) entries.push(entry);
  }
  return {
    package: {
      id: document.package.id,
      displayName: document.package.displayName,
      summary: document.summary,
      tags: document.tags,
      readme: document.readme,
    },
    version: document.package.version,
    coreRange: document.dependencies[DAOYUAN_CORE_ID] ?? null,
    entries,
  };
}

/** A canonical, directly readable path for a target or search result. */
export function wikiEntryDocumentPath(entryId: string): string {
  return `${WIKI_SOURCE_ROOT}/${entryPath(entryId)}`;
}

/** What the source index records of an entry; its text is its own file. */
const sourceIndexEntrySchema = z.object({
  entryId: z.string().regex(WORKSHOP_UUID_PATTERN),
  kind: wikiEntryKindSchema,
  name: z.string(),
  keys: z.array(z.string()),
  lines: z.number().int().nonnegative(),
});
type WikiSourceIndexEntry = z.infer<typeof sourceIndexEntrySchema>;

function entryPath(entryId: string): string {
  return `${ENTRY_DIRECTORY}/${agentWorkspaceRelativePath(entryId)}.md`;
}

function linesOf(text: string): string[] {
  return text.split(/\r\n|\n|\r/u);
}

/** The run's source as workspace files under the source root. */
export function wikiSourceMaterials(source: WikiGenerationSource): readonly AgentWorkspaceFile[] {
  const index = source.entries.map(({ entryId, kind, name, keys, text }) => ({
    entryId, path: wikiEntryDocumentPath(entryId), kind, name, keys: [...keys], lines: linesOf(text).length,
  }));
  return [
    {
      path: WIKI_SOURCE_PACKAGE_FILE,
      content: [
        `# ${source.package.displayName}`,
        '',
        `- Package: ${source.package.id}`,
        `- Release: ${source.version}`,
        `- Game core: ${source.coreRange ?? '(not declared)'}`,
        `- Tags: ${source.package.tags.join(', ') || '(none)'}`,
        '',
        '## Summary',
        '',
        source.package.summary,
        '',
        '## Readme',
        '',
        source.package.readme ?? '(none)',
        '',
      ].join('\n'),
    },
    { path: WIKI_SOURCE_ENTRY_INDEX_FILE, content: `${JSON.stringify(index)}\n` },
    ...source.entries.map(({ entryId, text }) => ({ path: entryPath(entryId), content: text })),
  ];
}

/** The workspace files the source tools read, by their path under the source root. */
export type WikiSourceReader = (path: string) => Promise<string | null>;

/** The workspace holds no source index the tools can use. */
class WikiSourceUnavailableError extends Data.TaggedError('WikiSourceUnavailableError')<{
  readonly reason: 'not_prepared' | 'index_malformed' | 'index_invalid';
  readonly cause?: unknown;
}> {
  override readonly message = 'The Wiki generation source is not prepared';
}

const readSourceIndex = Effect.fn('wiki-authoring.read-source-index')(function* (read: WikiSourceReader): Effect.fn.Return<readonly WikiSourceIndexEntry[], unknown> {
  const text = yield* portStep(() => read(WIKI_SOURCE_ENTRY_INDEX_FILE));
  if (text === null) return yield* new WikiSourceUnavailableError({ reason: 'not_prepared' });
  const index = yield* Effect.try({
    try: (): unknown => JSON.parse(text),
    // oxlint-disable-next-line daoyuan-errors/map-error-keeps-cause -- The parser's message quotes the package's own text.
    catch: () => new WikiSourceUnavailableError({ reason: 'index_malformed' }),
  });
  const parsed = z.array(sourceIndexEntrySchema).safeParse(index);
  if (!parsed.success) return yield* new WikiSourceUnavailableError({ reason: 'index_invalid', cause: parsed.error });
  return parsed.data;
});

const READ_MAX_LINES = 400;
const READ_MAX_CHARACTERS = 32_000;

export const wikiSourceReadInputSchema = z.object({
  entryId: z.string().describe('The entry\'s ID in this release'),
  startLine: z.number().int().min(1).optional().describe('First line to read, from 1; by default 1'),
  endLine: z.number().int().min(1).optional()
    .describe(`Last line to read; by default up to ${READ_MAX_LINES} lines from the first`),
});

export type WikiSourceReadResult =
  | Readonly<{ found: false; message: string }>
  | Readonly<{
    found: true;
    entryId: string;
    kind: WikiEntryKind;
    name: string;
    keys: readonly string[];
    totalLines: number;
    startLine: number;
    /** The last line returned; lower than `totalLines` when more remains. */
    endLine: number;
    text: string;
  }>;

/**
 * Reads one entry of the release, whole or by line range. A range that is too
 * long is cut at a line and says where it stopped, so the Agent continues from
 * the next line.
 */
export const readWikiSourceEntry = Effect.fn('wiki-authoring.read-wiki-source-entry')(function* (
  input: z.infer<typeof wikiSourceReadInputSchema>,
  read: WikiSourceReader,
): Effect.fn.Return<WikiSourceReadResult, unknown> {
  const entry = (yield* readSourceIndex(read)).find(({ entryId }) => entryId === input.entryId);
  const text = entry === undefined ? null : (yield* portStep(() => read(entryPath(entry.entryId))));
  if (entry === undefined || text === null) {
    return { found: false, message: `No character or Worldbook entry ${JSON.stringify(input.entryId)} in this release` };
  }
  const lines = linesOf(text);
  const startLine = Math.min(input.startLine ?? 1, lines.length);
  const lastLine = Math.min(input.endLine ?? Number.POSITIVE_INFINITY, lines.length, startLine + READ_MAX_LINES - 1);
  const taken: string[] = [];
  let characters = 0;
  for (let line = startLine; line <= lastLine; line += 1) {
    const content = lines[line - 1]!;
    // The first line is always returned, cut if it alone is too long.
    if (taken.length > 0 && characters + content.length > READ_MAX_CHARACTERS) break;
    taken.push(content.length > READ_MAX_CHARACTERS ? `${content.slice(0, READ_MAX_CHARACTERS)}…` : content);
    characters += content.length;
  }
  return {
    found: true,
    entryId: entry.entryId,
    kind: entry.kind,
    name: entry.name,
    keys: entry.keys,
    totalLines: lines.length,
    startLine,
    endLine: startLine + taken.length - 1,
    text: taken.join('\n'),
  };
});

const SEARCH_DEFAULT_RESULTS = 10;
const SEARCH_MAX_RESULTS = 30;
const SEARCH_EXCERPTS = 3;
const SEARCH_EXCERPT_CHARACTERS = 200;

export const wikiSourceSearchInputSchema = z.object({
  query: z.string().min(1).max(200)
    .describe('Words to find in entry names, keys and text; every word must occur in the entry'),
  limit: z.number().int().min(1).max(SEARCH_MAX_RESULTS).optional()
    .describe(`How many entries to return, by default ${SEARCH_DEFAULT_RESULTS}`),
});

export type WikiSourceSearchResult = Readonly<{
  results: readonly Readonly<{
    entryId: string;
    kind: WikiEntryKind;
    name: string;
    keys: readonly string[];
    path: string;
    /** Where the words occur: the name and keys identify an entry, the text only mentions. */
    matched: readonly ('name' | 'keys' | 'text')[];
    excerpts: readonly Readonly<{ line: number; text: string }>[];
  }>[];
  /** Entries that matched beyond those returned. */
  more: number;
}>;

function folded(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('zh-CN');
}

/**
 * Finds entries of the release by name, keys and text. Results are discovery
 * aids with short excerpts: the Agent reads an entry before using it as
 * evidence.
 */
export const searchWikiSourceEntries = Effect.fn('wiki-authoring.search-wiki-source-entries')(function* (
  input: z.infer<typeof wikiSourceSearchInputSchema>,
  read: WikiSourceReader,
): Effect.fn.Return<WikiSourceSearchResult, unknown> {
  const terms = [...new Set(folded(input.query).split(/\s+/u).filter(Boolean))];
  if (terms.length === 0) return { results: [], more: 0 };
  const matches: (WikiSourceSearchResult['results'][number] & Readonly<{ rank: number }>)[] = [];
  for (const entry of (yield* readSourceIndex(read))) {
    const lines = linesOf((yield* portStep(() => read(entryPath(entry.entryId)))) ?? '');
    const name = folded(entry.name);
    const keys = folded(entry.keys.join('\n'));
    const text = folded(lines.join('\n'));
    if (!terms.every((term) => name.includes(term) || keys.includes(term) || text.includes(term))) continue;
    const inName = terms.some((term) => name.includes(term));
    const inKeys = terms.some((term) => keys.includes(term));
    const excerpts: { line: number; text: string }[] = [];
    for (const [index, line] of lines.entries()) {
      if (excerpts.length === SEARCH_EXCERPTS) break;
      const at = Math.min(...terms.map((term) => folded(line).indexOf(term)).filter((position) => position !== -1));
      if (!Number.isFinite(at)) continue;
      const from = Math.max(0, at - SEARCH_EXCERPT_CHARACTERS / 4);
      excerpts.push({ line: index + 1, text: line.slice(from, from + SEARCH_EXCERPT_CHARACTERS) });
    }
    matches.push({
      entryId: entry.entryId,
      path: wikiEntryDocumentPath(entry.entryId),
      kind: entry.kind,
      name: entry.name,
      keys: entry.keys,
      matched: [...(inName ? ['name' as const] : []), ...(inKeys ? ['keys' as const] : []), ...(excerpts.length > 0 ? ['text' as const] : [])],
      excerpts,
      rank: (inName ? 4 : 0) + (inKeys ? 2 : 0) + (excerpts.length > 0 ? 1 : 0),
    });
  }
  // A stable sort keeps release order among entries that match equally.
  matches.sort((left, right) => right.rank - left.rank);
  const limit = input.limit ?? SEARCH_DEFAULT_RESULTS;
  return {
    results: matches.slice(0, limit).map(({ rank: _rank, ...result }) => result),
    more: Math.max(0, matches.length - limit),
  };
});
