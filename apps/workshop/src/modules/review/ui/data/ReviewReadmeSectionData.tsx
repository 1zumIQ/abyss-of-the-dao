'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/data/messages';


import { SafeReadme } from '@/modules/registry/ui/SafeReadme';

import {
  ReviewShowcaseErrorNote,
  ReviewShowcaseSection,
  ReviewShowcaseSkeleton,
} from '@/modules/review/ui/display/ReviewShowcaseSection';

import { useReviewSubmissionSection } from './hooks';

/** README Markdown preview reads directly. Complete source still uses its separate review README route because submissions may exceed 32 KiB. */
export function ReviewReadmeSectionData({
  submissionId,
}: Readonly<{ submissionId: string }>) {
  const translateCopy = useTranslations(messages);
  const section = useReviewSubmissionSection(submissionId, { kind: 'readme' });
  const readme = section.data?.kind === 'readme' ? section.data : null;
  const failed = section.error !== undefined && readme === null;

  return (
    <ReviewShowcaseSection
      anchorId="review-section-readme"
      title={translateCopy("reviewreadmesectiondata.releaseDescriptionReadme")}
    >
      {section.isLoading ? <ReviewShowcaseSkeleton /> : null}
      {failed ? (
        <ReviewShowcaseErrorNote onRetry={() => void section.mutate()} />
      ) : null}
      {/* Keep the README anchor in every content state so validation findings can link to it. */}
      <div id="review-file-README.md">
        {readme ? (
          readme.preview === null ? (
            <p className="c-review-empty">{translateCopy("reviewreadmesectiondata.theAuthorDidNotProvideAReadme")}</p>
          ) : (
            <>
              {readme.preview === '' ? (
                <p className="c-review-empty">
                  {translateCopy("reviewreadmesectiondata.thisContentIsTooLongToPreviewOpenThe")}</p>
              ) : (
                <div className="c-pub-readme">
                  <SafeReadme allowedImageUrls={[]} source={readme.preview} />
                </div>
              )}
              <div className="c-review-actions">
                {readme.truncated ? (
                  <span className="c-review-note">
                    {translateCopy("reviewreadmesectiondata.onlyPartOfThisContentIsShownOpenThe")}</span>
                ) : null}
                <a
                  href={`/workshop/api/review/submissions/${submissionId}/readme`}
                  rel="noopener"
                  target="_blank"
                >
                  {translateCopy("reviewreadmesectiondata.openCompleteReadmeSource")}</a>
              </div>
            </>
          )
        ) : null}
      </div>
    </ReviewShowcaseSection>
  );
}
