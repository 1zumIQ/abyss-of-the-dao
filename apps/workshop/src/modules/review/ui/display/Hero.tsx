'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import { PackageTypeBadge } from '@/modules/registry/ui/PackageTypeBadge';
import { PackageTags } from '@/modules/registry/ui/PackageTags';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { ReviewSubmissionDetailTransportV3 } from '@/modules/review/domain';
import { formatWorkshopDate } from './format';
import { ExpandableIdentifier } from './ExpandableIdentifier';

export interface HeroProps {
  submission: ReviewSubmissionDetailTransportV3['submission'];
  summary?: string;
  tags?: ReviewSubmissionDetailTransportV3['tags'];
  decision: ReviewSubmissionDetailTransportV3['decision'];
}

/** Review submission hero matches the release-page c-pub-hero structure. review-package and review-version anchors support validation deep links. */
export function Hero({
  decision,
  submission,
  summary,
  tags,
}: Readonly<HeroProps>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const statusBadge = decision === null ? (
    <Badge variant="default">{translateCopy("reviewhero.awaitingReview")}</Badge>
  ) : decision.outcome === 'approved' ? (
    <Badge variant="secondary">{translateCopy("reviewhero.passed")}</Badge>
  ) : (
    <Badge variant="secondary">{translateCopy("reviewdecision.rejected")}</Badge>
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
              <Badge variant="outline">v{submission.version}</Badge>
            </span>
            {statusBadge}
          </div>
          <p className="c-pub-hero__package-id" id="review-package">
            {translateCopy("reviewhero.packageIdentifier")}<code>{submission.packageId}</code>
          </p>
          <p className="c-pub-hero__package-id">
            {translateCopy("reviewhero.submissionId")}<ExpandableIdentifier value={submission.submissionId} />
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
        <Button asChild size="lg">
          <a href="#review-section-decision">
            {translateCopy("reviewhero.goToReviewDecision")}</a>
        </Button>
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
