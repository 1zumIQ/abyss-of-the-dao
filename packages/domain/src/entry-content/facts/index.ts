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

/** Each script entry's authored code, sorted by entry ID, as Script Review analyses it. */
export function workshopScriptEntrySources(
  entries: Readonly<Record<string, Readonly<{ type: Exclude<WorkshopEntryKind, 'script'> }> | ScriptSourceEntry>>,
): readonly Readonly<{ entryId: string; content: string }>[] {
  return Object.freeze(workshopScriptEntryIds(entries).map((entryId) => {
    const entry = requireNativeWorkshopEntry(entries[entryId] as ScriptSourceEntry, 'Script source analysis');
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
