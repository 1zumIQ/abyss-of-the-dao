'use client';
import { messages } from '@/modules/authoring/ui/messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';

import { WorkshopDataError } from '@/modules/client-data';

export type DraftMutationObservationErrorCode =
  | 'CURRENT_SECTION_CHANGED'
  | 'DRAFT_REVISION_CHANGED'
  | 'DRAFT_SAVE_PENDING';

export class DraftMutationObservationError extends Error {
  constructor(readonly code: DraftMutationObservationErrorCode) {
    super(code === 'CURRENT_SECTION_CHANGED'
      ? "The current editor section has changed. Reload and retry."
      : code === 'DRAFT_REVISION_CHANGED'
        ? "The draft version has changed. Reload and retry."
        : "The previous update has not been saved. Reload the current section before saving again.");
    this.name = 'DraftMutationObservationError';
  }
}

export class DraftStructuralReloadError extends Error {
  readonly code = 'DRAFT_RELOAD_REQUIRED' as const;
  readonly committed = true as const;

  constructor() {
    super("The action completed, but local content could not be refreshed. Reload the latest draft.");
    this.name = 'DraftStructuralReloadError';
  }
}

export class DraftRevisionConflictError extends Error {
  constructor(message = "The draft was updated on another page", readonly failureId: string | null = null) {
    super(message);
    this.name = 'DraftRevisionConflictError';
  }
}

export class DraftMutationRequestError extends Error {
  constructor(
    message: string,
    readonly uncertain = false,
    readonly failureId: string | null = null,
    readonly code: string | null = null,
  ) {
    super(message);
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
  ) {
    super(message);
    this.name = 'WorkshopAuthoringApiError';
  }
}

export class WorkshopAuthoringValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkshopAuthoringValidationError';
  }
}

/** Converts authoring transport failures into safe, actionable UI copy. */
export const ASSET_PATH_CONFLICT_MESSAGE = assetPathConflictMessage();

export function assetPathConflictMessage(locale: Locale = DEFAULT_LOCALE): string {
  return translate(messages, locale, 'failure.assetPathConflict');
}

type AuthoringMessageKey = keyof typeof messages.en;
let englishMessageKeys: ReadonlyMap<string, AuthoringMessageKey> | undefined;

/** Coordinator snapshots retain English copy; localize it where the UI renders it. */
export function localizeDraftSaveMessage(
  message: string | null | undefined,
  locale: Locale,
): string | null | undefined {
  if (!message || locale === DEFAULT_LOCALE) return message;
  if (!englishMessageKeys) {
    // Built once instead of scanning the catalog on every render; the first key wins.
    const keys = new Map<string, AuthoringMessageKey>();
    for (const key of Object.keys(messages.en) as AuthoringMessageKey[]) {
      if (!keys.has(messages.en[key])) keys.set(messages.en[key], key);
    }
    englishMessageKeys = keys;
  }
  const key = englishMessageKeys.get(message);
  return key === undefined ? message : translate(messages, locale, key);
}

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
  switch (error.status) {
    case 401:
      return translate(messages, locale, "presentworkshopauthoringfailure.yourSessionHasExpiredSignInAgainAndRetry");
    case 403:
      return translate(messages, locale, "presentworkshopauthoringfailure.thisAccountDoesNotHavePermissionToPerformThis");
    case 409:
      return translate(messages, locale, "presentworkshopauthoringfailure.theServerStateHasChangedReloadAndRetry");
    case 413:
      return translate(messages, locale, "presentworkshopauthoringfailure.theSubmittedContentIsTooLargeAdjustItAnd");
    case 415:
    case 422:
      return translate(messages, locale, "presentworkshopauthoringfailure.theSubmittedContentDoesNotMeetTheCurrentRequirements");
    case 429:
      return translate(messages, locale, "presentworkshopauthoringfailure.tooManyRequestsTryAgainLater");
    case 503:
      return translate(messages, locale, "presentworkshopauthoringfailure.theServiceIsTemporarilyUnavailableTryAgainLater");
    default:
      return fallback;
  }
}

export type WorkshopAuthoringFailureDetails = Readonly<{
  code: string | null;
  failureId: string | null;
}>;

export function getWorkshopAuthoringFailureDetails(error: unknown): WorkshopAuthoringFailureDetails {
  if (error instanceof WorkshopAuthoringApiError || error instanceof DraftMutationRequestError || error instanceof WorkshopDataError) {
    return { code: error.code, failureId: error.failureId };
  }
  if (error instanceof DraftRevisionConflictError) {
    return { code: 'DRAFT_REVISION_CONFLICT', failureId: error.failureId };
  }
  return { code: null, failureId: null };
}
