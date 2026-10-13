'use client';

import { useEffect, useRef } from 'react';

import {
  shouldWithdrawWorkshopData,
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

/** 旧版分区查询到平铺分区锚点的映射;深链落点退化为首屏滚动定位。 */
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

/**
 * 审核提交详情:对齐 package release 页的展示结构 —— hero + 内容索引 +
 * 主栏平铺(校验/差异/提交内容/审核决定) + 侧栏(关系/解析/发布)。
 * 首屏分区复用详情预读;后续分页与条目、预设、样式原文按需读取。
 */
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
  const detail = detailState.data ?? null;
  const publicationId = detail?.decision?.outcome === 'approved'
    ? detail.decision.releasePublication.releasePublicationId
    : null;
  const publicationState = useReviewPublication(publicationId);
  // 驳回时精确反馈随决定直接读取,不再要求逐页点开。
  const feedbackState = useReviewSubmissionSection(
    submissionId,
    detail?.decision?.outcome === 'rejected'
      ? { kind: 'feedback', offset: 0 }
      : null,
  );

  const modalTarget = isModalTarget(sectionQuery) ? sectionQuery : null;

  // 平铺后分区常驻;非模态的分区深链退化为一次性滚动定位,
  // 同一查询只滚一次,后台刷新不把用户拉回锚点。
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
        lead="核对本次提交内容、校验报告与版本差异。"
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
      <ReviewErrorView
        reset={() => { void publicationState.mutate(); }}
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
      lead="核对本次提交内容、校验报告与版本差异。"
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
                  targetLabel={`${submission.displayName} v${submission.version}（${
                    submission.packageId
                  }；提交 ${submission.submissionId}）`}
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
                        targetLabel={`${publication.packageId}@${
                          publication.version
                        }（发布 ${publication.releasePublicationId}）`}
                      />
                    ) : null}
                  </PublicationStatus>
                  <ReviewNotice>
                    <WorkshopNavigationLink
                      href={reviewPublicationPagePath(
                        publication.releasePublicationId,
                      )}
                    >
                      打开独立发布记录
                    </WorkshopNavigationLink>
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
