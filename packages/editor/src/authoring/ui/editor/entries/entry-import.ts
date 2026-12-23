'use client';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import type {
  TavernJsonImportModeV1,
} from '@daoyuan/editor/domain/tavern-json-import';
import type { EditorImportCandidate } from '@daoyuan/editor/domain/kinds';
import * as Effect from 'effect/Effect';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { importEntries } from '../../api/entries';
import {
  cancelEntryContentUpload,
  entryContentNativeJson,
  prepareEntryContent,
  type EntryContentImportCandidate,
  type PreparedEntryContent,
} from '../../api/entry-content-upload';
import { settleAuthoringFailures } from '../../failures';
import type { DraftStructuralMutationResult, DraftStructuralOperation } from '../../state/draft-mutation-coordinator';

/** Concurrent resource uploads of one import. */
const RESOURCE_UPLOAD_CONCURRENCY = 4;

/** A Regex/script entry that an import could not create. */
export type TavernImportFailure = Readonly<{
  candidate: EntryContentImportCandidate;
  error: unknown;
}>;

type Prepared = Readonly<{ candidate: EntryContentImportCandidate; prepared: PreparedEntryContent }>;

export function isResourceCandidate(candidate: EditorImportCandidate): candidate is EntryContentImportCandidate {
  return isWorkshopEntryResourceKind(candidate.type);
}

/** Uploads every resource, keeping the file's order. One that fails leaves the others going. */
const prepareAll = Effect.fn('editor.prepare-import-resources')(function* (
  draftId: string,
  candidates: readonly EntryContentImportCandidate[],
  onPrepared: () => void,
) {
  const [prepared, failures] = yield* Effect.partition(candidates, (candidate) => settleAuthoringFailures(
    portStep(() => prepareEntryContent({
      draftId,
      resourceKind: candidate.type,
      nativeJson: entryContentNativeJson(candidate),
    })),
  ).pipe(
    Effect.map((upload): Prepared => ({ candidate, prepared: upload })),
    Effect.mapError((error): TavernImportFailure => ({ candidate, error })),
    Effect.ensuring(Effect.sync(onPrepared)),
  ), { concurrency: RESOURCE_UPLOAD_CONCURRENCY });
  return { prepared, failures };
});

function cancelPrepared(prepared: readonly Prepared[]): void {
  for (const { prepared: upload } of prepared) {
    // Releasing unused uploads early is a courtesy: an upload whose release
    // fails expires on the server, and the import already reports why it stopped.
    fork(portStep(() => cancelEntryContentUpload(upload.uploadIntentId)).pipe(Effect.ignore));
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
export function importTavernEntries(input: Readonly<{
  draftId: string;
  mode: TavernJsonImportModeV1;
  entries: readonly EditorImportCandidate[];
  structural: (
    operation: DraftStructuralOperation,
    mutate: (expectedRevision: number) => Promise<DraftStructuralMutationResult>,
  ) => Promise<void>;
  onProgress?: (completed: number, total: number) => void;
}>): Promise<readonly TavernImportFailure[]> {
  return runPromise(Effect.gen(function* () {
    const inline = input.entries.filter((candidate) => !isResourceCandidate(candidate));
    const resources = input.entries.filter(isResourceCandidate);
    const total = input.entries.length;
    let completed = 0;
    input.onProgress?.(completed, total);
    const { prepared, failures } = yield* prepareAll(
      input.draftId,
      resources,
      () => input.onProgress?.(++completed, total),
    );
    if (input.mode === 'replace' && failures.length > 0) {
      cancelPrepared(prepared);
      return yield* Effect.fail(failures[0]!.error);
    }
    if (inline.length === 0 && prepared.length === 0) return failures;

    const resourceAttachments = prepared.map(({ prepared: upload }) => ({
      uploadIntentId: upload.uploadIntentId,
      ...upload.uploaded.seed,
    }));
    yield* portStep(() => input.structural('import_draft_entries', (expectedRevision) => importEntries({
      draftId: input.draftId,
      expectedRevision,
      mode: input.mode,
      entries: inline,
      resourceAttachments,
    }))).pipe(Effect.tapError(() => Effect.sync(() => { cancelPrepared(prepared); })));
    input.onProgress?.(total, total);
    return failures;
  }));
}
