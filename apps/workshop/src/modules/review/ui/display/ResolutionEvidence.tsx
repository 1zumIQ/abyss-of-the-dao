import { ReviewBadge as Badge } from './ReviewBadge';

import type {
  ReviewResolutionSummaryTransportV1,
} from '@/modules/review/domain';

import styles from './display.module.css';

export interface ResolutionEvidenceProps {
  evidence: ReviewResolutionSummaryTransportV1;
}

export function ResolutionEvidence({ evidence }: ResolutionEvidenceProps) {
  return (
    <section className={styles.section} aria-labelledby="review-resolution-title">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>Frozen resolution</p>
          <h2 id="review-resolution-title">依赖解析证据</h2>
        </div>
        <Badge variant={evidence.resolvable ? 'secondary' : 'destructive'}>
          {evidence.resolvable ? '可解析' : '不可解析'}
        </Badge>
      </div>

      <p className={styles.securityNote}>
        此证据使用 submission 冻结的目录重新投影，只说明提交时审核依据；批准时服务端仍会复检当前发布硬约束。
      </p>

      <dl className={styles.factGrid}>
        <div>
          <dt>解析器版本</dt>
          <dd><code>v{evidence.resolverVersion}</code></dd>
        </div>
        <div>
          <dt>兼容 Core</dt>
          <dd>
            {evidence.compatibleCoreVersions.length > 0
              ? evidence.compatibleCoreVersions.join('、')
              : '无'}
          </dd>
        </div>
        <div>
          <dt>尝试</dt>
          <dd>{evidence.attemptCount}</dd>
        </div>
        <div>
          <dt>失败尝试</dt>
          <dd>{evidence.failedAttemptCount}</dd>
        </div>
      </dl>
    </section>
  );
}
