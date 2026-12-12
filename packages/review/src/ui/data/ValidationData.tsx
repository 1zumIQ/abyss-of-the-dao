'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import type {
  ReviewSubmissionDetailTransport,
} from '@daoyuan/review/domain';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';
import { Badge } from '@daoyuan/ui/badge';
import { LocatorLink } from '@daoyuan/review/ui/display/LocatorLink';
import {
  ReviewErrorNote,
  ReviewSection,
} from '@daoyuan/review/ui/display/ReviewSection';
import { SeverityBadge } from '@daoyuan/review/ui/display/SeverityBadge';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';

import { useReviewSectionPage } from './use-review-section-page';



/** Validation summary reads directly; findings load when the section mounts, with no request for an empty report. */
export function ValidationData({
  onOpenRelations,
  submissionId,
  validation,
}: Readonly<{
  onOpenRelations?(targetId: string): void;
  submissionId: string;
  validation: ReviewSubmissionDetailTransport['validation'];
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const staleReasonLabels = Object.freeze({
  ruleset_changed: translateCopy("stalereasonlabels.validationRulesUpdated"),
  catalog_changed: translateCopy("stalereasonlabels.dependencyDirectoryUpdated"),
});
  const hasFindings = validation.findingCount > 0;
  const findings = useReviewSectionPage(
    submissionId,
    'validation',
    hasFindings,
  );
  const { evidence, summary } = validation;

  return (
    <ReviewSection
      actions={(
        <>
          <Badge variant={summary.gate === 'passed' ? 'success' : 'destructive'}>
            {summary.gate === 'passed' ? translateCopy("reviewvalidationdata.passed") : translateCopy("reviewvalidationdata.blocked")}
          </Badge>
          {evidence.isStale ? <Badge variant="warning">{translateCopy("reviewvalidationdata.changedSinceSubmission")}</Badge> : null}
        </>
      )}
      anchorId="review-section-validation"
      title={translateCopy("reviewvalidationdata.validationReport")}
    >
        {evidence.isStale ? (
          <p className="c-workshop-notice" data-tone="warning">
            {evidence.staleReasons.length > 0
              ? `${translateCopy("reviewvalidationdata.sinceSubmission", { value1: evidence.staleReasons.map((reason) => staleReasonLabels[reason]).join(locale === 'zh' ? '、' : ', ') })} `
              : ''}
            {translateCopy("reviewvalidationdata.thisReportPreservesValidationResultsAtSubmissionApprovalAnd")}</p>
        ) : (
          <p className="c-workshop-notice" data-tone="neutral">
            {translateCopy("reviewvalidationdata.thisReportPreservesValidationResultsAtSubmissionApprovalAnd")}</p>
        )}

        <dl className="c-stats">
          <div className="c-stat">
            <dt className="c-stat__label">{translateCopy("reviewvalidationdata.error")}</dt>
            <dd className="c-stat__value">{summary.errorCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">{translateCopy("reviewvalidationdata.warning")}</dt>
            <dd className="c-stat__value">{summary.warningCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">{translateCopy("reviewvalidationdata.information")}</dt>
            <dd className="c-stat__value">{summary.infoCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">{translateCopy("reviewvalidationdata.ruleSetVersion")}</dt>
            <dd className="c-stat__value"><code className="c-mono">{validation.rulesetVersion}</code></dd>
          </div>
        </dl>

        {validation.findingCount === 0 ? (
          <p className="c-empty-note">{translateCopy("reviewvalidationdata.theReportHasNoValidationFindings")}</p>
        ) : findings.error && !findings.page ? (
          <ReviewErrorNote onRetry={findings.reload} />
        ) : findings.page ? (
          <ol className="c-review-findings">
            {findings.page.items.map((finding, index) => (
              <li className="c-review-finding" key={`${finding.ruleId}:${finding.code}:${index}`}>
                <div className="c-review-finding__head">
                  <SeverityBadge severity={finding.severity} />
                  <code className="c-mono">{finding.code}</code>
                </div>
                <p>{presentFindingCode({
                  code: finding.code,
                  locator: finding.locator,
                }, locale)}</p>
                <div className="c-review-locators">
                  <LocatorLink
                    locator={finding.locator}
                    onRelationsNavigate={onOpenRelations}
                    prefix={translateCopy("reviewvalidationdata.location")}
                  />
                  {finding.relatedLocators.map((locator, relatedIndex) => (
                    <LocatorLink
                      locator={locator}
                      onRelationsNavigate={onOpenRelations}
                      prefix={translateCopy("reviewvalidationdata.related")}
                      key={`${JSON.stringify(locator)}:${relatedIndex}`}
                    />
                  ))}
                </div>
                <small className="c-review-finding__meta">
                  {translateCopy("reviewvalidationdata.rule")}<code className="c-mono">{finding.ruleId}@{finding.ruleVersion}</code>
                </small>
              </li>
            ))}
          </ol>
        ) : null}
        {findings.page && validation.findingCount > 0 ? (
          <ConsumerReleaseInventoryPager
            currentEnd={findings.offset + findings.page.items.length}
            nextOffset={findings.page.nextOffset}
            onNext={findings.onNext}
            onPrevious={findings.onPrevious}
            pending={findings.isLoading}
            previousAvailable={findings.canPrevious}
            totalCount={validation.findingCount}
          />
        ) : null}
    </ReviewSection>
  );
}
