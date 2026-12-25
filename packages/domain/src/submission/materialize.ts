import {
  isWorkshopEntryResourceReference,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
import { materializeWorkshopEntries } from './resource-entries';
export { materializeWorkshopEntries } from './resource-entries';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { workshopEntryArchivePath } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';
import { createDymodPayloadSizeCheck } from '@daoyuan/domain/dymod/payload-limits';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import * as z from 'zod';
import { materializedAuthoringDraftDataSchema, type MaterializedAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { canonicalJsonByteLength } from '@daoyuan/schema/canonical-json';

import {
  submissionContentDataSchema,
  type StoredSubmissionContentData,
  type SubmissionContentData,
} from './content';
import { submissionEntry } from './kinds';
import { workshopReplacementDocument, workshopEntryPatchSchema } from '@daoyuan/domain/entry-patch';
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

function submittedResourceAdmission() {
  const checkFile = createDymodPayloadSizeCheck();
  return (id: string, entry: ReturnType<typeof submissionEntry>) => {
    const document = entry.operation === 'replace' ? workshopReplacementDocument(entry) : entry.content;
    checkFile(workshopEntryArchivePath(entry.type, id), canonicalJsonByteLength(document));
  };
}

/**
 * The snapshot validation rules read: each Regex/script reference replaced by
 * its resource with the reference metadata applied. Never stored.
 */
export function materializeValidationSnapshot(
  snapshot: StoredValidationSnapshotData,
  resolver: EntryContentResolver,
): Promise<ValidationSnapshotDataV3> {
  const draft = snapshot.draft.data;
  const admit = submittedResourceAdmission();
  return runPromise(materializeWorkshopEntries(draft.entries, draft.contentVersion, resolver, (id, entry) => {
    admit(id, submissionEntry(entry));
    return entry;
  }).pipe(
    Effect.map((entries) => validationSnapshotWith(snapshot, entries)),
  ));
}

function validationSnapshotWith(
  snapshot: StoredValidationSnapshotData,
  entries: Record<string, unknown>,
): ValidationSnapshotDataV3 {
  const draft = snapshot.draft.data;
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
export function materializeSubmittedEntries(
  entries: StoredSubmissionContentData['entries'],
  contentVersion: WorkshopEntryContentVersion,
  resolver: EntryContentResolver,
) {
  const admit = submittedResourceAdmission();
  return materializeWorkshopEntries(entries, contentVersion, resolver, (id, native) => {
    const entry = submissionEntry(native);
    if (entry.operation === 'replace') workshopEntryPatchSchema.parse(entry.patch);
    admit(id, entry);
    return entry;
  });
}

/**
 * Native SubmissionContent for consumers that need complete entries (Script
 * Review, compilation, ReleaseDocument projection).
 */
export function materializeSubmissionContent(
  content: StoredSubmissionContentData,
  resolver: EntryContentResolver,
): Promise<SubmissionContentData> {
  return runPromise(materializeSubmittedEntries(content.entries, content.contentVersion, resolver).pipe(
    Effect.map((entries) => submissionContentDataSchema.parse({ ...content, entries })),
  ));
}
