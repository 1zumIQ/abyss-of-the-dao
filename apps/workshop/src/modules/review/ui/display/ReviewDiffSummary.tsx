'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import { ReviewBadge as Badge } from './ReviewBadge';
import type { ReactNode } from 'react';

import type { ReviewDiffMetadataTransportV1 } from '@/modules/review/domain';

export function ReviewDiffSummary({
  action,
  diff,
}: Readonly<{
  action?: ReactNode;
  diff: ReviewDiffMetadataTransportV1;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <section
      aria-labelledby="review-diff-title"
      className="c-panel c-review-section"
      id="review-section-diff"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-diff-title">{translateCopy("reviewdiffsummary.changeSummary")}</h2>
        <Badge variant={diff.isInitialRelease ? 'secondary' : 'outline'}>
          {diff.isInitialRelease ? translateCopy("reviewdiffsummary.firstPublication") : translateCopy("reviewdiffsummary.comparedWithPreviousVersion")}
        </Badge>
      </div>

      <div className="c-panel__body c-review-section__body">
        <dl className="c-stats">
          <div className="c-stat">
            <dt className="c-stat__label">{translateCopy("reviewdiffsummary.workInformation")}</dt>
            <dd className="c-stat__value">{diff.summary.packageFieldChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">{translateCopy("reviewdiffsummary.dependencyRelations")}</dt>
            <dd className="c-stat__value">{diff.summary.relationChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">{translateCopy("reviewdiffsummary.entry")}</dt>
            <dd className="c-stat__value">{diff.summary.entryChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">{translateCopy("reviewdiffsummary.imageAndFileInformation")}</dt>
            <dd className="c-stat__value">{diff.summary.assetChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">{translateCopy("reviewdiffsummary.textFiles")}</dt>
            <dd className="c-stat__value">{diff.summary.textFileChanges}</dd>
          </div>
        </dl>

        <div className="c-review-diff-identity">
          <p>
            {translateCopy("reviewdiffsummary.comparisonVersion")}{diff.baselinePackage
              ? <code className="c-mono">{diff.baselinePackage.id}@{diff.baselinePackage.version}</code>
              : translateCopy("reviewdiffsummary.noneFirstPublication")}
          </p>
          <p>
            {translateCopy("reviewdiffsummary.currentVersion")}<code className="c-mono">{diff.currentPackage.id}@{diff.currentPackage.version}</code>
          </p>
        </div>
        <p className="c-review-note">
          {translateCopy("reviewdiffsummary.thisSummarizesChangeCountsViewCompleteDiffsBelowAnd")}</p>
        {action ? <div>{action}</div> : null}
      </div>
    </section>
  );
}
