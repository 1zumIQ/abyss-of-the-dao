import {
  WORKSHOP_ENTRY_ORDERING_KEYS,
  workshopEntryOrderingKey,
  workshopReleaseInventoryEntryIds,
  type WorkshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import type { WorkshopAuthoringEntryList } from '@daoyuan/editor/authoring/domain';
import type { TavernJsonImportExistingEntry } from '@daoyuan/editor/domain/tavern-json-import';

export type EntryListItem = WorkshopAuthoringEntryList['entries'][number];

/**
 * The name a list shows for an entry: an addition's own name, or the stable
 * identity of the entry a replacement patches, which has no name of its own.
 */
export function entryListLabel(entry: EntryListItem): string {
  return entry.operation === 'add' ? entry.label : entry.target.entryId;
}

type EntryOrderings<Value> = Readonly<Record<WorkshopEntryOrderingKey, Value>>;

export type EntryCollectionValue = EntryOrderings<readonly string[]> & Readonly<{
  entries: readonly EntryListItem[];
}>;

/** One value per entry ordering, in signed inventory order. */
export function byOrdering<Value>(value: (key: WorkshopEntryOrderingKey) => Value): EntryOrderings<Value> {
  return Object.fromEntries(WORKSHOP_ENTRY_ORDERING_KEYS.map((key) => [key, value(key)])) as EntryOrderings<Value>;
}

export function groupEntries(entries: readonly EntryListItem[]) {
  const groups = { ...byOrdering(() => [] as EntryListItem[]), replacements: [] as EntryListItem[] };
  for (const entry of entries) {
    const key = entry.operation === 'replace' ? 'replacements' : workshopEntryOrderingKey(entry.type);
    groups[key].push(entry);
  }
  return groups;
}

export function entryCollectionValue(entries: readonly EntryListItem[]): EntryCollectionValue {
  const groups = groupEntries(entries);
  return { entries, ...byOrdering(key => groups[key].map(entry => entry.entryId)) };
}

/** The editor and WebMCP see the same unsaved order, including entries added during a reload. */
export function orderedEntryItems(value: EntryCollectionValue): EntryListItem[] {
  const remaining = new Map(value.entries.map(entry => [entry.entryId, entry]));
  const ordered: EntryListItem[] = [];
  for (const id of workshopReleaseInventoryEntryIds(value)) {
    const entry = remaining.get(id);
    if (entry) ordered.push(entry);
    remaining.delete(id);
  }
  return ordered.concat([...remaining.values()]);
}

export function entryOrdersEqual(left: EntryCollectionValue, right: EntryCollectionValue): boolean {
  return WORKSHOP_ENTRY_ORDERING_KEYS.every((key) => (
    left[key].length === right[key].length
    && left[key].every((entryId, index) => entryId === right[key][index])
  ));
}

/**
 * What an import reads of the current entries. A replacement import removes
 * every one; only additions hold a local ID a new entry can collide with.
 */
export function importExistingEntries(entries: readonly EntryListItem[]): TavernJsonImportExistingEntry[] {
  return entries.map((entry) => ({
    type: entry.type,
    localId: entry.operation === 'add' ? entry.localId : null,
  }));
}
