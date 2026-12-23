import 'server-only';

import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';

import { portStep, withLent } from '@daoyuan/effect-kit/ports';
import { isExpectedRejection, markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  isAuthenticWorkshopImageError,
  WorkshopImageError,
  type WorkshopImageErrorCode,
} from '@daoyuan/domain/assets';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';

import type { WorkshopImagePersistenceFailure, WorkshopImagePersistenceResult } from './persistence';

const failureMessages: Readonly<Record<WorkshopImageErrorCode, string>> = {
  UPLOAD_INTENT_NOT_FOUND: 'The requested image upload does not exist',
  UPLOAD_INTENT_EXPIRED: 'The image upload has expired',
  UPLOAD_INTENT_STATE_CONFLICT: 'The image upload is not in the required state',
  UPLOAD_DECLARED_SIZE_MISMATCH: 'The uploaded image size does not match its declaration',
  PRIVATE_BLOB_QUOTA_EXCEEDED: 'The publisher private image quota would be exceeded',
  SOURCE_SIZE_EXCEEDED: 'The source image exceeds the upload size limit',
  SOURCE_MEDIA_TYPE_UNSUPPORTED: 'The source image media type is not supported',
  SOURCE_MEDIA_TYPE_MISMATCH: 'The source image media type does not match its bytes',
  SOURCE_ANIMATION_NOT_ALLOWED: 'Animated source images are not supported',
  SOURCE_DIMENSIONS_INVALID: 'The source image dimensions are invalid',
  SOURCE_PIXEL_LIMIT_EXCEEDED: 'The source image pixel count is too large',
  SOURCE_EDGE_LIMIT_EXCEEDED: 'The source image edge is too large',
  SOURCE_DECODE_FAILED: 'The source image could not be decoded',
  NORMALIZED_SIZE_EXCEEDED: 'The normalized image exceeds the size limit',
  NORMALIZATION_CAPACITY_EXCEEDED: 'Image normalization capacity is temporarily exhausted',
  NORMALIZATION_FAILED: 'The image could not be normalized safely',
  NORMALIZATION_PROVIDER_UNAVAILABLE: 'The image normalization provider is temporarily unavailable',
  PRIVATE_IMAGE_NOT_FOUND: 'The requested private image does not exist',
  PRIVATE_IMAGE_NOT_AVAILABLE: 'The requested private image is not available',
  ASSET_NOT_FOUND: 'The requested Workshop asset does not exist',
  ASSET_PATH_CONFLICT: 'The Workshop asset path is already in use',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
  ENTRY_CONTENT_INVALID: 'The entry content is not one importable native entry',
  ENTRY_CONTENT_SIZE_EXCEEDED: 'The entry content exceeds the resource size limit',
  ENTRY_CONTENT_KIND_MISMATCH: 'The entry content kind does not match the entry',
  ENTRY_NOT_FOUND: 'The requested Workshop entry does not exist',
  PRIVATE_RESOURCE_BUSY: 'An equal private resource is still being stored or deleted',
  SCRIPT_AUTHORING_UNAVAILABLE: 'Script authoring is not available',
};

function imagePersistenceError(failure: WorkshopImagePersistenceFailure): WorkshopImageError {
  const error = new WorkshopImageError(failure.code, failureMessages[failure.code]);
  if (isExpectedRejection(failure)) markExpectedRejection(error);
  return error;
}

export function unwrapImagePersistenceResult<Value>(
  result: WorkshopImagePersistenceResult<Value>,
): Value {
  if (result.ok) return result.value;
  throw imagePersistenceError(result);
}

/** A returned persistence rejection as the operation's failure. */
export function requireImagePersistenceResult<Value>(
  result: WorkshopImagePersistenceResult<Value>,
): Effect.Effect<Value, WorkshopImageError> {
  return result.ok ? Effect.succeed(result.value) : Effect.fail(imagePersistenceError(result));
}

/** One persistence port call whose returned rejection is the step's failure. */
export function imagePersistenceStep<Value>(
  call: () => Promise<WorkshopImagePersistenceResult<Value>>,
): Effect.Effect<Value, unknown> {
  return Effect.flatMap(portStep(call), requireImagePersistenceResult);
}

/** Runs one image mutation for an actor allowed to edit owned MODs, then commits it. */
export function runCommittedImageMutation<Transaction, Result>(
  requestIdentity: WorkshopRequestIdentity<Transaction>,
  request: Request,
  environment: Readonly<Record<string, string | undefined>> | undefined,
  mutation: (actor: WorkshopActor, transaction: Transaction) => Effect.Effect<Result, unknown>,
): Effect.Effect<Result, unknown> {
  return withLent<Readonly<{ actor: WorkshopActor; transaction: Transaction }>, Result>(
    (use) => runCommittedWorkshopMutation(
      requestIdentity,
      request,
      (actor, transaction) => {
        requireWorkshopCapability(actor, 'edit_owned_mod');
        return use({ actor, transaction });
      },
      environment,
    ),
    ({ actor, transaction }) => mutation(actor, transaction),
  );
}

/** Another request already settled the intent; its own outcome stands. */
export function isConcurrentIntentSettlement(error: unknown): boolean {
  return isAuthenticWorkshopImageError(error)
    && (error.code === 'UPLOAD_INTENT_NOT_FOUND' || error.code === 'UPLOAD_INTENT_STATE_CONFLICT');
}

/**
 * Settles an upload intent once `work` on it fails, a bug included, then fails
 * as `work` did. A settlement that fails leaves the intent open, so that
 * failure is the outcome, and the run keeps the work's own failure beside it.
 */
export function settleAfterFailure<Value>(
  work: Effect.Effect<Value, unknown>,
  settle: (error: unknown) => Effect.Effect<void, unknown>,
): Effect.Effect<Value, unknown> {
  return Effect.catchCause(work, (cause) => (Cause.hasInterruptsOnly(cause)
    ? Effect.failCause(cause)
    : Effect.suspend(() => settle(Cause.squash(cause))).pipe(
        Effect.catchCause((settlement) => Effect.failCause(Cause.combine(settlement, cause))),
        Effect.andThen(Effect.failCause(cause)),
      )));
}

export type WorkshopImageIdGenerator = () => string;

export type AssetMutationOptions = Readonly<{
  deferCleanupOutbox?: (outboxId: string) => void;
  generateId?: WorkshopImageIdGenerator;
  now?: () => Date;
}>;

export type AssetRequestOptions<Transaction> = AssetMutationOptions & Readonly<{
  requestIdentity: WorkshopRequestIdentity<Transaction>;
}>;

export function deferCommittedCleanupOutbox(
  outboxId: string | null,
  deferCleanupOutbox: AssetMutationOptions['deferCleanupOutbox'],
): void {
  if (outboxId === null || deferCleanupOutbox === undefined) return;
  deferCleanupOutbox(outboxId);
}
