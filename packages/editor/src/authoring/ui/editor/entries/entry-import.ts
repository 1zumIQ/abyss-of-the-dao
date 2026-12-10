'use client';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import type {
  TavernJsonImportEntryCandidateV2,
  TavernJsonImportModeV1,
} from '@daoyuan/editor/domain/tavern-json-import';

import { importEntries } from '../../api/entries';
import {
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
  onPrepared: () => void,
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
      onPrepared();
    }
  }
  await Promise.all(Array.from({ length: Math.min(RESOURCE_UPLOAD_CONCURRENCY, candidates.length) }, worker));
  // Uploads finish out of order; entries are created in the file's order.
  prepared.sort((left, right) => candidates.indexOf(left.candidate) - candidates.indexOf(right.candidate));
  return { prepared, failures };
}

function cancelPrepared(prepared: readonly Prepared[]): void {
  for (const { prepared: upload } of prepared) {
    // Releasing unused uploads early is a courtesy.
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- an upload whose release fails expires on the server, and the import already reports why it stopped
    void cancelEntryContentUpload(upload.uploadIntentId).catch(() => undefined);
  }
}

/**
 * Imports parsed Tavern JSON entries. Every Regex/script resource is uploaded
 * before the Draft changes; then one import command creates the
 * Worldbook/Character entries and attaches every uploaded resource in a
 * single Draft revision. A replacement therefore removes the old entries only
 * together with all new ones, and changes nothing unless every resource
 * uploaded and attached. An append skips (and returns) the resources it could
 * not upload; if the command itself fails, nothing is appended.
 */
export async function importTavernEntries(input: Readonly<{
  draftId: string;
  mode: TavernJsonImportModeV1;
  entries: readonly TavernJsonImportEntryCandidateV2[];
  structural: (
    operation: DraftStructuralOperation,
    mutate: (expectedRevision: number) => Promise<DraftStructuralMutationResult>,
  ) => Promise<void>;
  onProgress?: (completed: number, total: number) => void;
}>): Promise<readonly TavernImportFailure[]> {
  const inline = input.entries.filter((candidate) => !isResourceCandidate(candidate));
  const resources = input.entries.filter(isResourceCandidate);
  const total = input.entries.length;
  let completed = 0;
  input.onProgress?.(completed, total);
  const { prepared, failures } = await prepareAll(
    input.draftId,
    resources,
    () => input.onProgress?.(++completed, total),
  );
  if (input.mode === 'replace' && failures.length > 0) {
    cancelPrepared(prepared);
    throw failures[0]!.error;
  }
  if (inline.length === 0 && prepared.length === 0) return failures;

  const resourceAttachments = prepared.map(({ prepared: upload }) => ({
    uploadIntentId: upload.uploadIntentId,
    ...upload.uploaded.seed,
  }));
  try {
    await input.structural('import_draft_entries', (expectedRevision) => importEntries({
      draftId: input.draftId,
      expectedRevision,
      mode: input.mode,
      entries: inline,
      resourceAttachments,
    }));
  } catch (error) {
    cancelPrepared(prepared);
    throw error;
  }
  input.onProgress?.(total, total);
  return failures;
}
