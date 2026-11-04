import {
  isWorkshopEntryResourceReference,
  materializeWorkshopEntries,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
import { workshopEntryArchivePath } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopDraftEntry, WorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';
import { createDymodPayloadSizeCheck } from '@daoyuan/domain/dymod/payload-limits';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  submissionContentDataSchema,
  type StoredSubmissionContentData,
  type SubmissionContentData,
} from './content';
import { submissionReleasedEntry } from './kinds';
import {
  validationSnapshotDataSchemaV3,
  type StoredValidationSnapshotData,
  type ValidationSnapshotDataV3,
} from './validation-snapshot';

const utf8Encoder = new TextEncoder();

/** Count the effective submitted body, including metadata and integer normalization. */
function admitResourceEntries(): NonNullable<Parameters<typeof materializeWorkshopEntries>[3]> {
  const checkFile = createDymodPayloadSizeCheck();
  return (entryId, entry) => checkFile(
    workshopEntryArchivePath(entry.type, entryId),
    utf8Encoder.encode(requireCanonicalJson(submissionReleasedEntry(entry as WorkshopDraftEntry).content)).byteLength,
  );
}

/**
 * The snapshot validation rules read: each Regex/script reference replaced by
 * its resource with the reference metadata applied. Never stored.
 */
export async function materializeValidationSnapshot(
  snapshot: StoredValidationSnapshotData,
  resolver: EntryContentResolver,
): Promise<ValidationSnapshotDataV3> {
  const draft = snapshot.draft.data;
  const entries = await materializeWorkshopEntries(draft.entries, draft.contentVersion, resolver, admitResourceEntries());
  return validationSnapshotDataSchemaV3.parse({
    ...snapshot,
    draft: { schemaVersion: 3, data: { ...draft, entries } },
  });
}

/**
 * The submitted form of stored entries. Resources hold Draft-form bodies; they
 * take their submitted form exactly as inline Draft entries do. Inline stored
 * entries are already submitted.
 */
export async function materializeSubmittedEntries<Entry extends Readonly<{ type: string }>>(
  entries: Readonly<Record<string, Entry>>,
  contentVersion: WorkshopEntryContentVersion,
  resolver: EntryContentResolver,
  admitResourceEntry?: Parameters<typeof materializeWorkshopEntries>[3],
): Promise<Record<string, unknown>> {
  const materialized = await materializeWorkshopEntries(entries, contentVersion, resolver, admitResourceEntry);
  return Object.fromEntries(Object.entries(materialized).map(([entryId, entry]) => [
    entryId,
    isWorkshopEntryResourceReference(entries[entryId]) ? submissionReleasedEntry(entry as never) : entry,
  ]));
}

/**
 * Native SubmissionContent for consumers that need complete entries (Script
 * Review, compilation, ReleaseDocument projection).
 */
export async function materializeSubmissionContent(
  content: StoredSubmissionContentData,
  resolver: EntryContentResolver,
): Promise<SubmissionContentData> {
  return submissionContentDataSchema.parse({
    ...content,
    entries: await materializeSubmittedEntries(content.entries, content.contentVersion, resolver, admitResourceEntries()),
  });
}
