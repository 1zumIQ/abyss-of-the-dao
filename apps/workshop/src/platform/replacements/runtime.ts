import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  createWorkshopEditorReplacementOriginalReader,
  createWorkshopSubmissionReplacementOriginalReader,
  createWorkshopValidationReplacementOriginalReader,
  type WorkshopSubmissionOriginalRequestsRead,
} from './adapters';
import type { WorkshopCoreOriginalRequest } from './core-originals';
import { createWorkshopReplacementOriginalReader } from './originals';

const readCoreOriginal = Effect.fn('workshop.replacement-originals.read-core-source')(function* (
  request: WorkshopCoreOriginalRequest,
) {
  const { readWorkshopCoreOriginal } = yield* portStep(() => import('./core-originals'));
  return yield* portStep(() => readWorkshopCoreOriginal(request));
});

const listCoreEntries = Effect.fn('workshop.replacement-originals.list-core-entries')(function* (coreVersion: string) {
  const { isPublishedCardCoreVersion, loadPublishedCardCoreSnapshot } = yield* portStep(() => import('@daoyuan/card-data/manifests'));
  if (!isPublishedCardCoreVersion(coreVersion)) return null;
  const { card } = yield* portStep(() => loadPublishedCardCoreSnapshot(coreVersion));
  return card.entries.map(({ entryId, kind, sourceBinding }) => ({ entryId, kind, label: sourceBinding.sourceName }));
});

const loadRelease = Effect.fn('workshop.replacement-originals.load-release')(function* (
  identity: Readonly<{ packageId: string; version: string }>,
) {
  const { loadWorkshopListedReleaseDocument } = yield* portStep(() => import('@/platform/registry/materialized-runtime'));
  return yield* portStep(() => loadWorkshopListedReleaseDocument(identity));
});

/**
 * This deployment's replacement originals: built-in entries from the
 * registered card source, package entries from the verified ReleaseDocuments
 * of the current materialized Registry. Each source is loaded on its first
 * read, so compositions that never read an original do not carry it.
 */
const workshopReplacementOriginals = createWorkshopReplacementOriginalReader({
  readCoreOriginal: (request) => runPromise(readCoreOriginal(request)),
  listCoreEntries: (coreVersion) => runPromise(listCoreEntries(coreVersion)),
  loadRelease: (identity) => runPromise(loadRelease(identity)),
});

/** The editor's replacement commands and original reads. */
export const workshopEditorReplacementOriginals = createWorkshopEditorReplacementOriginalReader(workshopReplacementOriginals);

/** The validation runner's originals. */
export const workshopValidationReplacementOriginals = createWorkshopValidationReplacementOriginalReader(
  workshopReplacementOriginals,
);

/** The composed reader, kept once composed; a failed composition is not kept, so a later read retries it. */
let submissionOriginalRequests: WorkshopSubmissionOriginalRequestsRead | undefined;

/** Composed on first use, so compositions that never read a submission's originals carry no database reader. */
const composeSubmissionOriginalRequests = Effect.fn('workshop.replacement-originals.compose-submission-requests')(function* () {
  const [{ createWorkshopRuntimeDatabaseExecutor }, { createWorkshopSubmissionOriginalRequestsReader }] = yield* Effect.all([
    portStep(() => import('@/platform/database')),
    portStep(() => import('./submission-original-requests')),
  ], { concurrency: 'unbounded' });
  return createWorkshopSubmissionOriginalRequestsReader(createWorkshopRuntimeDatabaseExecutor());
});

const readSubmissionOriginalRequests = Effect.fn('workshop.replacement-originals.read-submission-requests')(function* (
  submissionId: string,
) {
  const read = submissionOriginalRequests ?? (yield* composeSubmissionOriginalRequests());
  submissionOriginalRequests ??= read;
  return yield* portStep(() => read(submissionId));
});

/**
 * Review and Script Review originals. Each read runs after the caller's
 * transaction, in its own operation-scoped database session, so it also
 * serves Workflow steps.
 */
export const workshopSubmissionReplacementOriginals = createWorkshopSubmissionReplacementOriginalReader(
  workshopReplacementOriginals,
  (submissionId) => runPromise(readSubmissionOriginalRequests(submissionId)),
);
