'use client';
import { messages } from './messages';
import { translate, DEFAULT_LOCALE, type Locale, type LocalizedMessages } from '@daoyuan/i18n/core';
import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
} from '@daoyuan/domain/assets';

import { WORKSHOP_ENTRY_SOURCE_MAX_BYTES } from '@daoyuan/domain/entry-content/resource';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import {
  withWorkshopFailureUpload,
  workshopMutationFailureFactsDetails,
  presentWorkshopMutationFailureFacts,
  type WorkshopMutationFailureFacts,
  type WorkshopMutationFailureStage,
} from '@daoyuan/workshop-client/shell/client-http';
import type { WorkshopClientFailureContext } from '@daoyuan/workshop-observability/browser-reporter';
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

export class DraftStructuralReloadError extends Error {
  readonly code = 'DRAFT_RELOAD_REQUIRED' as const;
  readonly committed = true as const;

  constructor(options?: ErrorOptions) {
    super("The action completed, but local content could not be refreshed. Reload the latest draft.", options);
    this.name = 'DraftStructuralReloadError';
  }
}

export class DraftRevisionConflictError extends Error {
  constructor(
    message = "The draft was updated on another page",
    readonly failureId: string | null = null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'DraftRevisionConflictError';
  }
}

export class DraftMutationRequestError extends Error {
  constructor(
    message: string,
    readonly uncertain = false,
    readonly failureId: string | null = null,
    readonly code: string | null = null,
    options?: ErrorOptions,
    /** HTTP status of the response, when one arrived. */
    readonly status: number | null = null,
    readonly stage: WorkshopMutationFailureStage = status === null ? 'transport' : 'rejected',
  ) {
    super(message, options);
    this.name = 'DraftMutationRequestError';
  }
}

export class WorkshopAuthoringApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly failureId: string | null = null,
    readonly retryAfterMilliseconds: number | null = null,
    options?: ErrorOptions,
    /** A local precondition can reject the action before anything is sent. */
    readonly stage: Extract<WorkshopMutationFailureStage, 'rejected' | 'not-sent'> = 'rejected',
  ) {
    super(message, options);
    this.name = 'WorkshopAuthoringApiError';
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
  | 'IMAGE_EMPTY' | 'IMAGE_TOO_LARGE' | 'IMAGE_CONTENT_UNSUPPORTED'
  | 'IMAGE_DIMENSIONS_UNREADABLE' | 'IMAGE_EDGE_TOO_LARGE'
  | 'IMAGE_PIXEL_COUNT_TOO_LARGE';

function presentImageValidationFailure(code: WorkshopAuthoringValidationErrorCode, locale: Locale): string {
  const keyByCode = {
    IMAGE_EMPTY: 'failure.imageEmpty',
    IMAGE_TOO_LARGE: 'failure.imageTooLarge',
    IMAGE_CONTENT_UNSUPPORTED: 'failure.imageContentUnsupported',
    IMAGE_DIMENSIONS_UNREADABLE: 'failure.imageDimensionsUnreadable',
    IMAGE_EDGE_TOO_LARGE: 'failure.imageEdgeTooLarge',
    IMAGE_PIXEL_COUNT_TOO_LARGE: 'failure.imagePixelCountTooLarge',
  } as const;
  const params = code === 'IMAGE_TOO_LARGE' ? { value1: WORKSHOP_RAW_IMAGE_MAX_BYTES / (1024 * 1024) }
    : code === 'IMAGE_EDGE_TOO_LARGE' ? { value1: WORKSHOP_SOURCE_IMAGE_MAX_EDGE }
      : code === 'IMAGE_PIXEL_COUNT_TOO_LARGE' ? { value1: WORKSHOP_SOURCE_IMAGE_MAX_PIXELS } : undefined;
  return translate(messages, locale, keyByCode[code], params);
}

export function assetPathConflictMessage(locale: Locale = DEFAULT_LOCALE): string {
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

export type AuthoringFailureNotice<Key extends string = AuthoringMessageKey> =
  | Readonly<{ error: unknown; fallbackKey: Key }>
  | Readonly<{ messageKey: Key }>;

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
    if (error.kind === 'network') {
      return translate(messages, locale, "presentworkshopauthoringfailure.theNetworkConnectionWasInterruptedAndTheLatestDraft");
    }
    if (error.kind === 'decode') {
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
    case 'VALIDATION_RATE_LIMITED':
      return translate(messages, locale, "presentworkshopauthoringfailure.tooManyValidationRequestsTryAgainLater");
    case 'VALIDATION_CAPACITY_EXCEEDED':
      return translate(messages, locale, "presentworkshopauthoringfailure.thisAccountAlreadyHasQueuedOrRunningValidationWait");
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
  }
  const facts = authoringFailureFacts(error);
  return presentWorkshopMutationFailureFacts(facts, fallback, locale);
}

/** The shared transport facts of an authoring request failure; local failures have none. */
function authoringFailureFacts(error: unknown): WorkshopMutationFailureFacts | null {
  if (error instanceof WorkshopAuthoringApiError) {
    return {
      status: error.stage === 'not-sent' ? null : error.status,
      code: error.code, outcomeUnknown: false, failureId: error.failureId, stage: error.stage,
    };
  }
  if (error instanceof DraftRevisionConflictError) {
    return { status: 409, code: 'DRAFT_REVISION_CONFLICT', outcomeUnknown: false, failureId: error.failureId, stage: 'rejected' };
  }
  if (error instanceof DraftMutationRequestError) {
    return { status: error.status, code: error.code, outcomeUnknown: error.uncertain, failureId: error.failureId, stage: error.stage };
  }
  if (error instanceof WorkshopDataError) {
    // Reads change nothing, so a failed read never has an unknown outcome.
    return {
      status: error.status, code: error.code, outcomeUnknown: false, failureId: error.failureId,
      stage: error.kind === 'network' ? 'transport' : error.kind === 'decode' ? 'response' : 'rejected',
    };
  }
  return null;
}

export type WorkshopAuthoringFailureDetails = Readonly<{
  code: string | null;
  failureId: string | null;
  stage: string | null;
  httpStatus: number | null;
  outcome: string | null;
}>;

const NO_FAILURE_DETAILS: WorkshopAuthoringFailureDetails = Object.freeze({
  code: null, failureId: null, stage: null, httpStatus: null, outcome: null,
});

/**
 * Copyable facts without an operation, for state that records its operation
 * separately. A committed action whose refresh failed is partial, not unknown.
 */
export function getWorkshopAuthoringFailureDetails(error: unknown): WorkshopAuthoringFailureDetails {
  if (error instanceof DraftStructuralReloadError) {
    return { ...NO_FAILURE_DETAILS, code: error.code, stage: 'refresh', outcome: 'committed' };
  }
  const facts = authoringFailureFacts(error);
  if (facts === null) return NO_FAILURE_DETAILS;
  const details = workshopMutationFailureFactsDetails(facts, 'authoring');
  return {
    code: facts.code,
    failureId: facts.failureId,
    stage: facts.stage,
    httpStatus: facts.status,
    // A failed read has no state outcome to report.
    outcome: error instanceof WorkshopDataError ? null : details.outcome ?? null,
  };
}

/** The context the authoring request client reports each failed request under. */
const requestReports = new WeakMap<object, WorkshopClientFailureContext>();

/**
 * Keeps the context a failed authoring request is reported under, so a
 * surface that later sends the failure files it under the same operation,
 * endpoint and Ray ID.
 */
export function recordAuthoringRequestFailure(error: unknown, report: WorkshopClientFailureContext): void {
  if (typeof error === 'object' && error !== null) requestReports.set(error, report);
}

/** Whether the authoring request client saw this failure and applied its own reporting rule to it. */
export function authoringRequestFailureRecorded(error: unknown): boolean {
  return typeof error === 'object' && error !== null && requestReports.has(error);
}

/**
 * Adds the per-failure send to copyable authoring details. Only a failed
 * request can be sent: local checks and a committed action whose refresh
 * failed have no request of their own, so their details stay copy-only. The
 * same error must be passed on every render; its send is kept per error.
 */
export function withAuthoringFailureUpload(
  details: WorkshopFailureDetailsData,
  error: unknown,
): WorkshopFailureDetailsData {
  if (authoringFailureFacts(error) === null) return { ...details, error: details.error ?? error };
  return withWorkshopFailureUpload(details, error, authoringFailureReport(error, details.operation ?? 'authoring_request'));
}

function authoringFailureReport(error: unknown, operation: string): WorkshopClientFailureContext {
  const recorded = typeof error === 'object' && error !== null ? requestReports.get(error) : undefined;
  if (recorded !== undefined) return recorded;
  // A read through the shared Workshop data client is reported there under these labels.
  if (error instanceof WorkshopDataError && error.request !== undefined) {
    return {
      subsystem: 'observability', operation: 'request_data', endpoint: error.request.endpoint,
      ...(error.request.requestId === undefined ? {} : { requestId: error.request.requestId }),
    };
  }
  // Requests outside the request client, such as the image upload, file under the surface's operation.
  return { subsystem: 'authoring', operation };
}

/**
 * Copyable facts for an authoring action, or null for local validation and
 * stale-editor checks, which stay plain messages. A failed request also
 * carries its send.
 */
export function workshopAuthoringFailureDetails(error: unknown, operation: string): WorkshopFailureDetailsData | null {
  const details = getWorkshopAuthoringFailureDetails(error);
  return details.code === null && details.failureId === null && details.stage === null
    ? null
    : withAuthoringFailureUpload({ ...details, operation }, error);
}
