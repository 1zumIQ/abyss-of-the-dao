'use client';
import * as Effect from 'effect/Effect';

import { declareFailures } from '@daoyuan/effect-kit/ports';
import { failWithRaisedDefects } from '@daoyuan/effect-kit/run';
import { messages } from './messages';
import { translate, DEFAULT_LOCALE, type Locale, type LocalizedMessages } from '@daoyuan/i18n/core';
import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/assets';

import { WORKSHOP_ENTRY_SOURCE_MAX_BYTES } from '@daoyuan/domain/entry-content/resource';
import { ClientModuleLoadError } from '@daoyuan/monitoring/client-module';
import type { FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import {
  WorkshopDataError,
  workshopDataFailureKind,
  workshopRequestFailureContext,
} from '@daoyuan/workshop-client/data';
import {
  presentWorkshopMutationFailureFacts,
  workshopMutationFailureStage,
  workshopMutationOutcome,
  type WorkshopMutationFailureFacts,
  type WorkshopMutationFailureReason,
  type WorkshopMutationFailureStage,
} from '@daoyuan/workshop-client/shell/client-http';
import { workshopClientFailureDetails } from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

export type DraftMutationObservationErrorCode =
  | 'CURRENT_SECTION_CHANGED'
  | 'DRAFT_REVISION_CHANGED'
  | 'DRAFT_SAVE_PENDING';

export class DraftMutationObservationError extends Error {
  constructor(readonly code: DraftMutationObservationErrorCode, options?: ErrorOptions) {
    super(
      code === 'CURRENT_SECTION_CHANGED'
        ? "The current editor section has changed. Reload and retry."
        : code === 'DRAFT_REVISION_CHANGED'
          ? "The draft version has changed. Reload and retry."
          : "The previous update has not been saved. Reload the current section before saving again.",
      options,
    );
    this.name = 'DraftMutationObservationError';
  }
}

/** A tool call the page refused; its body may refuse inside a Draft command. */
export class WorkshopWebMcpError extends Error {
  readonly _tag = 'WorkshopWebMcpError';

  constructor(
    readonly code: string,
    message: string,
    readonly details?: unknown,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopWebMcpError';
  }
}

/** An action the server committed whose refreshed content could not be read. */
export class DraftStructuralReloadError extends Error {
  readonly _tag = 'DraftStructuralReloadError';
  readonly code = 'DRAFT_RELOAD_REQUIRED' as const;
  readonly reason = 'reload-failed';
  readonly stage = 'refresh';
  readonly committed = true as const;

  constructor(options?: ErrorOptions) {
    super("The action completed, but local content could not be refreshed. Reload the latest draft.", options);
    this.name = 'DraftStructuralReloadError';
  }
}

/**
 * The server holds another revision of the Draft. The coordinator also raises
 * it, without a status, for a Draft it blocked; its cause is the failed
 * request that blocked it.
 */
export class DraftRevisionConflictError extends Error {
  readonly _tag = 'DraftRevisionConflictError';
  readonly code = 'DRAFT_REVISION_CONFLICT';
  readonly reason = 'http-status';
  readonly stage = workshopMutationFailureStage('http-status');

  constructor(
    message = "The draft was updated on another page",
    readonly failureId: string | null = null,
    options?: ErrorOptions,
    readonly status: number | null = null,
  ) {
    super(message, options);
    this.name = 'DraftRevisionConflictError';
  }
}

export class DraftMutationRequestError extends Error {
  readonly _tag = 'DraftMutationRequestError';
  readonly stage: WorkshopMutationFailureStage;

  constructor(
    message: string,
    readonly uncertain = false,
    readonly failureId: string | null = null,
    readonly code: string | null = null,
    options?: ErrorOptions,
    /** HTTP status of the response, when one arrived. */
    readonly status: number | null = null,
    readonly reason: WorkshopMutationFailureReason = status === null ? 'request-failed' : 'http-status',
  ) {
    super(message, options);
    this.name = 'DraftMutationRequestError';
    this.stage = workshopMutationFailureStage(reason);
  }
}

export class WorkshopAuthoringApiError extends Error {
  readonly _tag = 'WorkshopAuthoringApiError';
  readonly stage: WorkshopMutationFailureStage;

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly failureId: string | null = null,
    readonly retryAfterMilliseconds: number | null = null,
    options?: ErrorOptions,
    /** A local precondition can reject the action before anything is sent. */
    readonly reason: Extract<WorkshopMutationFailureReason, 'http-status' | 'not-sent'> = 'http-status',
  ) {
    super(message, options);
    this.name = 'WorkshopAuthoringApiError';
    this.stage = workshopMutationFailureStage(reason);
  }
}

export class WorkshopAuthoringValidationError extends Error {
  constructor(
    readonly code: WorkshopAuthoringValidationErrorCode,
    message = presentImageValidationFailure(code, DEFAULT_LOCALE),
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopAuthoringValidationError';
  }
}

export type WorkshopAuthoringValidationErrorCode =
  | 'IMAGE_EMPTY' | 'IMAGE_TOO_LARGE' | 'IMAGE_CONTENT_UNSUPPORTED' | 'IMAGE_UNREADABLE';

function presentImageValidationFailure(code: WorkshopAuthoringValidationErrorCode, locale: Locale): string {
  const keyByCode = {
    IMAGE_EMPTY: 'failure.imageEmpty',
    IMAGE_TOO_LARGE: 'failure.imageTooLarge',
    IMAGE_CONTENT_UNSUPPORTED: 'failure.imageContentUnsupported',
    IMAGE_UNREADABLE: 'failure.imageUnreadable',
  } as const;
  const params = code === 'IMAGE_TOO_LARGE' ? { value1: WORKSHOP_RAW_IMAGE_MAX_BYTES / (1024 * 1024) } : undefined;
  return translate(messages, locale, keyByCode[code], params);
}

function assetPathConflictMessage(locale: Locale = DEFAULT_LOCALE): string {
  return translate(messages, locale, 'failure.assetPathConflict');
}

const validationFailureKeys: Readonly<Record<string, keyof typeof messages.en>> = {
  workflow_start_failed: 'failure.validationWorkflowStart',
  runner_input_invalid: 'failure.validationRunnerInput',
  ruleset_integrity_failed: 'failure.validationRulesetIntegrity',
  rule_execution_failed: 'failure.validationRuleExecution',
  rule_execution_timed_out: 'failure.validationRuleTimedOut',
};

export function presentAuthoringValidationFailure(code: string, locale: Locale = DEFAULT_LOCALE): string {
  const key = Object.hasOwn(validationFailureKeys, code) ? validationFailureKeys[code]! : 'failure.validationRuleExecution';
  return translate(messages, locale, key);
}

type AuthoringMessageKey = keyof typeof messages.en;

/** Coordinator snapshots carry a message key or the failure itself; the UI renders it in its locale. */
export type DraftSaveMessage = Readonly<{ messageKey: AuthoringMessageKey }> | Readonly<{ error: unknown }>;

/** A failure with its own copy, or a plain message, which may still carry the facts of a failure it answers. */
export type AuthoringFailureNotice<Key extends string = AuthoringMessageKey> =
  | Readonly<{ error: unknown; fallbackKey: Key; operation?: string }>
  | Readonly<{ messageKey: Key; details?: WorkshopFailureDetailsData | null }>;

export function presentAuthoringFailureNotice<Key extends string>(
  notice: AuthoringFailureNotice<Key> | null,
  catalog: LocalizedMessages<Key>,
  locale: Locale,
): string | null {
  if (notice === null) return null;
  return 'messageKey' in notice
    ? translate(catalog, locale, notice.messageKey)
    : presentWorkshopAuthoringFailure(notice.error, translate(catalog, locale, notice.fallbackKey), locale);
}

/** The copyable facts of a notice. `operation` names a failure on a surface with one action. */
export function authoringNoticeDetails(
  notice: AuthoringFailureNotice<string> | null,
  operation: string,
): WorkshopFailureDetailsData | null {
  if (notice === null) return null;
  return 'error' in notice
    ? workshopAuthoringFailureDetails(notice.error, notice.operation ?? operation)
    : notice.details ?? null;
}

export function presentDraftSaveMessage(message: DraftSaveMessage | null | undefined, locale: Locale): string | null {
  if (!message) return null;
  return 'messageKey' in message
    ? translate(messages, locale, message.messageKey)
    : presentWorkshopAuthoringFailure(message.error, undefined, locale);
}

/** Converts authoring transport failures into safe, actionable UI copy. */
export function presentWorkshopAuthoringFailure(
  error: unknown,
  fallback?: string, locale: Locale = DEFAULT_LOCALE,
): string {
  fallback ??= translate(messages, locale, "presentworkshopauthoringfailure.theDraftActionDidNotComplete");
  if (error instanceof DraftMutationObservationError) {
    const keyByCode = {
      CURRENT_SECTION_CHANGED: 'failure.currentSectionChanged',
      DRAFT_REVISION_CHANGED: 'failure.draftRevisionChanged',
      DRAFT_SAVE_PENDING: 'failure.savePending',
    } as const;
    return translate(messages, locale, keyByCode[error.code]);
  }
  if (error instanceof DraftStructuralReloadError) {
    return translate(messages, locale, 'failure.reloadAfterCommit');
  }
  if (error instanceof DraftRevisionConflictError) {
    return translate(messages, locale, "presentworkshopauthoringfailure.theDraftWasUpdatedOnAnotherPageReloadThe");
  }
  if (error instanceof DraftMutationRequestError && error.uncertain) {
    return translate(messages, locale, "presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState");
  }
  if (error instanceof WorkshopAuthoringValidationError) {
    return presentImageValidationFailure(error.code, locale);
  }
  if (error instanceof WorkshopDataError) {
    const kind = workshopDataFailureKind(error);
    if (kind === 'network') {
      return translate(messages, locale, "presentworkshopauthoringfailure.theNetworkConnectionWasInterruptedAndTheLatestDraft");
    }
    if (kind === 'contract') {
      return translate(messages, locale, "presentworkshopauthoringfailure.theDraftResponseWasUnrecognizedReloadLaterIfIt");
    }
  }
  if (!(error instanceof WorkshopAuthoringApiError || error instanceof WorkshopDataError)) return fallback;
  switch (error.code) {
    case 'WORKSHOP_ACCESS_DENIED':
      return translate(messages, locale, "presentworkshopauthoringfailure.theServiceIsTemporarilyUnavailableTryAgainLater");
    case 'SOURCE_BINDING_INVALID':
      return translate(messages, locale, "presentworkshopauthoringfailure.draftContentAndReferencedAssetsCouldNotBeVerified");
    case 'PACKAGE_SLUG_CONFLICT':
      return translate(messages, locale, "packagecreateform.thisPackageIdIsAlreadyInUseChooseAnother");
    case 'CREATE_REQUEST_CONFLICT':
      return translate(messages, locale, "presentworkshopauthoringfailure.theCreationRequestDiffersFromTheCurrentInputChange");
    case 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED':
      return translate(messages, locale, "presentworkshopauthoringfailure.thisAccountHasInsufficientValidationQuotaForEditableDrafts");
    case 'MUTABLE_DRAFT_QUOTA_EXCEEDED':
      return translate(messages, locale, "presentworkshopauthoringfailure.thisAccountHasInsufficientUnpublishedContentQuotaShortenContent");
    case 'PRIVATE_BLOB_QUOTA_EXCEEDED':
      return translate(messages, locale, "presentworkshopauthoringfailure.thisAccountSAssetStorageIsFullRemoveUnused");
    case 'SOURCE_SIZE_EXCEEDED':
      return translate(messages, locale, "presentworkshopauthoringfailure.theOriginalImageExceedsTheUploadSizeLimitCompress");
    case 'NORMALIZED_SIZE_EXCEEDED':
      return translate(messages, locale, "presentworkshopauthoringfailure.theProcessedImageIsStillTooLargeReduceIts");
    case 'NORMALIZATION_FAILED':
      return translate(messages, locale, "presentworkshopauthoringfailure.imageProcessingDidNotCompleteRetryLater");
    case 'NORMALIZATION_PROVIDER_UNAVAILABLE':
      return translate(messages, locale, "presentworkshopauthoringfailure.theImageProcessingServiceIsTemporarilyUnavailableUploadAgain");
    case 'UPLOAD_INTENT_EXPIRED':
      return translate(messages, locale, 'failure.uploadIntentExpired');
    case 'UPLOAD_INTENT_NOT_FOUND':
      return translate(messages, locale, 'failure.uploadIntentUnavailable');
    case 'UPLOAD_INTENT_STATE_CONFLICT':
      return translate(messages, locale, 'failure.uploadIntentStateConflict');
    case 'UPLOAD_DECLARED_SIZE_MISMATCH':
      return translate(messages, locale, 'failure.uploadSizeChanged');
    case 'PRIVATE_IMAGE_UNAVAILABLE':
    case 'PRIVATE_IMAGE_NOT_FOUND':
    case 'PRIVATE_IMAGE_NOT_AVAILABLE':
    case 'ASSET_NOT_FOUND':
      return translate(messages, locale, 'failure.assetUnavailable');
    case 'NORMALIZATION_CAPACITY_EXCEEDED':
      return translate(messages, locale, 'failure.normalizationCapacity');
    case 'SOURCE_MEDIA_TYPE_MISMATCH':
      return translate(messages, locale, 'failure.imageTypeMismatch');
    case 'SOURCE_MEDIA_TYPE_UNSUPPORTED':
    case 'SOURCE_ANIMATION_NOT_ALLOWED':
      return translate(messages, locale, 'failure.imageTypeUnsupported');
    case 'SOURCE_DIMENSIONS_INVALID':
    case 'SOURCE_DECODE_FAILED':
      return translate(messages, locale, 'failure.imageDimensionsUnreadable');
    case 'SOURCE_PIXEL_LIMIT_EXCEEDED':
    case 'SOURCE_EDGE_LIMIT_EXCEEDED':
      return translate(messages, locale, 'failure.imageDimensionsInvalid');
    case 'ASSET_PATH_CONFLICT':
      return assetPathConflictMessage(locale);
    case 'ENTRY_CONTENT_INVALID':
      return translate(messages, locale, 'failure.entryContentInvalid');
    case 'ENTRY_CONTENT_SIZE_EXCEEDED':
      return translate(messages, locale, 'failure.entryContentSizeExceeded', {
        value1: WORKSHOP_ENTRY_SOURCE_MAX_BYTES / (1024 * 1024),
      });
    case 'ENTRY_CONTENT_KIND_MISMATCH':
      return translate(messages, locale, 'failure.entryContentKindMismatch');
    case 'PRIVATE_RESOURCE_BUSY':
      return translate(messages, locale, 'failure.privateResourceBusy');
    case 'SCRIPT_AUTHORING_UNAVAILABLE':
      return translate(messages, locale, 'failure.scriptAuthoringUnavailable');
    case 'ENTRY_CONTENT_RESOURCE_REQUIRED':
      return translate(messages, locale, 'failure.entryContentResourceRequired');
    case 'REPLACEMENT_ORIGINAL_UNAVAILABLE':
      return translate(messages, locale, 'failure.replacementOriginalUnavailable');
    case 'REPLACEMENT_TARGET_INVALID':
      return translate(messages, locale, 'failure.replacementTargetInvalid');
    case 'REPLACEMENT_PATCH_INVALID':
      return translate(messages, locale, 'failure.replacementPatchInvalid');
  }
  const facts = authoringFailureFacts(error);
  return presentWorkshopMutationFailureFacts(facts, fallback, locale);
}

type AuthoringRequestFailure =
  | WorkshopAuthoringApiError
  | DraftRevisionConflictError
  | DraftMutationRequestError
  | WorkshopDataError;

/**
 * Whether a failure is one of a request, or the conflict that followed one.
 * Its client already filed it by its own rule; local checks and defects have
 * no request.
 */
export function isAuthoringRequestFailure(error: unknown): error is AuthoringRequestFailure {
  return error instanceof WorkshopAuthoringApiError
    || error instanceof DraftRevisionConflictError
    || error instanceof DraftMutationRequestError
    || error instanceof WorkshopDataError;
}

/**
 * Failures the Draft coordinator already answered: it showed them as a
 * section's error or a blocked Draft, or it raised them as bugs. Marked when
 * answered, so a later edit to the section cannot change it.
 */
const answeredFailures = new WeakSet<object>();

export function markFailureAnswered<Failure>(error: Failure): Failure {
  if (typeof error === 'object' && error !== null) answeredFailures.add(error);
  return error;
}

/** Whether the coordinator answered this rejection, or the failure it wraps, before raising it. */
export function isFailureAnswered(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return answeredFailures.has(error)
    || (error instanceof Error && typeof error.cause === 'object' && error.cause !== null && answeredFailures.has(error.cause));
}

export function isAbort(error: unknown): error is DOMException {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** A tool call its caller cancelled. */
export function invocationAborted(): DOMException {
  return new DOMException('The WebMCP invocation was aborted', 'AbortError');
}

/** The failures an authoring action can end with by design. Anything else a client or a store raises is a bug. */
export function declareAuthoringFailure(raised: unknown): Error | undefined {
  if (isAbort(raised)) return raised;
  return raised instanceof Error && (
    isAuthoringRequestFailure(raised)
    || raised instanceof DraftMutationObservationError
    || raised instanceof DraftStructuralReloadError
    || raised instanceof ClientModuleLoadError
    || raised instanceof WorkshopAuthoringValidationError
    || raised instanceof WorkshopWebMcpError
    || isFailureAnswered(raised)
  ) ? raised : undefined;
}

/**
 * For an action that shows its failure and rejects nothing. A bug is shown
 * like any other failure and also raised, because no request client filed it.
 */
export function settleAuthoringFailures<A, R>(action: Effect.Effect<A, unknown, R>): Effect.Effect<A, unknown, R> {
  return failWithRaisedDefects(declareFailures(action, declareAuthoringFailure));
}

/** The shared transport facts of an authoring request failure; local failures have none. */
function authoringFailureFacts(error: unknown): WorkshopMutationFailureFacts | null {
  if (!isAuthoringRequestFailure(error)) return null;
  const { code, failureId, stage, status } = error;
  return {
    code,
    failureId,
    stage,
    // An action refused before sending got no answer, whatever status the server would give.
    status: stage === 'not-sent' ? null : status,
    outcomeUnknown: error instanceof DraftMutationRequestError && error.uncertain,
  };
}

/** The state effect of a failed authoring write; a failed read has none. */
export function authoringMutationOutcome(error: unknown): FailureOutcome | undefined {
  if (error instanceof DraftStructuralReloadError) return 'committed';
  // The request client raises this class only for a code that says nothing was committed.
  if (error instanceof WorkshopAuthoringApiError && error.stage === 'rejected') return 'rejected';
  const facts = error instanceof WorkshopDataError ? null : authoringFailureFacts(error);
  return facts === null ? undefined : workshopMutationOutcome(facts);
}

/**
 * Copyable facts for an authoring action, or null for local validation,
 * stale-editor checks and defects, which stay plain messages. A failed
 * request shows what its client filed; `operation` names a failure raised
 * without one.
 */
export function workshopAuthoringFailureDetails(error: unknown, operation: string): WorkshopFailureDetailsData | null {
  if (error instanceof DraftRevisionConflictError && isAuthoringRequestFailure(error.cause)) {
    return workshopAuthoringFailureDetails(error.cause, operation);
  }
  // The failed read behind a committed action holds the reference its server recorded.
  const facts = error instanceof DraftStructuralReloadError
    ? { status: null, ...authoringFailureFacts(error.cause), code: error.code }
    : authoringFailureFacts(error);
  if (facts === null) return null;
  return workshopClientFailureDetails(error, workshopRequestFailureContext(error, { subsystem: 'authoring', operation }, {
    ...facts,
    outcome: authoringMutationOutcome(error),
  }));
}
