'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import { Badge } from '@daoyuan/ui/badge';

import type {
  ReviewResolutionSummaryTransportV1,
} from '@/modules/review/domain';
import {
  ReviewSection,
  type ReviewSectionVariant,
} from '@/modules/review/ui/display/ReviewSection';

export interface ResolutionEvidenceProps {
  evidence: ReviewResolutionSummaryTransportV1;
  variant?: ReviewSectionVariant;
}

export function ResolutionEvidence({ evidence, variant = 'panel' }: ResolutionEvidenceProps) {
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
    </ReviewSection>
  );
}
