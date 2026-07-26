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
  ReviewDiffSummary,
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
} from '@/modules/review/ui/client';
import { StatePanel } from '@/modules/shell/ui';
import {
  useReviewPublication,
  useReviewSubmission,
  useReviewSubmissionSection,
} from './hooks';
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
    ?? (!detailState.data ? detailState.error : undefined)
    ?? (sectionQuery !== null && !sectionState.data
      ? sectionState.error
      : undefined)
    ?? (publicationId !== null && !publicationState.data
      ? publicationState.error
      : undefined);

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
  const sectionReady = sectionQuery === null || sectionState.data !== undefined;
  const publicationReady = publicationId === null
    || publicationState.data !== undefined;
  const busy = detailState.isLoading
    || sectionState.isLoading
    || publicationState.isLoading;

  if (!detail || !sectionReady || !publicationReady) {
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
          <ReviewDiffSummary diff={detail.diff} />
          <SubmissionContent
            section={section}
            submissionId={submission.submissionId}
            summary={detail.contentSummary}
          />
          {decision === null ? (
            <ReviewDecisionForm
              locatorOptions={detail.locatorOptions}
              mutationToken={detail.mutationToken}
              submissionId={submission.submissionId}
            />
          ) : (
            <ReviewDecision
              decision={decision}
              feedback={section?.kind === 'feedback' ? section : null}
              submissionId={submission.submissionId}
            />
          )}
          {publication ? (
            <>
              <PublicationStatus publication={publication}>
                <PublicationRetry
                  canRetry={publication.canRetry}
                  releasePublicationId={publication.releasePublicationId}
                />
              </PublicationStatus>
              <ReviewNotice>
                <Link href={reviewPublicationPagePath(publication.releasePublicationId)}>
                  打开独立发布记录
                </Link>
              </ReviewNotice>
            </>
          ) : null}
        </div>
      </div>
    </ReviewPage>
  );
}
