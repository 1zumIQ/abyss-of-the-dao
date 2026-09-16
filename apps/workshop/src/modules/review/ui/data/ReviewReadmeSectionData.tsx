'use client';

import { SafeReadme } from '@/modules/registry/ui';

import {
  ReviewShowcaseErrorNote,
  ReviewShowcaseSection,
  ReviewShowcaseSkeleton,
} from '@/modules/review/ui/display/ReviewShowcaseSection';

import { useReviewSubmissionSection } from './hooks';

/**
 * README 分区:Markdown 预览直读;完整原文仍走独立的
 * 审核 README 原文路由(提交体可达 32KB 以上)。
 */
export function ReviewReadmeSectionData({
  submissionId,
}: Readonly<{ submissionId: string }>) {
  const section = useReviewSubmissionSection(submissionId, { kind: 'readme' });
  const readme = section.data?.kind === 'readme' ? section.data : null;
  const failed = section.error !== undefined && readme === null;

  return (
    <ReviewShowcaseSection
      anchorId="review-section-readme"
      title="版本说明（README）"
    >
      {section.isLoading ? <ReviewShowcaseSkeleton /> : null}
      {failed ? (
        <ReviewShowcaseErrorNote onRetry={() => void section.mutate()} />
      ) : null}
      {/* README 定位锚点在任意内容状态下都存在,校验发现可精确跳转。 */}
      <div id="review-file-README.md">
        {readme ? (
          readme.preview === null ? (
            <p className="c-review-empty">作者没有提供 README。</p>
          ) : (
            <>
              {readme.preview === '' ? (
                <p className="c-review-empty">
                  内容较长，暂时无法预览，请打开完整原文查看。
                </p>
              ) : (
                <div className="c-pub-readme">
                  <SafeReadme allowedImageUrls={[]} source={readme.preview} />
                </div>
              )}
              <div className="c-review-actions">
                {readme.truncated ? (
                  <span className="c-review-note">
                    这里只显示部分内容，请打开完整原文查看。
                  </span>
                ) : null}
                <a
                  href={`/workshop/api/review/submissions/${submissionId}/readme`}
                  rel="noopener"
                  target="_blank"
                >
                  打开完整 README 原文
                </a>
              </div>
            </>
          )
        ) : null}
      </div>
    </ReviewShowcaseSection>
  );
}
