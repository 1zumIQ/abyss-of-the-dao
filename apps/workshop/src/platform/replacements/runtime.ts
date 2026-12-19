import 'server-only';
import { authoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import { normalizeWorkshopEntryOrdering } from '@daoyuan/domain/entry-content';
import { cardCoreEntries } from '@daoyuan/domain/card-manifest';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  createWorkshopSubmissionReplacementOriginalReader,
  createWorkshopValidationReplacementOriginalReader,
} from './adapters';
import type { SubmissionOriginalRequestsRead } from '@daoyuan/validation/server/drizzle-submission-lineage';
import type { CoreDocumentReads, WorkshopCoreOriginalRequest } from './core-originals';
import { createOperationOriginalReader, createWorkshopReplacementOriginalReader, type WorkshopReplacementOriginalSources } from './originals';

const readCoreOriginal = Effect.fn('workshop.replacement-originals.read-core-source')(function* (
  request: WorkshopCoreOriginalRequest,
  reads?: CoreDocumentReads,
) {
  const { readWorkshopCoreOriginal } = yield* portStep(() => import('./core-originals'));
  return yield* portStep(() => readWorkshopCoreOriginal(request, reads));
});

const listCoreEntries = Effect.fn('workshop.replacement-originals.list-core-entries')(function* (coreVersion: string) {
  const { isPublishedCardCoreVersion, loadPublishedCardCoreSnapshot } = yield* portStep(() => import('@daoyuan/card-data/manifests'));
  if (!isPublishedCardCoreVersion(coreVersion)) return null;
  const { card } = yield* portStep(() => loadPublishedCardCoreSnapshot(coreVersion));
  return cardCoreEntries(card).map(({ entryId, kind, sourceBinding }) => ({ entryId, kind, label: sourceBinding.sourceName }));
});

const loadRelease = Effect.fn('workshop.replacement-originals.load-release')(function* (
  identity: Readonly<{ packageId: string; version: string }>,
  scope: 'available' | 'listed',
) {
  const { readWorkshopReleaseDocument } = yield* portStep(() => import('@/platform/registry/materialized-runtime'));
  return (yield* readWorkshopReleaseDocument(identity, scope))?.document ?? null;
});

/**
 * This deployment's replacement originals: built-in entries from the
 * registered card source, package entries from the verified ReleaseDocuments
 * of the current materialized Registry. Each source is loaded on its first
 * read, so compositions that never read an original do not carry it.
 */
const sources: WorkshopReplacementOriginalSources = {
  readCoreOriginal: (request) => runPromise(readCoreOriginal(request)),
  listCoreEntries: (coreVersion) => runPromise(listCoreEntries(coreVersion)),
  loadRelease: (identity, scope) => runPromise(loadRelease(identity, scope)),
};

/** The editor's replacement commands and original reads. */
export const workshopEditorReplacementOriginals = createWorkshopReplacementOriginalReader(sources);

function operationOriginals() {
  const reads: CoreDocumentReads = new Map();
  return createOperationOriginalReader({
    ...sources,
    readCoreOriginal: (request) => runPromise(readCoreOriginal(request, reads)),
  });
}

/** Validation and Script Review each own one reader per operation. */
export function workshopValidationReplacementOriginals() {
  return createWorkshopValidationReplacementOriginalReader(operationOriginals());
}

/** The composed reader, kept once composed; a failed composition is not kept, so a later read retries it. */
let submissionOriginalRequests: SubmissionOriginalRequestsRead | undefined;

/** Composed on first use, so compositions that never read a submission's originals carry no database reader. */
const composeSubmissionOriginalRequests = Effect.fn('workshop.replacement-originals.compose-submission-requests')(function* () {
  const [{ createWorkshopRuntimeDatabaseExecutor }, { createSubmissionOriginalRequestsReader }] = yield* Effect.all([
    portStep(() => import('@/platform/database')),
    portStep(() => import('@daoyuan/validation/server/drizzle-submission-lineage')),
  ], { concurrency: 'unbounded' });
  return createSubmissionOriginalRequestsReader(createWorkshopRuntimeDatabaseExecutor());
});

const readSubmissionOriginalRequests = Effect.fn('workshop.replacement-originals.read-submission-requests')(function* (
  submissionId: string,
) {
  const read = submissionOriginalRequests ?? (yield* composeSubmissionOriginalRequests());
  submissionOriginalRequests ??= read;
  return yield* portStep(() => read(submissionId));
});

/** Review reads after the caller transaction, using the frozen submission snapshot. */
const submissionRequests: SubmissionOriginalRequestsRead = id => runPromise(readSubmissionOriginalRequests(id));

export const workshopSubmissionReplacementOriginals = createWorkshopSubmissionReplacementOriginalReader(
  workshopEditorReplacementOriginals,
  submissionRequests,
);

/** Script review reads multiple targets together. Never share its releases across Workflow steps. */
export function workshopScriptReviewOriginals() {
  return createWorkshopSubmissionReplacementOriginalReader(operationOriginals(), submissionRequests);
}

export function readWorkshopBundleDraft(packageId: string) {
  return runPromise(Effect.gen(function* () {
    const { readBundleRelease } = yield* portStep(() => import('./core-originals'));
    const release = yield* readBundleRelease(packageId);
    const entries = Object.fromEntries(Object.entries(release.entries).map(([id, entry]) => {
      if (!('content' in entry)) throw new Error('Preinstalled packages only add entries');
      return [id, { operation: 'add', type: entry.type, content: entry.content }];
    }));
    return {
      version: release.version,
      dependencies: release.dependencies,
      entries: authoringDraftDataSchema.shape.entries.parse(entries),
      ordering: normalizeWorkshopEntryOrdering({ ...release.ordering, styleOrder: [] }),
    };
  }));
}
