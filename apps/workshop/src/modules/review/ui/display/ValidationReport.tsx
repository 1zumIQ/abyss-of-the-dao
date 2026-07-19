import { ReviewBadge as Badge } from './ReviewBadge';

import type {
  ReviewSubmissionDetailTransportV1,
  ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';

import { LocatorLink } from './LocatorLink';
import { SeverityBadge } from './SeverityBadge';
import styles from './display.module.css';

export interface ValidationReportProps {
  validation: ReviewSubmissionDetailTransportV1['validation'];
  findings?: Extract<
    ReviewSubmissionSectionTransportV1,
    { kind: 'validation' }
  > | null;
  submissionId: string;
}

const staleReasonLabels = Object.freeze({
  ruleset_changed: '当前规则集已更新',
  catalog_changed: '当前依赖目录已更新',
});

export function ValidationReport({
  validation,
  findings = null,
  submissionId,
}: ValidationReportProps) {
  const { evidence, summary } = validation;
  return (
    <section className={styles.section} aria-labelledby="review-validation-title">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>Frozen validation</p>
          <h2 id="review-validation-title">同源校验报告</h2>
        </div>
        <div className={styles.badgeRow}>
          <Badge variant={summary.gate === 'passed' ? 'secondary' : 'destructive'}>
            {summary.gate === 'passed' ? '已通过' : '已阻止'}
          </Badge>
          <Badge variant={evidence.isStale ? 'outline' : 'secondary'}>
            {evidence.isStale ? '当前事实已漂移' : '当前事实一致'}
          </Badge>
        </div>
      </div>

      <p className={styles.securityNote}>
        冻结报告始终是本 submission 的同源审核依据；漂移只表示
        {evidence.staleReasons.length > 0
          ? ` ${evidence.staleReasons.map((reason) => staleReasonLabels[reason]).join('、')}`
          : ' 当前规则集与目录未变化'}，不会替换或使该报告失效。批准时服务端另行复检当前发布硬约束。
      </p>

      <dl className={styles.metricGrid}>
        <div>
          <dt>错误</dt>
          <dd>{summary.errorCount}</dd>
        </div>
        <div>
          <dt>警告</dt>
          <dd>{summary.warningCount}</dd>
        </div>
        <div>
          <dt>信息</dt>
          <dd>{summary.infoCount}</dd>
        </div>
        <div>
          <dt>规则集</dt>
          <dd><code>{validation.rulesetVersion}</code></dd>
        </div>
      </dl>

      {validation.findingCount === 0 ? (
        <p className={styles.empty}>报告没有校验发现。</p>
      ) : findings === null ? (
        <p>
          <a href={`/workshop/review/submissions/${submissionId}?section=validation`}>
            按页查看 {validation.findingCount} 项校验发现
          </a>
        </p>
      ) : (
        <ol className={styles.findingList}>
          {findings.items.map((finding, index) => (
            <li className={styles.finding} key={`${finding.ruleId}:${finding.code}:${index}`}>
              <div className={styles.findingHeading}>
                <SeverityBadge severity={finding.severity} />
                <code>{finding.code}</code>
              </div>
              <p>{finding.message}</p>
              <div className={styles.locatorList}>
                <LocatorLink locator={finding.locator} prefix="定位" />
                {finding.relatedLocators.map((locator, relatedIndex) => (
                  <LocatorLink
                    locator={locator}
                    prefix="相关"
                    key={`${reviewLocatorKey(locator)}:${relatedIndex}`}
                  />
                ))}
              </div>
              <small>
                规则 <code>{finding.ruleId}@{finding.ruleVersion}</code>
              </small>
            </li>
          ))}
        </ol>
      )}
      {findings?.nextOffset !== null && findings?.nextOffset !== undefined ? (
        <a href={`/workshop/review/submissions/${submissionId}?section=validation&offset=${findings.nextOffset}`}>
          下一页校验发现
        </a>
      ) : null}
    </section>
  );
}

function reviewLocatorKey(
  locator: Extract<
    ReviewSubmissionSectionTransportV1,
    { kind: 'validation' }
  >['items'][number]['locator'],
): string {
  return JSON.stringify(locator);
}
