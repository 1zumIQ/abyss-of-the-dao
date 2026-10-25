'use client';
import { messages } from '@/modules/authoring/ui/messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import {
  workshopMutationFailureFactsDetails,
  workshopMutationFailureMessageKey,
  type WorkshopMutationFailureFacts,
  type WorkshopMutationFailureMessageKey,
  type WorkshopMutationFailureStage,
} from '@daoyuan/workshop-client/shell/client-http';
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
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'WorkshopAuthoringValidationError';
  }
}

export function assetPathConflictMessage(locale: Locale = DEFAULT_LOCALE): string {
  return translate(messages, locale, 'failure.assetPathConflict');
}

type AuthoringMessageKey = keyof typeof messages.en;

/** Coordinator snapshots carry a message key or the failure itself; the UI renders it in its locale. */
export type DraftSaveMessage = Readonly<{ messageKey: AuthoringMessageKey }> | Readonly<{ error: unknown }>;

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
  if (error instanceof WorkshopAuthoringValidationError) return error.message;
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
      return translate(messages, locale, "presentworkshopauthoringfailure.thisAccountSImageStorageIsFullRemoveUnused");
    case 'SOURCE_SIZE_EXCEEDED':
      return translate(messages, locale, "presentworkshopauthoringfailure.theOriginalImageExceedsTheUploadSizeLimitCompress");
    case 'NORMALIZED_SIZE_EXCEEDED':
      return translate(messages, locale, "presentworkshopauthoringfailure.theProcessedImageIsStillTooLargeReduceIts");
    case 'NORMALIZATION_FAILED':
      return translate(messages, locale, "presentworkshopauthoringfailure.imageProcessingDidNotCompleteRetryLater");
    case 'NORMALIZATION_PROVIDER_UNAVAILABLE':
      return translate(messages, locale, "presentworkshopauthoringfailure.theImageProcessingServiceIsTemporarilyUnavailableUploadAgain");
    case 'ASSET_PATH_CONFLICT':
      return assetPathConflictMessage(locale);
  }
  const facts = authoringFailureFacts(error);
  const sharedKey = facts === null ? null : workshopMutationFailureMessageKey(facts);
  return sharedKey === null ? fallback : translate(messages, locale, authoringKeyBySharedKey[sharedKey]);
}

/** Authoring keeps its own terms for the shared failure classes. */
const authoringKeyBySharedKey = {
  'mutationfailure.serviceUnavailable': 'presentworkshopauthoringfailure.theServiceIsTemporarilyUnavailableTryAgainLater',
  'mutationfailure.sessionExpired': 'presentworkshopauthoringfailure.yourSessionHasExpiredSignInAgainAndRetry',
  'mutationfailure.forbidden': 'presentworkshopauthoringfailure.thisAccountDoesNotHavePermissionToPerformThis',
  'mutationfailure.stateChanged': 'presentworkshopauthoringfailure.theServerStateHasChangedReloadAndRetry',
  'mutationfailure.tooLarge': 'presentworkshopauthoringfailure.theSubmittedContentIsTooLargeAdjustItAnd',
  'mutationfailure.invalidContent': 'presentworkshopauthoringfailure.theSubmittedContentDoesNotMeetTheCurrentRequirements',
  'mutationfailure.rateLimited': 'presentworkshopauthoringfailure.tooManyRequestsTryAgainLater',
  'mutationfailure.networkUnconfirmed': 'presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState',
  'mutationfailure.outcomeUnconfirmed': 'presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState',
  'mutationfailure.incompleteState': 'presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState',
} as const satisfies Record<WorkshopMutationFailureMessageKey, AuthoringMessageKey>;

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

/**
 * Copyable facts for an authoring action, or null for local validation and
 * stale-editor checks, which stay plain messages.
 */
export function workshopAuthoringFailureDetails(error: unknown, operation: string): WorkshopFailureDetailsData | null {
  const details = getWorkshopAuthoringFailureDetails(error);
  return details.code === null && details.failureId === null && details.stage === null
    ? null
    : { ...details, operation };
}
