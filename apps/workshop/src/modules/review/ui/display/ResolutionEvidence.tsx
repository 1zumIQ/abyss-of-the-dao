import { ReviewBadge as Badge } from './ReviewBadge';

import type {
  ReviewResolutionSummaryTransportV1,
} from '@/modules/review/domain';

export interface ResolutionEvidenceProps {
  evidence: ReviewResolutionSummaryTransportV1;
}

export function ResolutionEvidence({ evidence }: ResolutionEvidenceProps) {
  return (
    <section
      aria-labelledby="review-resolution-title"
      className="c-panel c-review-section"
      id="review-section-resolution"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-resolution-title">依赖检查</h2>
        <Badge variant={evidence.resolvable ? 'secondary' : 'destructive'}>
          {evidence.resolvable ? '检查通过' : '检查未通过'}
        </Badge>
      </div>

      <div className="c-panel__body c-review-section__body">
        <p className="c-review-note">
          这里记录提交时的依赖检查结果，仅作审核参考；批准时会按当前公开目录重新检查。
        </p>

        <dl className="c-facts">
          <div className="c-facts__row">
            <dt>检查版本</dt>
            <dd><code className="c-mono">v{evidence.resolverVersion}</code></dd>
          </div>
          <div className="c-facts__row">
            <dt>兼容核心版本</dt>
            <dd>
              {evidence.compatibleCoreVersions.length > 0
                ? evidence.compatibleCoreVersions.join('、')
                : '无'}
            </dd>
          </div>
          <div className="c-facts__row">
            <dt>检查次数</dt>
            <dd>{evidence.attemptCount}</dd>
          </div>
          <div className="c-facts__row">
            <dt>未通过次数</dt>
            <dd>{evidence.failedAttemptCount}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
