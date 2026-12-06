import {
  isWorkshopEntryResourceReference,
  materializeWorkshopEntries,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
import { workshopEntryArchivePath } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopDraftEntry, WorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';
import { createDymodPayloadSizeCheck } from '@daoyuan/domain/dymod/payload-limits';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import { z } from 'zod';
import { materializedAuthoringDraftDataSchema, type MaterializedAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { canonicalJsonByteLength } from '@daoyuan/schema/canonical-json';

import {
  submissionContentDataSchema,
  type StoredSubmissionContentData,
  type SubmissionContentData,
} from './content';
import { submissionReleasedEntry } from './kinds';
import {
  validationSnapshotDataSchemaV3,
  validationSnapshotCodec,
  type StoredValidationSnapshotData,
  type ValidationSnapshotDataV3,
} from './validation-snapshot';

const pinnedRuleSnapshots = new WeakSet<StoredValidationSnapshotData>();
const nativeEntrySchema = materializedAuthoringDraftDataSchema.shape.entries.valueType;
const verifiedDraftOverlay = materializedAuthoringDraftDataSchema.safeExtend({
  entries: z.custom<MaterializedAuthoringDraftData['entries']>(),
});

/** Only the rule runner takes ownership of this detached, decoded DB projection. */
export function decodePinnedValidationSnapshot(input: unknown) {
  const envelope = deepFreeze(structuredClone(validationSnapshotCodec.decode(input)));
  pinnedRuleSnapshots.add(envelope.data);
  return envelope;
}

/** Count the effective submitted body, including metadata and integer normalization. */
function admitResourceEntries(): NonNullable<Parameters<typeof materializeWorkshopEntries>[3]> {
  const checkFile = createDymodPayloadSizeCheck();
  return (entryId, entry) => checkFile(
    workshopEntryArchivePath(entry.type, entryId),
    canonicalJsonByteLength(submissionReleasedEntry(entry as WorkshopDraftEntry).content),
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
  if (pinnedRuleSnapshots.has(snapshot)) {
    // Stored and native Drafts share their inline entries. Validate each replaced
    // resource at its new native boundary and recheck the aggregate Draft rules.
    for (const [id, entry] of Object.entries(draft.entries)) {
      if (isWorkshopEntryResourceReference(entry)) {
        const parsed = nativeEntrySchema.safeParse(entries[id]);
        if (!parsed.success) return validationSnapshotDataSchemaV3.parse({
          ...snapshot, draft: { schemaVersion: 3, data: { ...draft, entries } },
        });
        entries[id] = parsed.data;
      }
    }
    const composed = verifiedDraftOverlay.safeParse({ ...draft, entries });
    if (composed.success) return { ...snapshot, draft: { schemaVersion: 3, data: composed.data } };
  }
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
