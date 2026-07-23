import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import {
  reviewSubmissionIdSchema,
  reviewSubmissionSectionQuerySchemaV1,
  type ReviewSubmissionSectionQueryV1,
} from '@/modules/review/domain';
import {
  isReviewClaimControlVisible,
  PublicationStatus,
  ReviewDecision,
  ReviewDiffSummary,
  ReviewNotice,
  ReviewPage,
  ResolutionEvidence,
  SubmissionContent,
  SubmissionSummary,
  ValidationReport,
} from '@/modules/review/ui';
import {
  PublicationRetry,
  ReviewAccessNotice,
  ReviewClaimControl,
  ReviewDecisionForm,
} from '@/modules/review/ui/client';
import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';

import {
  captureReviewPageAccess,
  readReviewPublicationPage,
  readReviewSubmissionPage,
  readReviewSubmissionSectionPage,
  ReviewPageAccessError,
} from '../../_lib/page-data';
import { reviewSubmissionRoute } from '../../_lib/routes';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;

interface ReviewSubmissionPageProps {
  params: Promise<{ submissionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? undefined : value;
}

function parseSectionQuery(
  search: Record<string, string | string[] | undefined>,
): ReviewSubmissionSectionQueryV1 | null | undefined {
  const kind = single(search.section);
  if (kind === undefined) return null;
  const offset = single(search.offset);
  const parsed = reviewSubmissionSectionQuerySchemaV1.safeParse({
    kind,
    ...(offset === undefined ? {} : { offset: Number(offset) }),
    ...(kind === 'entry' ? { entryId: single(search.entryId) } : {}),
    ...(kind === 'style' ? { path: single(search.path) } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

export default async function ReviewSubmissionPage({
  params,
  searchParams,
}: ReviewSubmissionPageProps) {
  noStore();
  const parsedSubmissionId = reviewSubmissionIdSchema.safeParse(
    (await params).submissionId,
  );
  if (!parsedSubmissionId.success) notFound();
  const sectionQuery = parseSectionQuery(await searchParams);
  if (sectionQuery === undefined) notFound();

  const result = await captureReviewPageAccess(async () => {
    const [submissionPage, section] = await Promise.all([
      readReviewSubmissionPage(parsedSubmissionId.data),
      sectionQuery === null
        ? Promise.resolve(null)
        : readReviewSubmissionSectionPage(parsedSubmissionId.data, sectionQuery),
    ]);
    const { detail } = submissionPage;
    const { submission, decision } = detail;
    const publication = decision?.outcome === 'approved'
      ? await readReviewPublicationPage(
          decision.releasePublication.releasePublicationId,
        )
      : null;

    if (
      publication
      && (
        publication.packageId !== submission.packageId
        || publication.version !== submission.version
      )
    ) {
      throw new Error('Review publication identity does not match its submission');
    }

    return assertWorkshopBrowserJsonSize({
      ...submissionPage,
      publication,
      section,
    });
  });

  if (result instanceof ReviewPageAccessError) {
    if (result.access === 'not_found') notFound();
    return (
      <ReviewAccessNotice
        kind={result.access}
        returnTo={reviewSubmissionRoute(parsedSubmissionId.data, sectionQuery)}
      />
    );
  }

  const { detail, publication, section } = result;
  const { submission, decision } = detail;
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
                <a href={`/workshop/review/publications/${publication.releasePublicationId}`}>
                  打开独立发布记录
                </a>
              </ReviewNotice>
            </>
          ) : null}
        </div>
      </div>
    </ReviewPage>
  );
}
