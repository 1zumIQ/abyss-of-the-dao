import 'server-only';
import type {
  SubmissionOriginal as ReviewReplacementOriginal,
  SubmissionOriginalRequest as ReviewReplacementOriginalRequest,
  SubmissionOriginalReader as ReviewReplacementOriginalReader,
} from '@daoyuan/domain/submission/content';

import {
  workshopPatchedEntryContentSchema,
  type WorkshopEntryKind,
} from '@daoyuan/domain/entry-content';

import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import {
  evaluateWorkshopEntryPatch,
  type WorkshopEntryPatchFailure,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  WORKSHOP_REVIEW_REPLACEMENT_ISSUE_MAX_ITEMS,
  type ReviewReplacementEffectTransport,
  type ReviewReplacementFailureTransport,
} from '@daoyuan/review/domain';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

export type { ReviewReplacementOriginal, ReviewReplacementOriginalRequest, ReviewReplacementOriginalReader };

/** A stored in-place replacement, as frozen Submission Content holds it. */
export type ReviewReplacementEntry = Readonly<{
  type: WorkshopEntryKind;
  operation: 'replace';
  target: WorkshopEntryPatchTarget;
  patch: readonly WorkshopEntryPatchOperation[];
}>;

const FAILURE_MESSAGE_MAX_CHARS = 512;

function boundedMessage(message: string): string {
  return message.length <= FAILURE_MESSAGE_MAX_CHARS ? message : message.slice(0, FAILURE_MESSAGE_MAX_CHARS);
}

function projectFailure(failure: WorkshopEntryPatchFailure): ReviewReplacementFailureTransport {
  if (failure.reason === 'operation-failed') {
    return {
      reason: failure.reason,
      operationIndex: failure.operationIndex,
      pointer: failure.pointer,
      message: boundedMessage(failure.message),
    };
  }
  return {
    reason: failure.reason,
    issues: failure.issues.slice(0, WORKSHOP_REVIEW_REPLACEMENT_ISSUE_MAX_ITEMS).map(({ pointer, message }) => ({
      pointer,
      message: boundedMessage(message),
    })),
  };
}

const unavailable = Object.freeze({ status: 'original-unavailable' }) satisfies ReviewReplacementEffectTransport;

/**
 * What one in-place replacement makes of its target: the patch is evaluated
 * on its own copy of the target's exact original, as authoring evaluates it,
 * and the result must keep the target's identity and be valid content of its
 * kind. The reviewer sees the original and the patched result, or why the
 * patch does not apply; an unavailable original is stated, never replaced by
 * the bare patch.
 */
export const readReviewReplacementEffect = Effect.fn('review.read-replacement-effect')(function* (
  request: Readonly<{
    submissionId: string;
    entry: ReviewReplacementEntry;
  }>,
  readOriginal: ReviewReplacementOriginalReader | undefined,
): Effect.fn.Return<ReviewReplacementEffectTransport, unknown> {
  const { entry } = request;
  if (readOriginal === undefined) return unavailable;
  const original = yield* portStep(() => readOriginal({
    submissionId: request.submissionId,
    target: entry.target,
  })).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.catch(() => Effect.succeed<ReviewReplacementOriginal>({ status: 'unavailable' })),
  );
  if (original.status !== 'available') return unavailable;
  const contentSchema = workshopPatchedEntryContentSchema(entry.type, 'authored');
  // An original that is not valid content of the replacement's kind is not its target.
  if (!packageVersionSchema.safeParse(original.ownerVersion).success || !workshopPatchedEntryContentSchema(entry.type, 'published').safeParse(original.content).success) {
    return unavailable;
  }
  const originalContent = original.content as WorkshopEntryPatchJson;
  const evaluated = evaluateWorkshopEntryPatch({
    original: originalContent,
    patch: entry.patch,
    identityPointers: workshopEntryIdentityPointers(entry.type),
    contentSchema,
  });
  return evaluated.ok
    ? { status: 'patched', ownerVersion: original.ownerVersion, original: originalContent, result: evaluated.content }
    : {
        status: 'patch-invalid',
        ownerVersion: original.ownerVersion,
        original: originalContent,
        failure: projectFailure(evaluated.failure),
      };
});
