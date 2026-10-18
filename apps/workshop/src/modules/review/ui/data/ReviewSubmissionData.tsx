'use client';

import Link from 'next/link';
import { notFound } from 'next/navigation';

import {
  shouldWithdrawWorkshopData,
  workshopDataAccessKind,
} from '@/modules/client-data';
import type {
  ReviewSubmissionSectionQueryV1,
} from '@/modules/review/domain';
import {
  PublicationStatus,
  ResolutionEvidence,
  ReviewDecision,
  SubmissionContent,
  SubmissionSummary,
  ValidationReport,
  isReviewClaimControlVisible,
  ReviewNotice,
  ReviewPage,
  reviewSubmissionPagePath,
} from '@/modules/review/ui';
import {
  PublicationRetry,
  ReviewAccessNotice,
  ReviewClaimControl,
  ReviewDecisionForm,
  ReviewErrorView,
  ReviewInlineDataState,
} from '@/modules/review/ui/client';
import { StatePanel } from '@/modules/shell/ui';
import {
  useReviewPublication,
  useReviewSubmission,
  useReviewSubmissionSection,
} from './hooks';
import { ReviewDiffData } from './ReviewDiffData';
import { reviewPublicationPagePath } from './routes';

export function ReviewSubmissionData({
  sectionQuery,
  submissionId,
}: Readonly<{
  sectionQuery: ReviewSubmissionSectionQueryV1 | null;
  submissionId: string;
}>) {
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
    const access = workshopDataAccessKind(error);
    if (access === 'not_found') notFound();
    if (access === 'authentication' || access === 'forbidden') {
      return (
        <ReviewAccessNotice
          kind={access}
          returnTo={reviewSubmissionPagePath(submissionId, sectionQuery)}
        />
      );
    }
    return (
      <ReviewErrorView
        errorName={error instanceof Error ? error.name : 'ReviewSubmissionError'}
        reset={() => {
          void detailState.mutate();
          if (sectionQuery) void sectionState.mutate();
          if (publicationId) void publicationState.mutate();
        }}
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
        lead="逐项核对提交内容、校验结果和版本差异。所有作者文本都只作为转义数据展示。"
        title="审核提交"
      >
        <StatePanel
          eyebrow="审核详情"
          title="正在读取提交快照…"
          description="正在加载校验、解析证据、差异与提交内容。"
        />
      </ReviewPage>
    );
  }

  const section = sectionState.data ?? null;
  const publication = publicationState.data ?? null;
  const { submission, decision } = detail;
  if (
    publication
    && (
      publication.packageId !== submission.packageId
      || publication.version !== submission.version
    )
  ) {
    return (
      <ReviewErrorView
        errorName="ReviewPublicationIdentityMismatch"
        reset={() => { void publicationState.mutate(); }}
      />
    );
  }

  const advisoryClaim = submission.advisoryClaim;
  const claimKey = !advisoryClaim.claimed
    ? 'review-claim:none'
    : `review-claim:${advisoryClaim.expiresAt}:${advisoryClaim.ownedByViewer}`;
  const showClaimControl = isReviewClaimControlVisible(decision);
  const anchorSections = [
    { id: 'review-section-overview', label: '概览' },
    { id: 'review-section-validation', label: '校验报告' },
    { id: 'review-section-resolution', label: '解析证据' },
    { id: 'review-section-diff', label: '变更摘要' },
    { id: 'review-section-content', label: '提交内容' },
    { id: 'review-section-decision', label: '审核决定' },
    ...(publication
      ? [{ id: 'review-section-publication', label: '发布状态' }]
      : []),
  ] as const;

  return (
    <ReviewPage
      busy={busy}
      lead="逐项核对提交内容、校验结果和版本差异。所有作者文本都只作为转义数据展示。"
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
        <div className="c-review-detail__sections">
          <SubmissionSummary submission={submission}>
            {showClaimControl ? (
              <ReviewClaimControl
                key={claimKey}
                initialClaim={advisoryClaim}
                mutationToken={detail.mutationToken}
                submissionId={submission.submissionId}
              />
            ) : null}
          </SubmissionSummary>
          <ValidationReport
            findings={section?.kind === 'validation' ? section : null}
            submissionId={submission.submissionId}
            validation={detail.validation}
          />
          <ResolutionEvidence evidence={detail.resolution} />
          <ReviewDiffData
            metadata={detail.diff}
            submissionId={submission.submissionId}
          />
          <SubmissionContent
            section={section}
            submissionId={submission.submissionId}
            summary={detail.contentSummary}
          />
          {sectionQuery !== null && section === null ? (
            <ReviewInlineDataState
              error={sectionState.error}
              key="review-section-state"
              kind="section"
              onRetry={() => { void sectionState.mutate(); }}
            />
          ) : null}
          {decision === null ? (
            <ReviewDecisionForm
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
              submissionId={submission.submissionId}
            />
          )}
          {publication ? (
            <>
              <PublicationStatus publication={publication}>
                {publication.canRetry ? (
                  <PublicationRetry
                    releasePublicationId={publication.releasePublicationId}
                    targetLabel={`${publication.packageId}@${
                      publication.version
                    }（发布 ${publication.releasePublicationId}）`}
                  />
                ) : null}
              </PublicationStatus>
              <ReviewNotice>
                <Link href={reviewPublicationPagePath(publication.releasePublicationId)}>
                  打开独立发布记录
                </Link>
              </ReviewNotice>
            </>
          ) : publicationId !== null ? (
            <ReviewInlineDataState
              error={publicationState.error}
              kind="publication"
              onRetry={() => { void publicationState.mutate(); }}
            />
          ) : null}
        </div>
      </div>
    </ReviewPage>
  );
}
