import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import type { WorkshopRequestReport } from '@daoyuan/workshop-client/data';
import { presentWorkshopMutationFailure, WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { messages } from './messages';

const reviewFailureKeys: Readonly<Record<string, keyof typeof messages.en>> = {
  REVIEW_OWNER_INELIGIBLE: 'presentreviewdecisionfailure.theModAuthorIsNotEligibleToPublishSo',
  REVIEW_DEPENDENCY_INVALID: 'presentreviewdecisionfailure.currentPublicationChecksFailedSoApprovalDidNotComplete',
  REVIEW_FEEDBACK_LOCATOR_INVALID: 'presentreviewdecisionfailure.theFeedbackTargetOrLocationIsInvalidSoThe',
  PUBLICATION_NOT_RETRYABLE: 'publicationretry.theCurrentStatusDoesNotAllowRetries',
};

/** Resuming a retryable publication and recovering a terminal one are the same request. */
export const RETRY_PUBLICATION: WorkshopRequestReport = { subsystem: 'publication', operation: 'retry_publication' };

/** Review and publication actions share transport safety and capability-owned code copy. */
export function presentReviewMutationFailure(
  error: unknown,
  fallbackKey: keyof typeof messages.en,
  locale: Locale = DEFAULT_LOCALE,
): string {
  if (error instanceof WorkshopMutationError && !error.outcomeUnknown
    && error.code !== null && Object.hasOwn(reviewFailureKeys, error.code)
    && (error.code !== 'PUBLICATION_NOT_RETRYABLE' || error.status === 409)) {
    return translate(messages, locale, reviewFailureKeys[error.code]!);
  }
  return presentWorkshopMutationFailure(error, translate(messages, locale, fallbackKey), locale);
}
