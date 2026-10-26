'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import { Badge } from '@daoyuan/ui/badge';
import type { ReactNode } from 'react';

import type { ReviewDiffMetadataTransportV1 } from '@/modules/review/domain';
import { ReviewSection } from '@/modules/review/ui/display/ReviewSection';

export function DiffSummary({
  action,
  diff,
}: Readonly<{
  action?: ReactNode;
  diff: ReviewDiffMetadataTransportV1;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <ReviewSection
      actions={(
        <Badge variant={diff.isInitialRelease ? 'secondary' : 'outline'}>
          {diff.isInitialRelease ? translateCopy("reviewdiffsummary.firstPublication") : translateCopy("reviewdiffsummary.comparedWithPreviousVersion")}
        </Badge>
      )}
      anchorId="review-section-diff"
      title={translateCopy("reviewdiffsummary.changeSummary")}
    >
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
      {action ? <div>{action}</div> : null}
    </ReviewSection>
  );
}
