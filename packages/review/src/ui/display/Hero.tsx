'use client';
import { workshopPackageLocalNameOf, workshopPublisherIdAbbreviation } from '@daoyuan/content/workshop-identity';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { PackageTypeBadge } from '@daoyuan/release-presentation/ui/PackageTypeBadge';
import { PackageTags } from '@daoyuan/release-presentation/ui/PackageTags';
import { Badge } from '@daoyuan/ui/badge';
import type { ReviewSubmissionDetailTransport } from '@daoyuan/review/domain';
import { reviewDecisionBadgeVariant } from './decision-badge';
import { formatWorkshopDate } from './format';
import { ExpandableIdentifier } from './ExpandableIdentifier';

export interface HeroProps {
  submission: ReviewSubmissionDetailTransport['submission'];
  /** The MOD owner by name and @username; official DLC has none. */
  publisher?: ReviewSubmissionDetailTransport['publisher'];
  summary?: string;
  tags?: ReviewSubmissionDetailTransport['tags'];
  decision: ReviewSubmissionDetailTransport['decision'];
}

/** Review submission hero matches the release-page c-pub-hero structure. review-package and review-version anchors support validation deep links. */
export function Hero({
  decision,
  publisher = null,
  submission,
  summary,
  tags,
}: Readonly<HeroProps>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const statusBadge = (
    <Badge size="md" variant={reviewDecisionBadgeVariant(decision?.outcome ?? null)}>
      {decision === null
        ? translateCopy("reviewhero.awaitingReview")
        : decision.outcome === 'approved'
          ? translateCopy("reviewhero.passed")
          : translateCopy("reviewdecision.rejected")}
    </Badge>
  );

  return (
    <header className="c-pub-hero c-review-hero">
      <div className="c-pub-hero__heading">
        <p className="c-pub-hero__kicker" aria-hidden="true">
          {translateCopy("reviewhero.kicker")}
        </p>
        <div className="c-pub-hero__badges c-review-hero__badges">
          <PackageTypeBadge label="long" size="md" type={submission.packageType ?? 'mod'} />
          <Badge id="review-version" multiline size="md" variant="outline">v{submission.version}</Badge>
          {statusBadge}
        </div>
        <h1 className="c-pub-hero__title">{submission.displayName}</h1>
        {summary && summary.length > 0 ? (
          <p className="c-pub-hero__summary">{summary}</p>
        ) : null}
        {tags && tags.length > 0 ? (
          <PackageTags tags={tags} />
        ) : null}
        <div className="c-review-hero__identifiers">
          <p className="c-pub-hero__package-id" id="review-package">
            <span className="c-review-hero__identifier-label">{translateCopy("reviewhero.packageIdentifier")}</span>
            <code title={submission.packageId}>{workshopPackageLocalNameOf(submission.packageId)}</code>
          </p>
          <p className="c-pub-hero__package-id">
            <span className="c-review-hero__identifier-label">{translateCopy("reviewhero.submissionId")}</span>
            <ExpandableIdentifier value={submission.submissionId} />
          </p>
        </div>
      </div>

      <div className="c-pub-hero__meta">
        <span className="c-review-hero__owner">
          {translateCopy("reviewhero.owner")}{' '}{submission.owner.kind === 'official'
            ? translateCopy("reviewhero.officialDaoyuan")
            : publisher
              ? <>{publisher.displayName}{' '}<span className="c-review-hero__username">@{publisher.username}</span></>
              : workshopPublisherIdAbbreviation(submission.owner.publisherId)}
        </span>
        {submission.submittedAt ? (
          <time dateTime={submission.submittedAt}>
            {translateCopy("reviewhero.submittedAt")}{' '}{formatWorkshopDate(submission.submittedAt, locale)}
          </time>
        ) : null}
      </div>
    </header>
  );
}
