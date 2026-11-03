'use client';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import type {
  TavernJsonImportEntryCandidateV2,
  TavernJsonImportModeV1,
} from '@daoyuan/editor/domain/tavern-json-import';

import { deleteEntries, importEntries } from '../../api/entries';
import {
  attachCreatedEntryContent,
  cancelEntryContentUpload,
  entryContentNativeJson,
  prepareEntryContent,
  type EntryContentImportCandidate,
  type PreparedEntryContent,
} from '../../api/entry-content-upload';
import type { DraftStructuralMutationResult, DraftStructuralOperation } from '../../state/draft-mutation-coordinator';

/** Concurrent resource uploads of one import. */
const RESOURCE_UPLOAD_CONCURRENCY = 4;

/** A Regex/script entry that an import could not create. */
export type TavernImportFailure = Readonly<{
  candidate: EntryContentImportCandidate;
  error: unknown;
}>;

type Prepared = Readonly<{ candidate: EntryContentImportCandidate; prepared: PreparedEntryContent }>;

function isResourceCandidate(candidate: TavernJsonImportEntryCandidateV2): candidate is EntryContentImportCandidate {
  return isWorkshopEntryResourceKind(candidate.type);
}

/** The Regex/script name of a candidate, for listing entries an import could not create. */
export function entryContentCandidateLabel(candidate: EntryContentImportCandidate): string {
  return candidate.type === 'regex' ? candidate.content.scriptName : candidate.content.name;
}

async function prepareAll(
  draftId: string,
  candidates: readonly EntryContentImportCandidate[],
): Promise<Readonly<{ prepared: Prepared[]; failures: TavernImportFailure[] }>> {
  const prepared: Prepared[] = [];
  const failures: TavernImportFailure[] = [];
  let next = 0;
  async function worker(): Promise<void> {
    while (next < candidates.length) {
      const candidate = candidates[next++]!;
      try {
        prepared.push({
          candidate,
          prepared: await prepareEntryContent({
            draftId,
            resourceKind: candidate.type,
            nativeJson: entryContentNativeJson(candidate),
          }),
        });
      } catch (error) {
        failures.push({ candidate, error });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(RESOURCE_UPLOAD_CONCURRENCY, candidates.length) }, worker));
  // Uploads finish out of order; attach in the file's order.
  prepared.sort((left, right) => candidates.indexOf(left.candidate) - candidates.indexOf(right.candidate));
  return { prepared, failures };
}

function cancelPrepared(prepared: readonly Prepared[]): void {
  for (const { prepared: upload } of prepared) {
    void cancelEntryContentUpload(upload.uploadIntentId).catch(() => undefined);
  }
}

/**
 * Imports parsed Tavern JSON entries. Every Regex/script resource is uploaded
 * before the Draft changes; Worldbook/Character entries are imported in one
 * command, then each resource becomes an entry by its own attachment. A
 * replacement changes nothing unless every resource uploaded; an append keeps
 * the entries it created and returns the resources it could not create.
 */
export async function importTavernEntries(input: Readonly<{
  draftId: string;
  mode: TavernJsonImportModeV1;
  entries: readonly TavernJsonImportEntryCandidateV2[];
  existingEntryIds: readonly string[];
  structural: (
    operation: DraftStructuralOperation,
    mutate: (expectedRevision: number) => Promise<DraftStructuralMutationResult>,
  ) => Promise<void>;
  onProgress?: (completed: number, total: number) => void;
}>): Promise<readonly TavernImportFailure[]> {
  const inline = input.entries.filter((candidate) => !isResourceCandidate(candidate));
  const resources = input.entries.filter(isResourceCandidate);
  const total = input.entries.length;
  input.onProgress?.(0, total);
  const { prepared, failures } = await prepareAll(input.draftId, resources);
  if (input.mode === 'replace' && failures.length > 0) {
    cancelPrepared(prepared);
    throw failures[0]!.error;
  }

  try {
    if (inline.length > 0) {
      await input.structural('import_draft_entries', (expectedRevision) => importEntries({
        draftId: input.draftId,
        expectedRevision,
        mode: input.mode,
        entries: inline,
      }));
    } else if (input.mode === 'replace' && input.existingEntryIds.length > 0) {
      await input.structural('delete_draft_entries', (expectedRevision) => deleteEntries({
        draftId: input.draftId,
        expectedRevision,
        entryIds: input.existingEntryIds,
      }));
    }
  } catch (error) {
    cancelPrepared(prepared);
    throw error;
  }

  let completed = inline.length;
  input.onProgress?.(completed, total);
  for (const { candidate, prepared: upload } of prepared) {
    try {
      await input.structural('attach_entry_content', (expectedRevision) => attachCreatedEntryContent({
        prepared: upload,
        draftId: input.draftId,
        expectedRevision,
      }));
    } catch (error) {
      failures.push({ candidate, error });
    }
    input.onProgress?.(++completed, total);
  }
  return failures;
}
