import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  WORKSHOP_ENTRY_KIND_FACTS,
  WORKSHOP_ENTRY_KINDS,
  type WorkshopEntityEntryKind,
  type WorkshopEntryKind,
  type WorkshopEntryOrderGroup,
  type WorkshopEntryOrderingKey,
  type WorkshopInstallableEntryKind,
  type WorkshopWikiDocumentedEntryKind,
} from '@daoyuan/domain/entry-content/kinds';

/**
 * Contract facts over entries. Callers pass whole entries and never branch on
 * the kind themselves; per-kind behavior belongs to the capability that
 * implements it.
 */
export type {
  WorkshopEntityEntryKind,
  WorkshopEntryOrderGroup,
  WorkshopEntryOrderingKey,
  WorkshopInstallableEntryKind,
  WorkshopWikiDocumentedEntryKind,
};

export function workshopEntryOrderingKey<Kind extends WorkshopEntryKind>(
  kind: Kind,
): typeof WORKSHOP_ENTRY_KIND_FACTS[Kind]['orderingKey'] {
  return WORKSHOP_ENTRY_KIND_FACTS[kind].orderingKey;
}

/** The persisted release-entry order group, named after its ordering. */
export function workshopEntryOrderGroup<Kind extends WorkshopEntryKind>(
  kind: Kind,
): typeof WORKSHOP_ENTRY_KIND_FACTS[Kind]['orderGroup'] {
  return WORKSHOP_ENTRY_KIND_FACTS[kind].orderGroup;
}

/** Signed archive directory of a kind's entry documents. */
export function workshopEntryArchiveDirectory(kind: WorkshopEntryKind): string {
  return WORKSHOP_ENTRY_KIND_FACTS[kind].archiveDirectory;
}

/** Archive path of one entry document in a `.dymod` package. */
export function workshopEntryArchivePath(kind: WorkshopEntryKind, entryId: string): string {
  return `${WORKSHOP_ENTRY_KIND_FACTS[kind].archiveDirectory}/${entryId}.json`;
}

/**
 * The Wiki document kind of a kind's entries: a Character entry is a
 * character, a Worldbook entry Lore; null for a kind the Wiki does not
 * document. Wiki document kinds belong to Content's Wiki Dataset; this is the
 * one mapping from Workshop entry kinds to them.
 */
export function workshopEntryWikiKind<Kind extends WorkshopEntryKind>(
  kind: Kind,
): typeof WORKSHOP_ENTRY_KIND_FACTS[Kind]['wikiKind'] & (WikiEntryKind | null) {
  return WORKSHOP_ENTRY_KIND_FACTS[kind].wikiKind;
}

/** The kinds the Wiki documents, in vocabulary order. */
export const WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS: readonly WorkshopWikiDocumentedEntryKind[] = Object.freeze(
  WORKSHOP_ENTRY_KINDS.filter((kind): kind is WorkshopWikiDocumentedEntryKind => workshopEntryWikiKind(kind) !== null),
);

/** Release order groups, in signed inventory order. */
export const WORKSHOP_ENTRY_ORDER_GROUPS: readonly WorkshopEntryOrderGroup[] = Object.freeze(
  [...new Set(Object.values(WORKSHOP_ENTRY_KIND_FACTS).map(({ orderGroup }) => orderGroup))],
);

/** Orderings of the current kinds, in signed inventory order. */
export const WORKSHOP_ENTRY_ORDERING_KEYS: readonly WorkshopEntryOrderingKey[] = Object.freeze(
  [...new Set(Object.values(WORKSHOP_ENTRY_KIND_FACTS).map(({ orderingKey }) => orderingKey))],
);

/**
 * An entry that adds a physical entry from its own content: every entry of an
 * entry-content version without operations, and every `add` entry since.
 */
export type WorkshopAddedEntry<Entry> = Exclude<Entry, Readonly<{ operation: 'replace' }>>;

/** An entry that patches an existing built-in or package entry in place. */
export type WorkshopReplacementEntry<Entry> = Extract<Entry, Readonly<{ operation: 'replace' }>>;

/**
 * Whether an entry patches an existing entry. A replacement has no body, no
 * switch, no local ID and no ordering slot of its own: those belong to its
 * target. Code that reads a body takes additions; code that installs,
 * reviews or counts entries handles both operations.
 */
export function isWorkshopReplacementEntry<Entry extends object>(
  entry: Entry,
): entry is WorkshopReplacementEntry<Entry> & Entry {
  return (entry as Readonly<{ operation?: unknown }>).operation === 'replace';
}

type IdentifiedEntry = Readonly<{ entryId: string }>;
const immutableEntryIndexes = new WeakMap<readonly IdentifiedEntry[], ReadonlyMap<string, IdentifiedEntry>>();

/** Reuse lookups only for immutable inventories, keyed by the exact array that supplied each entry. */
export function workshopEntriesById<Entry extends IdentifiedEntry>(entries: readonly Entry[]): ReadonlyMap<string, Entry> {
  const cached = immutableEntryIndexes.get(entries);
  if (cached) return cached as ReadonlyMap<string, Entry>;
  const index = new Map<string, Entry>();
  for (const entry of entries) {
    if (!index.has(entry.entryId)) index.set(entry.entryId, entry);
  }
  if (Object.isFrozen(entries)) immutableEntryIndexes.set(entries, index);
  return index;
}

/** `[entryId, entry]` pairs of the entries that add a physical entry, in key order. */
export function workshopAddedEntries<Entry extends object>(
  entries: Readonly<Record<string, Entry>>,
): [string, WorkshopAddedEntry<Entry>][] {
  return Object.entries(entries).filter(
    (pair): pair is [string, WorkshopAddedEntry<Entry> & Entry] => !isWorkshopReplacementEntry(pair[1]),
  );
}

/**
 * `[entryId, entry]` pairs of the replacements, by binary entry ID: the order
 * that breaks ties between the patches of one package.
 */
export function workshopReplacementEntries<Entry extends object>(
  entries: Readonly<Record<string, Entry>>,
): [string, WorkshopReplacementEntry<Entry>][] {
  return Object.entries(entries)
    .filter((pair): pair is [string, WorkshopReplacementEntry<Entry> & Entry] => isWorkshopReplacementEntry(pair[1]))
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
}

/**
 * Script Review must cover the code that can run. A final literal assignment
 * fixes that code for any admitted owner. An inherited or computed body
 * requires an exact baseline so another version cannot supply different code.
 */
export function requiresExactReplacementOwner(entry: Readonly<{
  type: WorkshopEntryKind;
  patch: readonly Readonly<{ op: string; path: string; value?: unknown }>[];
}>): boolean {
  if (entry.type !== 'script') return false;
  for (let index = entry.patch.length - 1; index >= 0; index--) {
    const { op, path } = entry.patch[index]!;
    if (op !== 'test' && (path === '' || path === '/content')) return op !== 'add' && op !== 'replace';
  }
  return true;
}

/** The fields that identify an entry of a kind and stay fixed under every patch. */
export function workshopEntryIdentityPointers(kind: WorkshopEntryKind): readonly string[] {
  return WORKSHOP_ENTRY_KIND_FACTS[kind].identityPointers;
}

/** The native switch of a kind's content that states the author default. */
export function workshopEntryDefaultPointer(kind: WorkshopEntryKind): string {
  return WORKSHOP_ENTRY_KIND_FACTS[kind].defaultPointer;
}

export function characterRequiresPoolInjection(content: Readonly<{
  worldbook: Readonly<{ enabled: boolean }>;
  injection?: Readonly<{ beautyRankings?: boolean; automaticEncounters?: boolean }>;
}>): boolean {
  return content.worldbook.enabled
    && (content.injection?.beautyRankings !== false || content.injection?.automaticEncounters !== false);
}

type EntityContent = Readonly<{
  displayName: string;
  worldbook: Readonly<{ id: number; enabled: boolean }>;
}>;

/**
 * A Regex or script resource reference: the entry's effective metadata
 * without its content, which lives in an immutable resource.
 */
type ResourceReferenceFacts =
  | Readonly<{ type: 'regex'; name: string; enabled: boolean; localId: string; source: object }>
  | Readonly<{ type: 'script'; name: string; enabled: boolean; source: object }>;

export type WorkshopEntryFactSource =
  | Readonly<{ type: WorkshopEntityEntryKind; content: EntityContent }>
  | Readonly<{ type: 'regex'; content: Readonly<{ id: string; scriptName: string; disabled: boolean }> }>
  | Readonly<{ type: 'script'; content: Readonly<{ name: string; enabled: boolean }> }>
  | ResourceReferenceFacts;

/** The fields the default switch reads. */
export type WorkshopEntryDefaultSource =
  | Readonly<{ type: WorkshopEntityEntryKind; content: Readonly<{ worldbook: Readonly<{ enabled: boolean }> }> }>
  | Readonly<{ type: 'regex'; content: Readonly<{ disabled: boolean }> }>
  | Readonly<{ type: 'script'; content: Readonly<{ enabled: boolean }> }>
  | ResourceReferenceFacts;

/**
 * The author default switch. The native field in each body owns it; manifests,
 * ReleaseDocuments and resolver candidates only restate this value. A
 * resource reference owns it on the reference.
 */
export function workshopEntryDefaultEnabled(entry: WorkshopEntryDefaultSource): boolean {
  if ('source' in entry) return entry.enabled;
  if (entry.type === 'regex') return !entry.content.disabled;
  if (entry.type === 'script') return entry.content.enabled;
  return entry.content.worldbook.enabled;
}

// The patch evaluator has already validated the content against this kind.
export function replacementDefaultEnabled(type: WorkshopEntryKind, content: WorkshopEntryPatchJson): boolean {
  return workshopEntryDefaultEnabled({ type, content } as WorkshopEntryDefaultSource);
}

/** Editor, submission validation and review present the same inventory to resolution. */
export function workshopCandidateEntries(entries: Readonly<Record<string, WorkshopEntryDefaultSource | Readonly<{
  type: WorkshopEntryKind;
  operation: 'replace';
  target: Readonly<{ packageId: string; entryId: string }>;
}>>>) {
  return Object.entries(entries)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([entryId, entry]) => isWorkshopReplacementEntry(entry)
      ? { entryId, kind: entry.type, operation: 'replace' as const, target: entry.target }
      : { entryId, kind: entry.type, operation: 'add' as const, defaultEnabled: workshopEntryDefaultEnabled(entry) });
}

/** The author-facing entry name shown by every surface. */
export function workshopEntryLabel(entry: WorkshopEntryFactSource): string {
  if ('source' in entry) return entry.name;
  if (entry.type === 'regex') return entry.content.scriptName;
  if (entry.type === 'script') return entry.content.name;
  return entry.content.displayName;
}

/**
 * The platform-managed local ID: the Worldbook numeric UID or the Regex UUID.
 * A script has none; its native ID is a host locator assigned at
 * installation.
 */
export function workshopEntryLocalId(entry: WorkshopEntryFactSource): number | string | null {
  if ('source' in entry) return entry.type === 'regex' ? entry.localId : null;
  if (entry.type === 'regex') return entry.content.id;
  if (entry.type === 'script') return null;
  return entry.content.worldbook.id;
}

/**
 * Worldbook and Character entries share the entity body that owns Markdown
 * content and images. Regex and script bodies reference no package resources.
 */
export function isWorkshopEntityEntryKind(kind: string): kind is WorkshopEntityEntryKind {
  return Object.hasOwn(WORKSHOP_ENTRY_KIND_FACTS, kind)
    && WORKSHOP_ENTRY_KIND_FACTS[kind as WorkshopEntryKind].entity;
}

export type WorkshopEntityEntry<Entry> = Extract<Entry, Readonly<{ type: WorkshopEntityEntryKind }>>;

export function isWorkshopEntityEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): entry is WorkshopEntityEntry<Entry> {
  return isWorkshopEntityEntryKind(entry.type);
}

/**
 * Sorted IDs of the script entries, whose presence is the sole trigger of
 * Script Review analysis and whose set every analysis stage must cover.
 */
export function workshopScriptEntryIds(
  entries: Readonly<Record<string, Readonly<{ type: WorkshopEntryKind }>>>,
): readonly string[] {
  return Object.freeze(Object.entries(entries)
    .filter(([, entry]) => entry.type === 'script')
    .map(([entryId]) => entryId)
    .sort());
}

export class UnmaterializedWorkshopEntryError extends TypeError {
  override readonly name = 'UnmaterializedWorkshopEntryError';
}

/**
 * Requires a native `{ type, content }` entry. Regex/script entries are
 * resource references in authoring carriers; code that reads native bodies is
 * typed over materialized entries, and a reference that still reaches it
 * through untyped data fails here instead of reading as an absent body.
 */
export function requireNativeWorkshopEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
  consumer: string,
): Entry {
  const body: unknown = (entry as Readonly<{ content?: unknown }>).content;
  if ('source' in entry || typeof body !== 'object' || body === null) {
    throw new UnmaterializedWorkshopEntryError(
      `${consumer} needs a materialized ${entry.type} entry, not a resource reference; materialize its resource first`,
    );
  }
  return entry;
}

type ScriptSourceEntry = Readonly<{ type: 'script'; content: Readonly<{ content: string }> }>;

/**
 * Each script entry's code, sorted by entry ID, as Script Review analyses it.
 * An added script contributes its authored code. A script replacement has no
 * body of its own: what runs is its target after the patch, so the caller
 * supplies that code through `replacementSource`, evaluated against the
 * target's exact published original. Without it a replacement cannot be
 * analysed and fails as an unmaterialized entry.
 */
export function workshopScriptEntrySources(
  entries: Readonly<Record<string, Readonly<{ type: Exclude<WorkshopEntryKind, 'script'> }> | ScriptSourceEntry>>,
  replacementSource?: (entryId: string) => string,
): readonly Readonly<{ entryId: string; content: string }>[] {
  return Object.freeze(workshopScriptEntryIds(entries).map((entryId) => {
    const candidate = entries[entryId] as ScriptSourceEntry;
    if (replacementSource !== undefined && isWorkshopReplacementEntry(candidate)) {
      return Object.freeze({ entryId, content: replacementSource(entryId) });
    }
    const entry = requireNativeWorkshopEntry(candidate, 'Script source analysis');
    return Object.freeze({ entryId, content: entry.content.content });
  }));
}

/** The members of an entry union that the Tavern host installs. */
export type WorkshopInstallableEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>> =
  Extract<Entry, Readonly<{ type: WorkshopInstallableEntryKind }>>;

/**
 * Whether the Tavern host installs the entry. Installation code (apply plans,
 * Ledgers, Previewer installation state) takes only installable entries, so it
 * never handles a kind the host does not install.
 */
export function isWorkshopInstallableEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): entry is WorkshopInstallableEntry<Entry> {
  return WORKSHOP_ENTRY_KIND_FACTS[entry.type].installable;
}

/** `[entryId, entry]` pairs of the entries the Tavern host installs, in key order. */
export function workshopInstallableEntries<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entries: Readonly<Record<string, Entry>>,
): [string, WorkshopInstallableEntry<Entry>][] {
  return Object.entries(entries).filter(
    (pair): pair is [string, WorkshopInstallableEntry<Entry>] => isWorkshopInstallableEntry(pair[1]),
  );
}

/**
 * Signed release inventory order: each order group in turn, each in its
 * ReleaseDocument order. Ledgers and plan targets written from a release keep
 * this order.
 */
export function workshopReleaseInventoryEntryIds(
  ordering: Readonly<Partial<Record<WorkshopEntryOrderingKey, readonly string[]>>>,
): readonly string[] {
  return WORKSHOP_ENTRY_ORDERING_KEYS.flatMap((key) => ordering[key] ?? []);
}

/** Review and diff list ordered additions first, then declarations by binary ID. */
export function workshopReviewEntryIds<Entry extends object>(content: Readonly<{
  entries: Readonly<Record<string, Entry>>;
  ordering: Parameters<typeof workshopReleaseInventoryEntryIds>[0];
}>): string[] {
  return [
    ...workshopReleaseInventoryEntryIds(content.ordering),
    ...workshopReplacementEntries(content.entries).map(([entryId]) => entryId),
  ];
}
