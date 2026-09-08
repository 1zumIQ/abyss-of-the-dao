'use client';

import { ReviewBadge as Badge } from './ReviewBadge';

import type {
  ReviewSubmissionDetailTransportV2,
  ReviewSubmissionSectionTransportV2,
} from '@/modules/review/domain';
import {
  ReviewSectionLink,
  type ReviewSectionSelect,
} from '../review-section-link';

import { LocatorLink } from './LocatorLink';
import { SeverityBadge } from './SeverityBadge';

export interface ValidationReportProps {
  validation: ReviewSubmissionDetailTransportV2['validation'];
  findings?: Extract<
    ReviewSubmissionSectionTransportV2,
    { kind: 'validation' }
  > | null;
  submissionId: string;
  onSelectSection: ReviewSectionSelect;
}

const staleReasonLabels = Object.freeze({
  ruleset_changed: '校验规则已更新',
  catalog_changed: '依赖目录已更新',
});

export function ValidationReport({
  onSelectSection,
  validation,
  findings = null,
  submissionId,
}: ValidationReportProps) {
  const { evidence, summary } = validation;
  return (
    <section
      aria-labelledby="review-validation-title"
      className="c-panel c-review-section"
      id="review-section-validation"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-validation-title">校验报告</h2>
        <div className="c-review-section__badges">
          <Badge variant={summary.gate === 'passed' ? 'secondary' : 'destructive'}>
            {summary.gate === 'passed' ? '已通过' : '已阻止'}
          </Badge>
          {evidence.isStale ? <Badge variant="outline">提交后已有变化</Badge> : null}
        </div>
      </div>

      <div className="c-panel__body c-review-section__body">
        {evidence.isStale ? (
          <p className="c-review-note c-review-note--warning">
            {evidence.staleReasons.length > 0
              ? `提交后${evidence.staleReasons.map((reason) => staleReasonLabels[reason]).join('、')},`
              : ''}
            报告保存提交时的校验结果;批准与发布前会按当前规则集与目录复查动态条件,不会改写此报告。
          </p>
        ) : (
          <p className="c-review-note">
            报告保存提交时的校验结果;批准与发布前会按当前规则集与目录复查动态条件,不会改写此报告。
          </p>
        )}

        <dl className="c-stats">
          <div className="c-stat">
            <dt className="c-stat__label">错误</dt>
            <dd className="c-stat__value">{summary.errorCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">警告</dt>
            <dd className="c-stat__value">{summary.warningCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">信息</dt>
            <dd className="c-stat__value">{summary.infoCount}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">规则集版本</dt>
            <dd className="c-stat__value"><code className="c-mono">{validation.rulesetVersion}</code></dd>
          </div>
        </dl>

        {validation.findingCount === 0 ? (
          <p className="c-review-empty">报告没有校验发现。</p>
        ) : findings === null ? (
          <div>
            <ReviewSectionLink
              className="c-button c-button--outline"
              onSelectSection={onSelectSection}
              query={{ kind: 'validation', offset: 0 }}
              submissionId={submissionId}
            >
              查看 {validation.findingCount} 项校验发现
            </ReviewSectionLink>
          </div>
        ) : (
          <ol className="c-review-findings">
            {findings.items.map((finding, index) => (
              <li className="c-review-finding" key={`${finding.ruleId}:${finding.code}:${index}`}>
                <div className="c-review-finding__head">
                  <SeverityBadge severity={finding.severity} />
                  <code className="c-mono">{finding.code}</code>
                </div>
                <p>{finding.message}</p>
                <div className="c-review-locators">
                  <LocatorLink locator={finding.locator} prefix="定位" />
                  {finding.relatedLocators.map((locator, relatedIndex) => (
                    <LocatorLink
                      locator={locator}
                      prefix="相关"
                      key={`${reviewLocatorKey(locator)}:${relatedIndex}`}
                    />
                  ))}
                </div>
                <small className="c-review-finding__meta">
                  规则 <code className="c-mono">{finding.ruleId}@{finding.ruleVersion}</code>
                </small>
              </li>
            ))}
          </ol>
        )}
        {findings?.nextOffset !== null && findings?.nextOffset !== undefined ? (
          <div className="c-review-pagination">
            <ReviewSectionLink
              className="c-button c-button--outline"
              onSelectSection={onSelectSection}
              query={{ kind: 'validation', offset: findings.nextOffset }}
              submissionId={submissionId}
            >
              下一页校验发现
            </ReviewSectionLink>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function reviewLocatorKey(
  locator: Extract<
    ReviewSubmissionSectionTransportV2,
    { kind: 'validation' }
  >['items'][number]['locator'],
): string {
  return JSON.stringify(locator);
}
