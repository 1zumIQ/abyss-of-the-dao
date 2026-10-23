'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import { ReviewBadge as Badge } from './ReviewBadge';

import type {
  ReviewResolutionSummaryTransportV1,
} from '@/modules/review/domain';

export interface ResolutionEvidenceProps {
  evidence: ReviewResolutionSummaryTransportV1;
}

export function ResolutionEvidence({ evidence }: ResolutionEvidenceProps) {
  const translateCopy = useTranslations(messages);
  return (
    <section
      aria-labelledby="review-resolution-title"
      className="c-panel c-review-section"
      id="review-section-resolution"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-resolution-title">{translateCopy("resolutionevidence.resolutionEvidence")}</h2>
        <Badge variant={evidence.resolvable ? 'success' : 'destructive'}>
          {evidence.resolvable ? translateCopy("resolutionevidence.resolvable") : translateCopy("resolutionevidence.notResolvable")}
        </Badge>
      </div>

      <div className="c-panel__body c-review-section__body">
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
                ? evidence.compatibleCoreVersions.join('、')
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
      </div>
    </section>
  );
}
