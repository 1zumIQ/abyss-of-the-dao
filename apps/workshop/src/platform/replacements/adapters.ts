import 'server-only';

import * as Effect from 'effect/Effect';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type {
  WorkshopReplacementOriginalReader as EditorReplacementOriginalReader,
} from '@daoyuan/editor/authoring/server/replacement-originals';
import type { ReviewReplacementOriginalReader } from '@daoyuan/review/server/read-operations';
import type { WorkshopReplacementOriginalRequest } from '@daoyuan/rules/submission';
import type { ScriptReviewReplacementOriginalReader } from '@daoyuan/script-review/server/persistence';
import type { ValidationReplacementOriginalReader } from '@daoyuan/validation/server/runner';
import { workshopEntryPatchTargetKey, type WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { WorkshopReplacementOriginalReader } from './originals';

type EditorPort = EditorReplacementOriginalReader<WorkshopDatabaseTransaction>;
type EditorOriginalRead = Awaited<ReturnType<EditorPort['read']>>;
type EditorTargetsRead = Awaited<ReturnType<EditorPort['listTargets']>>;
type ValidationOriginal = Awaited<ReturnType<ValidationReplacementOriginalReader>>;
type SubmissionOriginal = Awaited<ReturnType<ReviewReplacementOriginalReader & ScriptReviewReplacementOriginalReader>>;

const readEditorOriginal = Effect.fn('workshop.replacement-originals.editor-read')(function* (
  originals: WorkshopReplacementOriginalReader,
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
): Effect.fn.Return<EditorOriginalRead, unknown> {
  const read = yield* awaitPort(originals.read({ target, ownerVersion, releases: 'available' }));
  return read.status === 'available'
    ? { status: 'available', kind: read.kind, content: read.content }
    : { status: 'unavailable', reason: read.reason };
});

const listEditorTargets = Effect.fn('workshop.replacement-originals.editor-list-targets')(function* (
  originals: WorkshopReplacementOriginalReader,
  query: Readonly<{ ownerId: string; ownerVersion: string }>,
): Effect.fn.Return<EditorTargetsRead, unknown> {
  const read = yield* awaitPort(originals.listTargets(query));
  return read.status === 'available'
    ? { status: 'available', entries: read.entries }
    : { status: 'unavailable', reason: read.reason };
});

/**
 * The editor's port: an author chooses an exact owner version, which must be
 * an available release or a published core version. Both reads are of public
 * content, so the transaction is not used.
 */
export function createWorkshopEditorReplacementOriginalReader(
  originals: WorkshopReplacementOriginalReader,
): EditorPort {
  return Object.freeze({
    read: (_transaction, { target, ownerVersion }) => runPromise(readEditorOriginal(originals, target, ownerVersion)),
    listTargets: (_transaction, query) => runPromise(listEditorTargets(originals, query)),
  });
}

const readValidationOriginal = Effect.fn('workshop.replacement-originals.validation-read')(function* (
  originals: WorkshopReplacementOriginalReader,
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
): Effect.fn.Return<ValidationOriginal, unknown> {
  const read = yield* awaitPort(originals.read({ target, ownerVersion, releases: 'available' }));
  return read.status === 'available'
    ? { kind: read.kind, ownerVersion: read.ownerVersion, content: read.content }
    : { unavailable: read.detail };
});

/**
 * Validation's port: an original that can never be supplied is
 * `{ unavailable }`, which blocks the gate; a failed read throws and retries
 * the run.
 */
export function createWorkshopValidationReplacementOriginalReader(
  originals: WorkshopReplacementOriginalReader,
): ValidationReplacementOriginalReader {
  return ({ target, ownerVersion }) => runPromise(readValidationOriginal(originals, target, ownerVersion));
}

/**
 * The exact originals a submission's frozen validation snapshot asks for, as
 * `workshopReplacementOriginalRequests` lists them: by target, highest owner
 * version first.
 */
export type WorkshopSubmissionOriginalRequestsRead = (
  submissionId: string,
) => Promise<readonly WorkshopReplacementOriginalRequest[]>;

const readSubmissionOriginal = Effect.fn('workshop.replacement-originals.submission-read')(function* (
  originals: WorkshopReplacementOriginalReader,
  readRequests: WorkshopSubmissionOriginalRequestsRead,
  submissionId: string,
  target: WorkshopEntryPatchTarget,
): Effect.fn.Return<SubmissionOriginal, unknown> {
  const key = workshopEntryPatchTargetKey(target);
  const requests = yield* portStep(() => readRequests(submissionId));
  const request = requests.find((candidate) => workshopEntryPatchTargetKey(candidate.target) === key);
  if (request === undefined) return { status: 'unavailable' };
  const read = yield* awaitPort(originals.read({ target, ownerVersion: request.ownerVersion, releases: 'listed' }));
  return read.status === 'available'
    ? { status: 'available', ownerVersion: read.ownerVersion, content: read.content }
    : { status: 'unavailable' };
});

/**
 * Review and Script Review read one original per replacement: the newest
 * owner version its range admits in the submission's frozen validation
 * catalog, which is the same for every read of that submission. That release
 * is read even after it is yanked, so the original does not change.
 */
export function createWorkshopSubmissionReplacementOriginalReader(
  originals: WorkshopReplacementOriginalReader,
  readRequests: WorkshopSubmissionOriginalRequestsRead,
): ReviewReplacementOriginalReader & ScriptReviewReplacementOriginalReader {
  return ({ submissionId, target }) => runPromise(readSubmissionOriginal(originals, readRequests, submissionId, target));
}
