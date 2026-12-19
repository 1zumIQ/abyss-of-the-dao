import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  type WorkshopAddedEntry,
  type WorkshopEntityEntryKind,
} from '@daoyuan/domain/entry-content/facts';

/**
 * Whether an entry adds a Worldbook or Character entity, whose body the
 * Editor reads. An entity replacement has no body of its own: its target
 * keeps the one its owner published.
 */
export function isAddedEntityEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): entry is Extract<WorkshopAddedEntry<Entry>, Readonly<{ type: WorkshopEntityEntryKind }>> & Entry {
  return !isWorkshopReplacementEntry(entry) && isWorkshopEntityEntry(entry);
}

/** An entry whose body the Editor reads: every addition. */
export function isAddedEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): entry is WorkshopAddedEntry<Entry> & Entry {
  return !isWorkshopReplacementEntry(entry);
}
