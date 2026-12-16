import {
  isWorkshopInstallableEntry,
  isWorkshopReplacementEntry,
  workshopAddedEntries,
  workshopInstallableEntries,
  type WorkshopAddedEntry,
  type WorkshopInstallableEntry,
} from '@daoyuan/domain/entry-content/facts';
import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';

/** A signed release entry that adds a physical entry the Tavern host installs. */
export type LocalPreviewInstallableAddedEntryV1 = WorkshopInstallableEntry<WorkshopAddedEntry<ReleaseDocumentEntry>>;

/**
 * `[entryId, entry]` pairs of a release's installable additions, in key
 * order. A replacement patches another entry in place and owns no physical
 * entry, switch or inventory slot, so installation state never lists it.
 */
export function localPreviewInstallableAddedEntriesV1(
  entries: Readonly<Record<string, ReleaseDocumentEntry>>,
): [string, LocalPreviewInstallableAddedEntryV1][] {
  return workshopInstallableEntries(Object.fromEntries(workshopAddedEntries(entries)) as Readonly<
    Record<string, WorkshopAddedEntry<ReleaseDocumentEntry>>
  >);
}

/** The installable addition a release declares under one ID, if any. */
export function localPreviewInstallableAddedEntryV1(
  entry: ReleaseDocumentEntry | undefined,
): LocalPreviewInstallableAddedEntryV1 | undefined {
  return entry === undefined || isWorkshopReplacementEntry(entry) || !isWorkshopInstallableEntry(entry)
    ? undefined
    : entry as LocalPreviewInstallableAddedEntryV1;
}

/** `[entryId, kind]` of every replacement a release declares, by binary entry ID. */
export function localPreviewReplacementEntryKindsV1(
  entries: Readonly<Record<string, ReleaseDocumentEntry>>,
): [string, ReleaseDocumentEntry['type']][] {
  return Object.entries(entries)
    .filter(([, entry]) => isWorkshopReplacementEntry(entry))
    .map(([entryId, entry]) => [entryId, entry.type] as [string, ReleaseDocumentEntry['type']])
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
}
