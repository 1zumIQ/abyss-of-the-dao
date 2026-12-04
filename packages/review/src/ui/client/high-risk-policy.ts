import { messages } from './messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import type {
  HighRiskConfirmationPolicy,
} from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';

export function reviewDecisionConfirmationPolicy(
  action: 'approve' | 'reject',
  targetLabel: string, locale: Locale = DEFAULT_LOCALE,
): HighRiskConfirmationPolicy {
  if (action === 'approve') {
    return {
      title: translate(messages, locale, "reviewdecisionconfirmationpolicy.approveAndStartPublication"),
      confirmLabel: translate(messages, locale, "reviewdecisionconfirmationpolicy.confirmApprovalAndPublication"),
      targetLabel,
      consequence: translate(messages, locale, "reviewdecisionconfirmationpolicy.theApprovalDecisionIsSavedPermanentlyAndAutomaticallyStarts"),
      irreversibility: translate(messages, locale, "reviewdecisionconfirmationpolicy.afterApprovalThisSubmissionCannotBeRejectedLaterPublication"),
    };
  }
  return {
    title: translate(messages, locale, "reviewdecisionconfirmationpolicy.rejectAndRequestRevisions"),
    confirmLabel: translate(messages, locale, "reviewdecisionform.confirmRejection"),
    targetLabel,
    consequence: translate(messages, locale, "reviewdecisionconfirmationpolicy.theRejectionReasonAndPreciseFeedbackAreSavedPermanently"),
    irreversibility: translate(messages, locale, "reviewdecisionconfirmationpolicy.afterRejectionThisSubmissionCannotBeApproved"),
  };
}

/** Confirms a recovery from a non-retryable failure, which re-runs the approved version. */
export function publicationRecoveryConfirmationPolicy(
  targetLabel: string, locale: Locale = DEFAULT_LOCALE,
): HighRiskConfirmationPolicy {
  return {
    title: translate(messages, locale, "publicationrecoveryconfirmationpolicy.restartAfterAPermanentFailure"),
    confirmLabel: translate(messages, locale, "publicationrecoveryconfirmationpolicy.confirmRestart"),
    targetLabel,
    consequence: translate(messages, locale, "publicationrecoveryconfirmationpolicy.theApprovedVersionIsPublishedAgainWithEveryCheck"),
    irreversibility: translate(messages, locale, "publicationrecoveryconfirmationpolicy.aRestartCannotBeCancelledAndIsAudited"),
  };
}

export function publicationRetryConfirmationPolicy(
  targetLabel: string, locale: Locale = DEFAULT_LOCALE,
): HighRiskConfirmationPolicy {
  return {
    title: translate(messages, locale, "publicationretryconfirmationpolicy.registerANewPublicationRetry"),
    confirmLabel: translate(messages, locale, "publicationretryconfirmationpolicy.confirmPublicationRetry"),
    targetLabel,
    consequence: translate(messages, locale, "publicationretryconfirmationpolicy.theSystemStartsANewAttemptFromCurrentPublication"),
    irreversibility: translate(messages, locale, "publicationretryconfirmationpolicy.theRegisteredRetryAttemptCannotBeCancelledOrDeleted"),
  };
}
