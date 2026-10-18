'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/data/messages';


import { useEffect, useRef } from 'react';

import {
  shouldWithdrawWorkshopData,
  WorkshopDataError,
} from '@/modules/client-data';
import type {
  ReviewSubmissionSectionQueryV2,
} from '@/modules/review/domain';
import { PublicationStatus } from '@/modules/review/ui/display/PublicationStatus';
import { RelationsPanel } from '@/modules/review/ui/display/RelationsPanel';
import { ResolutionEvidence } from '@/modules/review/ui/display/ResolutionEvidence';
import { ReviewDecision } from '@/modules/review/ui/display/ReviewDecision';
import { ReviewHero } from '@/modules/review/ui/display/ReviewHero';
import { ReviewIndexNav } from '@/modules/review/ui/display/ReviewIndexNav';
import { ReviewNotice } from '@/modules/review/ui/review-notice';
import { ReviewPage } from '@/modules/review/ui/review-page';
import {
  reviewPublicationPagePath,
  reviewSubmissionPagePath,
} from '@/modules/review/ui/routes';
import { PublicationRetry } from '@/modules/review/ui/client/publication-retry';
import {
  ReviewDataFailure,
  ReviewStaleData,
} from '@/modules/review/ui/client/review-data-failure';
import { ReviewDecisionForm } from '@/modules/review/ui/client/decision-form';
import {
  ReviewInlineDataState,
} from '@/modules/review/ui/client/inline-data-state';
import { StatePanel } from '@/modules/shell/static-ui/StatePanel';
import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';
import {
  useReviewPublication,
  useReviewSubmission,
  useReviewSubmissionSection,
} from './hooks';
import { ReviewAssetsSectionData } from './ReviewAssetsSectionData';
import { ReviewDiffData } from './ReviewDiffData';
import { ReviewEntriesSectionData } from './ReviewEntriesSectionData';
import {
  ReviewOpeningPresetsSectionData,
} from './ReviewOpeningPresetsSectionData';
import { ReviewReadmeSectionData } from './ReviewReadmeSectionData';
import { ReviewStylesSectionData } from './ReviewStylesSectionData';
import {
  ReviewSubmissionModalData,
  isModalTarget,
} from './ReviewSubmissionModalData';
import { ReviewValidationData } from './ReviewValidationData';
import { useReviewSectionSelection } from './use-review-section-selection';

/** Map historical section queries to flat section anchors; deep links scroll on the initial page. */
const SECTION_ANCHOR_IDS: Readonly<
  Record<ReviewSubmissionSectionQueryV2['kind'], string>
> = {
  package: 'review-package',
  relations: 'review-section-relations',
  entries: 'review-section-entries',
  'opening-presets': 'review-section-presets',
  'opening-preset': 'review-section-presets',
  entry: 'review-section-entries',
  readme: 'review-section-readme',
  styles: 'review-section-styles',
  style: 'review-section-styles',
  assets: 'review-section-assets',
  validation: 'review-section-validation',
  feedback: 'review-section-decision',
};

/** Review details match the release page: hero, content index, flat validation/diff/content/decision sections, and a relations/resolution/publication sidebar. Initial sections reuse prefetched detail; later pages and modal source load on demand. */
export function ReviewSubmissionData({
  initialSectionQuery,
  submissionId,
}: Readonly<{
  initialSectionQuery: ReviewSubmissionSectionQueryV2 | null;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const [sectionQuery, selectSection] = useReviewSectionSelection(
    submissionId,
    initialSectionQuery,
  );
  const detailState = useReviewSubmission(submissionId);
  const detail = detailState.data ?? null;
  const publicationId = detail?.decision?.outcome === 'approved'
    ? detail.decision.releasePublication.releasePublicationId
    : null;
  const publicationState = useReviewPublication(publicationId);
  // Rejected submissions load precise feedback with the decision instead of requiring page-by-page navigation.
  const feedbackState = useReviewSubmissionSection(
    submissionId,
    detail?.decision?.outcome === 'rejected'
      ? { kind: 'feedback', offset: 0 }
      : null,
  );

  const modalTarget = isModalTarget(sectionQuery) ? sectionQuery : null;

  // Flat sections remain mounted; non-modal deep links perform one scroll to their anchor.
  // Scroll each query only once so background refreshes do not move the reader.
  const scrolledQueryRef = useRef('');
  useEffect(() => {
    if (modalTarget || sectionQuery === null || !detail) return;
    const queryKey = JSON.stringify(sectionQuery);
    if (scrolledQueryRef.current === queryKey) return;
    scrolledQueryRef.current = queryKey;
    document
      .getElementById(SECTION_ANCHOR_IDS[sectionQuery.kind])
      ?.scrollIntoView();
  }, [modalTarget, sectionQuery, detail]);

  const accessError = [
    detailState.error,
    publicationState.error,
  ].find(shouldWithdrawWorkshopData);
  const error = accessError
    ?? (!detail ? detailState.error : undefined);

  if (error) {
    return (
      <ReviewDataFailure
        error={error}
        notFoundWhenMissing={error === detailState.error && !detail}
        onRetry={() => {
          void detailState.mutate();
          if (publicationId) void publicationState.mutate();
        }}
        returnTo={reviewSubmissionPagePath(submissionId, sectionQuery)}
      />
    );
  }

  const busy = detailState.isLoading || publicationState.isLoading;

  if (!detail) {
    return (
      <ReviewPage
        busy
        lead={translateCopy("reviewsubmissiondata.reviewThisSubmissionSContentValidationReportAndVersion")}
        title={translateCopy("reviewsubmissiondata.reviewSubmission")}
      >
        <StatePanel
          eyebrow={translateCopy("reviewsubmissiondata.reviewDetails")}
          title={translateCopy("reviewsubmissiondata.loadingSubmittedContent")}
          description={translateCopy("reviewsubmissiondata.loadingValidationDependencyChecksDiffsAndSubmittedContent")}
        />
      </ReviewPage>
    );
  }

  const publication = publicationState.data ?? null;
  const staleError = detailState.error
    ?? (publication ? publicationState.error : undefined);
  const mutationsDisabled = Boolean(staleError);
  const { submission } = detail;
  if (
    publication
    && (
      publication.packageId !== submission.packageId
      || publication.version !== submission.version
    )
  ) {
    return (
      <ReviewDataFailure
        fallbackTitle={translateCopy("reviewerrorview.reviewDataIsTemporarilyUnavailable")}
        contextDescription={translateCopy("reviewerrorview.noSubmissionOrPublicationTaskChangedRetryLaterIf")}
        error={publicationState.error ?? new WorkshopDataError(
          'decode',
          'The publication data does not match the review submission.',
          null,
          'REVIEW_DATA_INTEGRITY_FAILED',
        )}
        onRetry={publicationState.mutate}
        returnTo={reviewSubmissionPagePath(submissionId, sectionQuery)}
      />
    );
  }

  const validationCount = detail.validation?.findingCount ?? 0;
  const diffSummary = detail.diff?.summary;
  const diffCount = diffSummary
    ? diffSummary.packageFieldChanges
      + diffSummary.relationChanges
      + diffSummary.entryChanges
      + diffSummary.assetChanges
      + diffSummary.textFileChanges
    : 0;
  const entryLabels = detail.locatorOptions?.entries ?? [];
  const modalTitle = modalTarget === null
    ? ''
    : modalTarget.kind === 'entry'
      ? entryLabels.find(({ id }) => id === modalTarget.entryId)?.label
        ?? modalTarget.entryId
      : modalTarget.kind === 'style'
        ? modalTarget.path
        : modalTarget.entryId;

  return (
    <ReviewPage
      busy={busy}
      lead={translateCopy("reviewsubmissiondata.reviewThisSubmissionSContentValidationReportAndVersion")}
      title={`${submission.displayName} v${submission.version}`}
    >
      <div className="c-review-detail l-stack l-stack--lg">
        <ReviewHero
          decision={detail.decision}
          submission={submission}
          summary={detail.summary}
          tags={detail.tags}
        />
        <ReviewIndexNav
          diffCount={diffCount}
          summary={detail.contentSummary}
          validationCount={validationCount}
        />
        <ReviewStaleData
          error={staleError}
          active={mutationsDisabled}
          onRetry={() => {
            void detailState.mutate();
            if (publicationId) void publicationState.mutate();
          }}
        >
          <div className="c-pub-release__layout">
            <div className="c-pub-release__content l-stack l-stack--lg">
              <ReviewValidationData
                submissionId={submission.submissionId}
                validation={detail.validation}
              />
              <ReviewDiffData
                metadata={detail.diff}
                submissionId={submission.submissionId}
              />
              {detail.contentSummary.assetCount > 0 ? (
                <ReviewAssetsSectionData
                  submissionId={submission.submissionId}
                />
              ) : null}
              {detail.contentSummary.hasReadme ? (
                <ReviewReadmeSectionData
                  submissionId={submission.submissionId}
                />
              ) : null}
              <ReviewEntriesSectionData
                onSelectSection={selectSection}
                submissionId={submission.submissionId}
              />
              {detail.contentSummary.styleCount > 0 ? (
                <ReviewStylesSectionData
                  onSelectSection={selectSection}
                  submissionId={submission.submissionId}
                />
              ) : null}
              {detail.contentSummary.openingPresetCount > 0 ? (
                <ReviewOpeningPresetsSectionData
                  onSelectSection={selectSection}
                  submissionId={submission.submissionId}
                />
              ) : null}
              {detail.decision === null ? (
                <ReviewDecisionForm
                  disabled={mutationsDisabled}
                  key={`review-decision:${submission.submissionId}`}
                  locatorOptions={detail.locatorOptions}
                  mutationToken={detail.mutationToken}
                  submissionId={submission.submissionId}
                  targetLabel={translateCopy("reviewsubmissiondata.vSubmission", { value1: String(submission.displayName), value2: String(submission.version), value3: String(submission.packageId), value4: String(submission.submissionId) })}
                />
              ) : (
                <ReviewDecision
                  decision={detail.decision}
                  feedback={feedbackState.data?.kind === 'feedback'
                    ? feedbackState.data
                    : null}
                  key={`review-decision:${submission.submissionId}`}
                  onSelectSection={selectSection}
                  submissionId={submission.submissionId}
                />
              )}
            </div>
            <aside className="c-pub-release__sidebar l-stack">
              <RelationsPanel relations={detail.relations} />
              <ResolutionEvidence evidence={detail.resolution} />
              {publication ? (
                <>
                  <PublicationStatus publication={publication}>
                    {publication.canRetry ? (
                      <PublicationRetry
                        disabled={mutationsDisabled}
                        key={publication.attempts.at(-1)?.attemptId
                          ?? 'unattempted'}
                        releasePublicationId={publication.releasePublicationId}
                        targetLabel={translateCopy("reviewpublicationdata.publication", { value1: String(publication.packageId), value2: String(publication.version), value3: String(publication.releasePublicationId) })}
                      />
                    ) : null}
                  </PublicationStatus>
                  <ReviewNotice>
                    <WorkshopNavigationLink
                      href={reviewPublicationPagePath(
                        publication.releasePublicationId,
                      )}
                    >
                      {translateCopy("reviewsubmissiondata.openSeparatePublicationRecord")}</WorkshopNavigationLink>
                  </ReviewNotice>
                </>
              ) : publicationId !== null ? (
                <ReviewInlineDataState
                  error={publicationState.error}
                  kind="publication"
                  onRetry={() => { void publicationState.mutate(); }}
                />
              ) : null}
            </aside>
          </div>
        </ReviewStaleData>
        <ReviewSubmissionModalData
          onClose={() => { selectSection(null); }}
          submissionId={submission.submissionId}
          target={modalTarget}
          title={modalTitle}
        />
      </div>
    </ReviewPage>
  );
}
