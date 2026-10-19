'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import { PackageTypeBadge } from '@/modules/registry/ui/PackageTypeBadge';
import { PackageTags } from '@/modules/registry/ui/PackageTags';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';
import type { ReviewSubmissionDetailTransportV3 } from '@/modules/review/domain';
import { formatWorkshopDate } from './format';
import { ReviewIdentifier } from './ReviewIdentifier';

export interface ReviewHeroProps {
  submission: ReviewSubmissionDetailTransportV3['submission'];
  summary?: string;
  tags?: ReviewSubmissionDetailTransportV3['tags'];
  decision: ReviewSubmissionDetailTransportV3['decision'];
}

/** Review submission hero matches the release-page c-pub-hero structure. review-package and review-version anchors support validation deep links. */
export function ReviewHero({
  decision,
  submission,
  summary,
  tags,
}: Readonly<ReviewHeroProps>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const statusBadge = decision === null ? (
    <RegistryBadge tone="default">{translateCopy("reviewhero.awaitingReview")}</RegistryBadge>
  ) : decision.outcome === 'approved' ? (
    <RegistryBadge tone="secondary">{translateCopy("reviewhero.passed")}</RegistryBadge>
  ) : (
    <RegistryBadge tone="secondary">{translateCopy("reviewdecision.rejected")}</RegistryBadge>
  );

  return (
    <header className="c-pub-hero">
      <div className="c-pub-hero__heading">
        <p className="c-pub-hero__kicker" aria-hidden="true">
          Workshop / Submission
        </p>
        <div className="c-pub-hero__identity">
          <div className="c-pub-hero__badges">
            <PackageTypeBadge type={submission.packageType ?? 'mod'} />
            <span id="review-version">
              <RegistryBadge tone="outline">v{submission.version}</RegistryBadge>
            </span>
            {statusBadge}
          </div>
          <p className="c-pub-hero__package-id" id="review-package">
            {translateCopy("reviewhero.packageIdentifier")}<code>{submission.packageId}</code>
          </p>
          <p className="c-pub-hero__package-id">
            {translateCopy("reviewhero.submissionId")}<ReviewIdentifier value={submission.submissionId} />
          </p>
        </div>
        <h1 className="c-pub-hero__title">{submission.displayName}</h1>
        {summary && summary.length > 0 ? (
          <p className="c-pub-hero__summary">{summary}</p>
        ) : null}
        {tags && tags.length > 0 ? (
          <PackageTags tags={tags} />
        ) : null}
      </div>

      <div className="c-pub-hero__actions">
        <a className="c-button c-button--primary" href="#review-section-decision">
          {translateCopy("reviewhero.goToReviewDecision")}</a>
      </div>

      <div className="c-pub-hero__meta">
        <span>
          {translateCopy("reviewhero.owner")}{submission.owner
            ? submission.owner.kind === 'official'
              ? translateCopy("reviewhero.officialDaoyuan")
              : submission.owner.publisherId
            : translateCopy("reviewhero.unknown")}
        </span>
        {submission.submittedAt ? (
          <time dateTime={submission.submittedAt}>
            {translateCopy("reviewhero.submittedAt")}{formatWorkshopDate(submission.submittedAt, locale)}
          </time>
        ) : null}
      </div>
    </header>
  );
}
