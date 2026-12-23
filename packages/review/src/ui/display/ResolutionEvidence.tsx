'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Badge } from '@daoyuan/ui/badge';

import type {
  ReviewResolutionSummaryTransportV1,
} from '@daoyuan/review/domain';
import {
  ReviewSection,
  type ReviewSectionVariant,
} from '@daoyuan/review/ui/display/ReviewSection';

export interface ResolutionEvidenceProps {
  evidence: ReviewResolutionSummaryTransportV1;
  variant?: ReviewSectionVariant;
}

export function ResolutionEvidence({ evidence, variant = 'panel' }: ResolutionEvidenceProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <ReviewSection
      actions={(
        <Badge variant={evidence.resolvable ? 'success' : 'destructive'}>
          {evidence.resolvable ? translateCopy("resolutionevidence.resolvable") : translateCopy("resolutionevidence.notResolvable")}
        </Badge>
      )}
      anchorId="review-section-resolution"
      title={translateCopy("resolutionevidence.resolutionEvidence")}
      variant={variant}
    >
      <p className="c-workshop-notice" data-tone="neutral">
        {translateCopy("resolutionevidence.theRecordedResolutionReflectsTheDirectoryAtSubmissionTime")}</p>

      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{translateCopy("resolutionevidence.resolverVersion")}</dt>
          <dd><code className="c-mono">v{evidence.resolverVersion}</code></dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("resolutionevidence.compatibleCore")}</dt>
          <dd>
            {evidence.compatibleCoreVersions.length > 0
              ? evidence.compatibleCoreVersions.join(locale === 'zh' ? '、' : ', ')
              : translateCopy("relationspanel.none")}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("resolutionevidence.attemptCount")}</dt>
          <dd>{evidence.attemptCount}</dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("resolutionevidence.failureCount")}</dt>
          <dd>{evidence.failedAttemptCount}</dd>
        </div>
      </dl>

      {evidence.ineligibleReleaseCount > 0 ? (
        <div className="c-review-subsection">
          <div className="c-review-subsection__head">
            <h3>{translateCopy("resolutionevidence.ineligibleReleases")}</h3>
            <Badge variant="outline">{evidence.ineligibleReleaseCount}</Badge>
          </div>
          <p className="c-feedback-text">{translateCopy("resolutionevidence.ineligibleReleasesNote")}</p>
          <ul className="c-review-list">
            {evidence.ineligibleReleases.map((release) => (
              <li className="c-review-list__row" key={`${release.packageId}@${release.version}`}>
                <code className="c-mono">{release.packageId}@{release.version}</code>
                {release.componentIds.map((componentId) => (
                  <Badge key={componentId} variant="outline">{componentId}</Badge>
                ))}
              </li>
            ))}
          </ul>
          {evidence.ineligibleReleaseCount > evidence.ineligibleReleases.length ? (
            <p className="c-feedback-text">
              {translateCopy("resolutionevidence.ineligibleReleasesShown", {
                value1: String(evidence.ineligibleReleases.length),
                value2: String(evidence.ineligibleReleaseCount),
              })}
            </p>
          ) : null}
        </div>
      ) : null}
    </ReviewSection>
  );
}
