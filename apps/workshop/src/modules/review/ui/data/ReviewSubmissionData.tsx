'use client';

import {
  shouldWithdrawWorkshopData,
} from '@/modules/client-data';
import type {
  ReviewSubmissionSectionQueryV2,
} from '@/modules/review/domain';
import { PublicationStatus } from '@/modules/review/ui/display/PublicationStatus';
import { ResolutionEvidence } from '@/modules/review/ui/display/ResolutionEvidence';
import { ReviewDecision } from '@/modules/review/ui/display/ReviewDecision';
import { SubmissionContent } from '@/modules/review/ui/display/SubmissionContent';
import { SubmissionSummary } from '@/modules/review/ui/display/SubmissionSummary';
import { ValidationReport } from '@/modules/review/ui/display/ValidationReport';
import { ReviewNotice } from '@/modules/review/ui/review-notice';
import { ReviewPage } from '@/modules/review/ui/review-page';
import {
  reviewPublicationPagePath,
  reviewSubmissionPagePath,
} from '@/modules/review/ui/routes';
import type {
  ReviewSectionSelect,
} from '@/modules/review/ui/review-section-link';
import { PublicationRetry } from '@/modules/review/ui/client/publication-retry';
import {
  ReviewDataFailure,
  ReviewStaleData,
} from '@/modules/review/ui/client/review-data-failure';
import { ReviewDecisionForm } from '@/modules/review/ui/client/decision-form';
import { ReviewErrorView } from '@/modules/review/ui/client/review-error-view';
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
import { ReviewDiffData } from './ReviewDiffData';
import { ReviewEntryInspector } from './ReviewEntryInspector';
import { useReviewSectionSelection } from './use-review-section-selection';

export function ReviewSubmissionData({
  initialSectionQuery,
  submissionId,
}: Readonly<{
  initialSectionQuery: ReviewSubmissionSectionQueryV2 | null;
  submissionId: string;
}>) {
  const [sectionQuery, selectSection] = useReviewSectionSelection(
    submissionId,
    initialSectionQuery,
  );
  const detailState = useReviewSubmission(submissionId);
  const sectionState = useReviewSubmissionSection(submissionId, sectionQuery);
  const publicationId = detailState.data?.decision?.outcome === 'approved'
    ? detailState.data.decision.releasePublication.releasePublicationId
    : null;
  const publicationState = useReviewPublication(publicationId);
  const accessError = [
    detailState.error,
    sectionState.error,
    publicationState.error,
  ].find(shouldWithdrawWorkshopData);
  const error = accessError
    ?? (!detailState.data ? detailState.error : undefined);

  if (error) {
    return (
      <ReviewDataFailure
        error={error}
        notFoundWhenMissing={error === detailState.error && !detailState.data}
        onRetry={() => {
          void detailState.mutate();
          if (sectionQuery) void sectionState.mutate();
          if (publicationId) void publicationState.mutate();
        }}
        returnTo={reviewSubmissionPagePath(submissionId, sectionQuery)}
      />
    );
  }

  const detail = detailState.data;
  const busy = detailState.isLoading
    || sectionState.isLoading
    || publicationState.isLoading;

  if (!detail) {
    return (
      <ReviewPage
        busy
        lead="核对本次提交内容、校验报告与版本差异；作者文本只会展示，不会执行。"
        title="审核提交"
      >
        <StatePanel
          eyebrow="审核详情"
          title="正在读取本次提交内容…"
          description="正在加载校验、依赖检查、差异与本次提交内容。"
        />
      </ReviewPage>
    );
  }

  const section = sectionState.data ?? null;
  const publication = publicationState.data ?? null;
  const staleError = detailState.error
    ?? (sectionState.data ? sectionState.error : undefined)
    ?? (publicationState.data ? publicationState.error : undefined);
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
      <ReviewErrorView
        reset={() => { void publicationState.mutate(); }}
      />
    );
  }

  const anchorSections = [
    { id: 'review-section-overview', label: '概览' },
    { id: 'review-section-validation', label: '校验报告' },
    { id: 'review-section-resolution', label: '依赖检查' },
    { id: 'review-section-diff', label: '变更摘要' },
    { id: 'review-section-content', label: '本次提交内容' },
    { id: 'review-section-decision', label: '审核决定' },
    ...(publication
      ? [{ id: 'review-section-publication', label: '发布状态' }]
      : []),
  ] as const;

  return (
    <ReviewPage
      busy={busy}
      lead="核对本次提交内容、校验报告与版本差异；作者文本只会展示，不会执行。"
      title={`${submission.displayName} v${submission.version}`}
    >
      <div className="c-review-detail">
        <nav className="c-review-detail__nav" aria-label="审核分区导航">
          {anchorSections.map((item) => (
            <a
              className="c-review-detail__nav-link"
              href={`#${item.id}`}
              key={item.id}
            >
              {item.label}
            </a>
          ))}
        </nav>
        <ReviewStaleData
          error={staleError}
          active={mutationsDisabled}
          onRetry={() => {
            void detailState.mutate();
            if (sectionQuery) void sectionState.mutate();
            if (publicationId) void publicationState.mutate();
          }}
        >
          <ReviewSubmissionSections
            detail={detail}
            mutationsDisabled={mutationsDisabled}
            onSelectSection={selectSection}
            publication={publication}
            publicationError={publicationState.error}
            publicationId={publicationId}
            publicationRetry={() => { void publicationState.mutate(); }}
            section={section}
            sectionError={sectionState.error}
            sectionQuery={sectionQuery}
            sectionRetry={() => { void sectionState.mutate(); }}
          />
        </ReviewStaleData>
      </div>
    </ReviewPage>
  );
}

function ReviewSubmissionSections({
  detail,
  mutationsDisabled,
  onSelectSection,
  publication,
  publicationError,
  publicationId,
  publicationRetry,
  section,
  sectionError,
  sectionQuery,
  sectionRetry,
}: Readonly<{
  detail: NonNullable<ReturnType<typeof useReviewSubmission>['data']>;
  mutationsDisabled: boolean;
  onSelectSection: ReviewSectionSelect;
  publication: ReturnType<typeof useReviewPublication>['data'] | null;
  publicationError: unknown;
  publicationId: string | null;
  publicationRetry: () => void;
  section: ReturnType<typeof useReviewSubmissionSection>['data'] | null;
  sectionError: unknown;
  sectionQuery: ReviewSubmissionSectionQueryV2 | null;
  sectionRetry: () => void;
}>) {
  const { submission, decision } = detail;
  return (
    <div className="c-review-detail__layout">
      <div className="c-review-detail__aside">
        <SubmissionSummary submission={submission} />
        <ResolutionEvidence evidence={detail.resolution} />
        {publication ? (
          <>
            <PublicationStatus publication={publication}>
              {publication.canRetry ? (
                <PublicationRetry
                  disabled={mutationsDisabled}
                  key={publication.attempts.at(-1)?.attemptId ?? 'unattempted'}
                  releasePublicationId={publication.releasePublicationId}
                  targetLabel={`${publication.packageId}@${
                    publication.version
                  }（发布 ${publication.releasePublicationId}）`}
                />
              ) : null}
            </PublicationStatus>
            <ReviewNotice>
              <WorkshopNavigationLink href={reviewPublicationPagePath(publication.releasePublicationId)}>
                打开独立发布记录
              </WorkshopNavigationLink>
            </ReviewNotice>
          </>
        ) : publicationId !== null ? (
          <ReviewInlineDataState
            error={publicationError}
            kind="publication"
            onRetry={publicationRetry}
          />
        ) : null}
      </div>
      <div className="c-review-detail__main">
        <ValidationReport
          findings={section?.kind === 'validation' ? section : null}
          onSelectSection={onSelectSection}
          submissionId={submission.submissionId}
          validation={detail.validation}
        />
        <ReviewDiffData
          metadata={detail.diff}
          submissionId={submission.submissionId}
        />
        <SubmissionContent
          onSelectSection={onSelectSection}
          renderEntry={(entrySection) => (
            <ReviewEntryInspector
              section={entrySection}
              submissionId={submission.submissionId}
            />
          )}
          section={section}
          submissionId={submission.submissionId}
          summary={detail.contentSummary}
        />
        {sectionQuery !== null && section === null ? (
          <ReviewInlineDataState
            error={sectionError}
            key="review-section-state"
            kind="section"
            onRetry={sectionRetry}
          />
        ) : null}
        {decision === null ? (
          <ReviewDecisionForm
            disabled={mutationsDisabled}
            key={`review-decision:${submission.submissionId}`}
            locatorOptions={detail.locatorOptions}
            mutationToken={detail.mutationToken}
            submissionId={submission.submissionId}
            targetLabel={`${submission.displayName} v${submission.version}（${
              submission.packageId
            }；提交 ${submission.submissionId}）`}
          />
        ) : (
          <ReviewDecision
            decision={decision}
            feedback={section?.kind === 'feedback' ? section : null}
            key={`review-decision:${submission.submissionId}`}
            onSelectSection={onSelectSection}
            submissionId={submission.submissionId}
          />
        )}
      </div>
    </div>
  );
}
