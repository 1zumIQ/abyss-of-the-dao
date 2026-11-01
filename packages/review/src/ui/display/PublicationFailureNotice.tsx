'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import {
  publicationAttemptLeaseExpiredFailureV1,
} from '@daoyuan/publication/domain/attempt';
import type {
  PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
import { presentPublicationFailure } from '@daoyuan/publication/domain/failure-presentation';
import { useLocale } from '@daoyuan/i18n/react';

function getStatusPresentationLabels(locale: Locale = DEFAULT_LOCALE) {
  return Object.freeze({
  pending: { label: translate(messages, locale, "statuspresentation.awaitingPublication"), variant: 'outline' },
  running: { label: translate(messages, locale, "statuspresentation.publishing"), variant: 'info' },
  failed: { label: translate(messages, locale, "statuspresentation.publicationFailed"), variant: 'destructive' },
  succeeded: { label: translate(messages, locale, "statuspresentation.publishedSuccessfully"), variant: 'success' },
} as const);
}


function getInterruptedPresentation(locale: Locale = DEFAULT_LOCALE) {
  return Object.freeze({
  label: translate(messages, locale, "interruptedpresentation.awaitingRetry"),
  variant: 'warning',
} as const);
}





type PublicationPresentationStatus = keyof ReturnType<typeof getStatusPresentationLabels>;

export function getPublicationExecutionAttention(publication: Readonly<{
  status: PublicationPresentationStatus;
  canRetry: boolean;
  retryAvailableAt: string | null;
}>): PublicationFailureV1 | null {
  return publication.status === 'running'
    && (publication.canRetry || publication.retryAvailableAt !== null)
    ? publicationAttemptLeaseExpiredFailureV1
    : null;
}

export function getPublicationStatusPresentation(
  status: PublicationPresentationStatus,
  attention: PublicationFailureV1 | null, locale: Locale = DEFAULT_LOCALE,
) {
  return attention === null ? getStatusPresentationLabels(locale)[status] : getInterruptedPresentation(locale);
}

export function PublicationFailureNotice({
  failure,
}: Readonly<{ failure: PublicationFailureV1 }>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const failureClassificationLabels: Readonly<
Record<PublicationFailureV1['classification'], string>
> = Object.freeze({
  workflow_start: translateCopy("failureclassificationlabels.workflowStart"),
  configuration: translateCopy("failureclassificationlabels.publicationConfiguration"),
  source_integrity: translateCopy("failureclassificationlabels.sourceContentIntegrity"),
  content_build: translateCopy("failureclassificationlabels.contentBuild"),
  artifact_build: translateCopy("failureclassificationlabels.artifactBuild"),
  signing: translateCopy("failureclassificationlabels.signing"),
  object_write: translateCopy("failureclassificationlabels.objectWrite"),
  object_verification: translateCopy("failureclassificationlabels.objectVerification"),
  finalization: translateCopy("failureclassificationlabels.finalConfirmation"),
  publication_terminated: translateCopy("failureclassificationlabels.publicationTerminated"),
  cleanup: translateCopy("failureclassificationlabels.cleanup"),
  infrastructure: translateCopy("failureclassificationlabels.infrastructure"),
});
  return (
    <div className="c-workshop-notice c-review-failure" data-tone="error" role="alert">
      <strong>{presentPublicationFailure(failure, locale)}</strong>
      <span className="c-review-failure__meta">
        <code className="c-mono">{failure.code}</code>
        {' · '}
        {failureClassificationLabels[failure.classification]}
        {' · '}
        {failure.retryable ? translateCopy("publicationfailurenotice.retryable") : translateCopy("publicationfailurenotice.notRetryable")}
      </span>
    </div>
  );
}
