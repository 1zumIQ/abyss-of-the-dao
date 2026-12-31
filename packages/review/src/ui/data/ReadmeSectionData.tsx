'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { DeferredReadme } from '@daoyuan/release-presentation/ui/DeferredMarkdown';

import {
  ReviewErrorNote,
  ReviewSection,
  ReviewSkeleton,
} from '@daoyuan/review/ui/display/ReviewSection';

import { reviewSubmissionReadmeApiPath } from '@daoyuan/review/ui/routes';

import { useReviewSubmissionSection } from './hooks';

/** README Markdown preview reads directly. Complete source still uses its separate review README route because submissions may exceed the README preview budget. */
export function ReadmeSectionData({
  submissionId,
}: Readonly<{ submissionId: string }>) {
  const translateCopy = useTranslations(messages);
  const section = useReviewSubmissionSection(submissionId, { kind: 'readme' });
  const readme = section.data?.kind === 'readme' ? section.data : null;
  const failed = section.error !== undefined && readme === null;

  return (
    <ReviewSection
      anchorId="review-section-readme"
      title={translateCopy("reviewreadmesectiondata.releaseDescriptionReadme")}
    >
      {section.isLoading ? <ReviewSkeleton /> : null}
      {failed ? (
        <ReviewErrorNote onRetry={() => void section.mutate()} />
      ) : null}
      {/* Keep the README anchor in every content state so validation findings can link to it. */}
      <div id="review-file-README.md">
        {readme ? (
          readme.preview === null ? (
            <p className="c-empty-note">{translateCopy("reviewreadmesectiondata.theAuthorDidNotProvideAReadme")}</p>
          ) : (
            <>
              {readme.preview === '' ? (
                <p className="c-empty-note">
                  {translateCopy("reviewreadmesectiondata.thisContentIsTooLongToPreviewOpenThe")}</p>
              ) : (
                <div className="c-pub-readme">
                  <DeferredReadme allowedImageUrls={[]} source={readme.preview} />
                </div>
              )}
              <div className="c-review-actions">
                {readme.truncated ? (
                  <span className="c-workshop-notice" data-tone="neutral">
                    {translateCopy("reviewreadmesectiondata.onlyPartOfThisContentIsShownOpenThe")}</span>
                ) : null}
                <a
                  href={reviewSubmissionReadmeApiPath(submissionId)}
                  rel="noopener"
                  target="_blank"
                >
                  {translateCopy("reviewreadmesectiondata.openCompleteReadmeSource")}</a>
              </div>
            </>
          )
        ) : null}
      </div>
    </ReviewSection>
  );
}
