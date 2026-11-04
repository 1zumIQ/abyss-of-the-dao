import {
  materializeWorkshopEntries,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
import { workshopEntryArchivePath } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';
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
 * Native SubmissionContent for consumers that need complete entries (Script
 * Review, compilation, ReleaseDocument projection). Resources hold Draft-form
 * bodies; they take their submitted form exactly as inline Draft entries do.
 */
export async function materializeSubmissionContent(
  content: StoredSubmissionContentData,
  resolver: EntryContentResolver,
): Promise<SubmissionContentData> {
  const entries = await materializeWorkshopEntries(content.entries, content.contentVersion, resolver, admitResourceEntries());
  return submissionContentDataSchema.parse({
    ...content,
    entries: Object.fromEntries(Object.entries(entries).map(([entryId, entry]) => [
      entryId,
      'source' in content.entries[entryId]! ? submissionReleasedEntry(entry as never) : entry,
    ])),
  });
}
