'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/data/messages';


import type {
  ReviewSubmissionDetailTransportV3,
} from '@/modules/review/domain';
import { ReviewBadge as Badge } from '@/modules/review/ui/display/ReviewBadge';
import { LocatorLink } from '@/modules/review/ui/display/LocatorLink';
import {
  ReviewShowcaseErrorNote,
} from '@/modules/review/ui/display/ReviewShowcaseSection';
import { SeverityBadge } from '@/modules/review/ui/display/SeverityBadge';
import { ConsumerReleaseInventoryPager } from '@/modules/registry/ui/client/release/ConsumerReleaseInventoryPager';

import { useReviewSectionPage } from './use-review-section-page';



/** Validation summary reads directly; findings load when the section mounts, with no request for an empty report. */
export function ReviewValidationData({
  submissionId,
  validation,
}: Readonly<{
  submissionId: string;
  validation: ReviewSubmissionDetailTransportV3['validation'];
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
    <section
      aria-labelledby="review-validation-title"
      className="c-panel c-review-section"
      id="review-section-validation"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-validation-title">{translateCopy("reviewvalidationdata.validationReport")}</h2>
        <div className="c-review-section__badges">
          <Badge variant={summary.gate === 'passed' ? 'secondary' : 'destructive'}>
            {summary.gate === 'passed' ? translateCopy("reviewvalidationdata.passed") : translateCopy("reviewvalidationdata.blocked")}
          </Badge>
          {evidence.isStale ? <Badge variant="outline">{translateCopy("reviewvalidationdata.changedSinceSubmission")}</Badge> : null}
        </div>
      </div>

      <div className="c-panel__body c-review-section__body">
        {evidence.isStale ? (
          <p className="c-review-note c-review-note--warning">
            {evidence.staleReasons.length > 0
              ? `${translateCopy("reviewvalidationdata.sinceSubmission", { value1: evidence.staleReasons.map((reason) => staleReasonLabels[reason]).join(locale === 'zh' ? '、' : ', ') })} `
              : ''}
            {translateCopy("reviewvalidationdata.thisReportPreservesValidationResultsAtSubmissionApprovalAnd")}</p>
        ) : (
          <p className="c-review-note">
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
          <p className="c-review-empty">{translateCopy("reviewvalidationdata.theReportHasNoValidationFindings")}</p>
        ) : findings.error && !findings.page ? (
          <ReviewShowcaseErrorNote onRetry={findings.reload} />
        ) : findings.page ? (
          <ol className="c-review-findings">
            {findings.page.items.map((finding, index) => (
              <li className="c-review-finding" key={`${finding.ruleId}:${finding.code}:${index}`}>
                <div className="c-review-finding__head">
                  <SeverityBadge severity={finding.severity} />
                  <code className="c-mono">{finding.code}</code>
                </div>
                <p>{finding.message}</p>
                <div className="c-review-locators">
                  <LocatorLink locator={finding.locator} prefix={translateCopy("reviewvalidationdata.location")} />
                  {finding.relatedLocators.map((locator, relatedIndex) => (
                    <LocatorLink
                      locator={locator}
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
      </div>
    </section>
  );
}
