'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import type {
  PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { presentPublicationFailure } from '@daoyuan/publication/domain/failure-presentation';

const statusPresentations = {
  pending: { labelKey: 'statuspresentation.awaitingPublication', variant: 'info' },
  running: { labelKey: 'statuspresentation.publishing', variant: 'info' },
  failed: { labelKey: 'statuspresentation.publicationFailed', variant: 'destructive' },
  succeeded: { labelKey: 'statuspresentation.publishedSuccessfully', variant: 'success' },
} as const;

type PublicationPresentationStatus = keyof typeof statusPresentations;

export function getPublicationStatusPresentation(
  status: PublicationPresentationStatus,
  locale: Locale = DEFAULT_LOCALE,
) {
  const { labelKey, variant } = statusPresentations[status];
  return { label: translate(messages, locale, labelKey), variant };
}

export function PublicationFailureNotice({
  failure,
}: Readonly<{ failure: PublicationFailureV1 }>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const failureClassificationLabels: Readonly<Record<PublicationFailureV1['classification'], string>> = {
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
  };
  return (
    <div className="c-workshop-notice c-review-failure" data-tone="error" role="alert">
      <strong>{presentPublicationFailure(failure, locale)}</strong>
      <span className="c-review-failure__meta">
        {failureClassificationLabels[failure.classification]}
        {' · '}
        {failure.retryable ? translateCopy("publicationfailurenotice.retryable") : translateCopy("publicationfailurenotice.notRetryable")}
      </span>
      <FailureDetails line operation="publication" code={failure.code} stage={failure.classification} />
    </div>
  );
}
