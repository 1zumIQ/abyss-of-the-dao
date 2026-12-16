import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

/** How a Draft entry of one kind becomes its submitted form. */
export type SubmissionEntryKind<Kind extends WorkshopEntryKind> = Readonly<{
  /** Normalizes Tavern's string-typed integers; the schema then checks the released body. */
  releasedEntry(entry: Extract<WorkshopDraftAddedEntry, { type: Kind }>): Readonly<{ type: WorkshopEntryKind; content: unknown }>;
}>;
