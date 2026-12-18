import 'server-only';
import type {
  SubmissionOriginal as ReviewReplacementOriginal,
  SubmissionOriginalRequest as ReviewReplacementOriginalRequest,
  SubmissionOriginalReader as ReviewReplacementOriginalReader,
} from '@daoyuan/domain/submission/content';

import { evaluateSubmissionReplacement } from '@daoyuan/domain/submission/content';
import type { WorkshopReleasedReplacementEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchFailure } from '@daoyuan/domain/entry-patch';
import {
  WORKSHOP_REVIEW_REPLACEMENT_ISSUE_MAX_ITEMS,
  type ReviewReplacementEffectTransport,
  type ReviewReplacementFailureTransport,
} from '@daoyuan/review/domain';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

export type { ReviewReplacementOriginal, ReviewReplacementOriginalRequest, ReviewReplacementOriginalReader };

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
  if ('baseVersion' in failure) {
    return {
      reason: 'content-invalid',
      issues: [{ pointer: failure.pointer, message: failure.reason === 'text-base-mismatch'
        ? `The original does not match the text patch base at ${failure.baseVersion}`
        : 'The text patch cannot apply to the original body' }],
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
    entry: WorkshopReleasedReplacementEntry;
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
  const result = evaluateSubmissionReplacement(entry, original);
  if (!result) return unavailable;
  const { original: originalContent, evaluation: evaluated } = result;
  return evaluated.ok
    ? { status: 'patched', ownerVersion: original.ownerVersion, original: originalContent, result: evaluated.content }
    : {
        status: 'patch-invalid',
        ownerVersion: original.ownerVersion,
        original: originalContent,
        failure: projectFailure(evaluated.failure),
      };
});
