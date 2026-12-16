import 'server-only';

import * as Effect from 'effect/Effect';

import type { SubmissionOriginalReader } from '@daoyuan/domain/submission/content';
import type { SubmissionOriginalRequestsRead } from '@daoyuan/validation/server/drizzle-submission-lineage';
import type { ValidationReplacementOriginalReader } from '@daoyuan/validation/server/runner';
import { workshopEntryPatchTargetKey, type WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { WorkshopReplacementOriginalReader } from './originals';

type ValidationOriginal = Awaited<ReturnType<ValidationReplacementOriginalReader>>;
type SubmissionOriginal = Awaited<ReturnType<SubmissionOriginalReader>>;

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

const readSubmissionOriginal = Effect.fn('workshop.replacement-originals.submission-read')(function* (
  originals: WorkshopReplacementOriginalReader,
  readRequests: SubmissionOriginalRequestsRead,
  submissionId: string,
  target: WorkshopEntryPatchTarget,
): Effect.fn.Return<SubmissionOriginal, unknown> {
  const key = workshopEntryPatchTargetKey(target);
  const requests = yield* portStep(() => readRequests(submissionId));
  const request = requests.get(key);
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
  readRequests: SubmissionOriginalRequestsRead,
): SubmissionOriginalReader {
  return ({ submissionId, target }) => runPromise(readSubmissionOriginal(originals, readRequests, submissionId, target));
}
