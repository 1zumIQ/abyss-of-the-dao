import { workshopReplacementDocument } from '@daoyuan/domain/entry-patch';
import {
  isWorkshopInstallableEntry,
  isWorkshopReplacementEntry,
  type WorkshopAddedEntry,
  type WorkshopInstallableEntry,
} from '@daoyuan/domain/entry-content/facts';
import type { ReplacementDeclaration } from '@daoyuan/domain/resolution/replacement-targets';
import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';

/** A signed release entry that adds a physical entry the Tavern host installs. */
export type LocalPreviewInstallableAddedEntryV1 = WorkshopInstallableEntry<WorkshopAddedEntry<ReleaseDocumentEntry>>;

export function partitionPreviewReleaseEntries(entries: Readonly<Record<string, ReleaseDocumentEntry>>) {
  const installable: [string, LocalPreviewInstallableAddedEntryV1][] = [];
  const replacements: ReplacementDeclaration[] = [];
  const all = Object.entries(entries);
  for (const [entryId, entry] of all) {
    if (isWorkshopReplacementEntry(entry)) {
      replacements.push({ entryId, kind: entry.type, ...workshopReplacementDocument(entry) });
    } else if (isWorkshopInstallableEntry(entry)) {
      installable.push([entryId, entry]);
    }
  }
  return { count: all.length, installable, replacements: Object.freeze(replacements) };
}

/** The installable addition a release declares under one ID, if any. */
export function localPreviewInstallableAddedEntryV1(
  entry: ReleaseDocumentEntry | undefined,
): LocalPreviewInstallableAddedEntryV1 | undefined {
  return entry === undefined || isWorkshopReplacementEntry(entry) || !isWorkshopInstallableEntry(entry)
    ? undefined
    : entry as LocalPreviewInstallableAddedEntryV1;
}
