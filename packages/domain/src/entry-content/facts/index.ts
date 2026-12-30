import type { WorkshopEntryContent, WorkshopNativeBody } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchJson, WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  ENTITY_PATCH_IDENTITY_POINTERS,
  WORKSHOP_ENTRY_KIND_FACTS,
  WORKSHOP_ENTRY_KINDS,
  type WorkshopEntityEntryKind,
  type WorkshopEntryKind,
  type WorkshopEntryOrderGroup,
  type WorkshopEntryOrderingKey,
  type WorkshopInstallableEntryKind,
  type WorkshopWikiDocumentedEntryKind,
} from '@daoyuan/domain/entry-content/kinds';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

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

/** The live entity kinds used by the installed-entry index. */
export const WORKSHOP_ENTITY_ENTRY_KINDS = Object.freeze(WORKSHOP_ENTRY_KINDS.filter(isWorkshopEntityEntryKind));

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
  return 'operation' in entry && entry.operation === 'replace';
}

/** An addition has its own body, unlike a patch of another entry. */
export function isWorkshopAddedEntry<Entry extends object>(
  entry: Entry,
): entry is WorkshopAddedEntry<Entry> & Entry {
  return !isWorkshopReplacementEntry(entry);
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
    (pair): pair is [string, WorkshopAddedEntry<Entry> & Entry] => isWorkshopAddedEntry(pair[1]),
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
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right));
}

/**
 * Script Review must cover the code that can run. A complete root or `/content`
 * replacement supplies the final script body for every admitted owner. An
 * inherited or nested body requires an exact baseline so another version
 * cannot supply different code.
 */
export function requiresExactReplacementOwner(entry: Readonly<{
  type: WorkshopEntryKind;
  patch?: readonly Readonly<{ op: string; path: string; value?: unknown }>[] | undefined;
}>): boolean {
  if (entry.type !== 'script') return false;
  const patch = entry.patch ?? [];
  for (let index = patch.length - 1; index >= 0; index--) {
    const { op, path } = patch[index]!;
    if (op !== 'test' && (path === '' || path === '/content')) return op !== 'add' && op !== 'replace';
  }
  return true;
}

/** The fields that identify an entry of a kind and stay fixed under every patch. */
export function workshopEntryIdentityPointers(kind: WorkshopEntryKind): readonly string[] {
  const facts = WORKSHOP_ENTRY_KIND_FACTS[kind];
  return facts.entity ? ENTITY_PATCH_IDENTITY_POINTERS : facts.identityPointers;
}

/** The native switch of a kind's content that states the author default. */
export function workshopEntryDefaultPointer(kind: WorkshopEntryKind): string {
  return WORKSHOP_ENTRY_KIND_FACTS[kind].defaultPointer;
}

type EntityContent = Pick<WorkshopEntryContent<'worldbook'>, 'displayName'> & {
  worldbook: Pick<WorkshopNativeBody<'worldbook'>, 'id' | 'enabled'>;
};

/** What facts read of a stored Regex or script reference, whose whole shape the resource module owns. */
type ResourceReferenceFacts = Readonly<{ source: object; name: string; enabled: boolean }> & (
  | Readonly<{ type: 'regex'; localId: string }>
  | Readonly<{ type: 'script' }>
);

export type WorkshopEntryFactSource =
  | Readonly<{ type: WorkshopEntityEntryKind; content: EntityContent }>
  | Readonly<{ type: 'regex'; content: Pick<WorkshopNativeBody<'regex'>, 'id' | 'scriptName' | 'disabled'> }>
  | Readonly<{ type: 'script'; content: Pick<WorkshopNativeBody<'script'>, 'name' | 'enabled'> }>
  | ResourceReferenceFacts;

/**
 * The author default switch. The native field in each body owns it; manifests,
 * ReleaseDocuments and resolver candidates only restate this value. A
 * resource reference owns it on the reference.
 */
export function workshopEntryDefaultEnabled(entry: WorkshopEntryFactSource): boolean {
  if ('source' in entry) return entry.enabled;
  if (entry.type === 'regex') return !entry.content.disabled;
  if (entry.type === 'script') return entry.content.enabled;
  return entry.content.worldbook.enabled;
}

// The patch evaluator has already validated the content against this kind.
function patchedFactSource(type: WorkshopEntryKind, content: WorkshopEntryPatchJson): WorkshopEntryFactSource {
  return { type, content } as WorkshopEntryFactSource;
}

/** The effective default switch of a replacement's edited form. */
export function replacementDefaultEnabled(type: WorkshopEntryKind, content: WorkshopEntryPatchJson): boolean {
  return workshopEntryDefaultEnabled(patchedFactSource(type, content));
}

/** The name of a replacement's original or edited form. */
export function replacementLabel(type: WorkshopEntryKind, content: WorkshopEntryPatchJson): string {
  return workshopEntryLabel(patchedFactSource(type, content));
}

/** Editor, submission validation and review present the same inventory to resolution. */
export function workshopCandidateEntries(entries: Readonly<Record<string, WorkshopEntryFactSource | Readonly<{
  type: WorkshopEntryKind;
  operation: 'replace';
  target: WorkshopEntryPatchTarget;
}>>>) {
  return Object.entries(entries)
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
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

/** A Worldbook body never activates recursively, and activates nothing itself, only when both flags are set. */
export function worldbookRecursionDisabled(extensions: Readonly<{
  exclude_recursion?: unknown;
  prevent_recursion?: unknown;
}>): boolean {
  return extensions.exclude_recursion === true && extensions.prevent_recursion === true;
}

export type WorkshopEntityEntry<Entry> = Extract<Entry, Readonly<{ type: WorkshopEntityEntryKind }>>;

/** An entry whose content is the resource itself, with no Worldbook entry around it. */
export type WorkshopResourceEntry<Entry> = Exclude<Entry, WorkshopEntityEntry<Entry>>;

export function isWorkshopEntityEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): entry is WorkshopEntityEntry<Entry> {
  return isWorkshopEntityEntryKind(entry.type);
}

/** Only physical entity additions have a readable body of their own. */
export function isWorkshopEntityAddition<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): entry is WorkshopEntityEntry<WorkshopAddedEntry<Entry>> {
  return isWorkshopAddedEntry(entry) && isWorkshopEntityEntry(entry);
}

export function isWorkshopCharacterEntry<Entry extends { type: WorkshopEntryKind } | { kind: WorkshopEntryKind }>(
  entry: Entry,
): entry is Extract<Entry, { type: 'character' } | { kind: 'character' }> {
  return ('type' in entry ? entry.type : entry.kind) === 'character';
}

export function isWorkshopScriptEntry<Entry extends { type: WorkshopEntryKind }>(
  entry: Entry,
): entry is Extract<Entry, { type: 'script' }> {
  return entry.type === 'script';
}

/**
 * Sorted IDs of the script entries, whose presence is the sole trigger of
 * Script Review analysis and whose set every analysis stage must cover.
 */
export function workshopScriptEntryIds(
  entries: Readonly<Record<string, Readonly<{ type: WorkshopEntryKind }>>>,
): readonly string[] {
  return Object.freeze(Object.entries(entries)
    .filter(([, entry]) => isWorkshopScriptEntry(entry))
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
  const body = 'content' in entry ? entry.content : undefined;
  if ('source' in entry || typeof body !== 'object' || body === null) {
    throw new UnmaterializedWorkshopEntryError(
      `${consumer} needs a materialized ${entry.type} entry, not a resource reference; materialize its resource first`,
    );
  }
  return entry;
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
