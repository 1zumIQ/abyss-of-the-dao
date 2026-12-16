import 'server-only';

import {
  workshopPatchedEntryContentSchemaAt,
  type WorkshopEntryContentVersion,
  type WorkshopEntryKindAt,
} from '@daoyuan/domain/entry-content';

/** Kinds of every readable entry-content version. */
type WorkshopEntryKind = WorkshopEntryKindAt<WorkshopEntryContentVersion>;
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

import { reviewFailure } from './review-access';

/**
 * Asks for the exact published original of the entry an in-place replacement
 * patches. `ownerRange` is the submission's direct dependency range on the
 * target owner (`daoyuan.core` or the target Mod or DLC), which Submission
 * Content requires for every replacement.
 */
export type ReviewReplacementOriginalRequest = Readonly<{
  submissionId: string;
  target: WorkshopEntryPatchTarget;
  ownerRange: string;
}>;

/**
 * The target's original as normalized Entry Content, with the exact owner
 * version it was read from, or `unavailable` when no admitted owner version
 * can supply a verified original (missing, withdrawn, another kind or
 * unreadable).
 */
export type ReviewReplacementOriginal =
  | Readonly<{ status: 'available'; ownerVersion: string; content: unknown }>
  | Readonly<{ status: 'unavailable' }>;

/**
 * Reads replacement originals for Review; the app composition implements it
 * over registered card source for `daoyuan.core` and verified release content
 * for packages. It must answer the same original for the same submission
 * every time, for example the newest owner version the range admits in the
 * submission's frozen validation catalog, so a reviewer sees what Script
 * Review analysed and what installation will patch. It runs after the
 * transaction that authorized the read and may fetch private storage; a thrown
 * error reads as unavailable.
 */
export type ReviewReplacementOriginalReader = (
  request: ReviewReplacementOriginalRequest,
) => Promise<ReviewReplacementOriginal>;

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
    contentVersion: WorkshopEntryContentVersion;
    dependencies: Readonly<Record<string, string>>;
    entry: ReviewReplacementEntry;
  }>,
  readOriginal: ReviewReplacementOriginalReader | undefined,
): Effect.fn.Return<ReviewReplacementEffectTransport, unknown> {
  const { entry } = request;
  const ownerRange = Object.hasOwn(request.dependencies, entry.target.packageId)
    ? request.dependencies[entry.target.packageId]
    : undefined;
  // Submission Content requires a direct dependency on every target owner.
  if (ownerRange === undefined) {
    throw reviewFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  if (readOriginal === undefined) return unavailable;
  const original = yield* portStep(() => readOriginal({
    submissionId: request.submissionId,
    target: entry.target,
    ownerRange,
  })).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.catch(() => Effect.succeed<ReviewReplacementOriginal>({ status: 'unavailable' })),
  );
  if (original.status !== 'available') return unavailable;
  const contentSchema = workshopPatchedEntryContentSchemaAt(request.contentVersion, entry.type, 'authored');
  // An original that is not valid content of the replacement's kind is not its target.
  if (!packageVersionSchema.safeParse(original.ownerVersion).success || !contentSchema.safeParse(original.content).success) {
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
