import { ReviewBadge as Badge } from './ReviewBadge';
import type { ReactNode } from 'react';

import type { ReviewDiffMetadataTransportV1 } from '@/modules/review/domain';

export function ReviewDiffSummary({
  action,
  diff,
}: Readonly<{
  action?: ReactNode;
  diff: ReviewDiffMetadataTransportV1;
}>) {
  return (
    <section
      aria-labelledby="review-diff-title"
      className="c-panel c-review-section"
      id="review-section-diff"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-diff-title">变更摘要</h2>
        <Badge variant={diff.isInitialRelease ? 'secondary' : 'outline'}>
          {diff.isInitialRelease ? '首次发布' : '相对上一版本'}
        </Badge>
      </div>

      <div className="c-panel__body c-review-section__body">
        <dl className="c-stats">
          <div className="c-stat">
            <dt className="c-stat__label">包字段</dt>
            <dd className="c-stat__value">{diff.summary.packageFieldChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">依赖关系</dt>
            <dd className="c-stat__value">{diff.summary.relationChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">条目</dt>
            <dd className="c-stat__value">{diff.summary.entryChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">资源</dt>
            <dd className="c-stat__value">{diff.summary.assetChanges}</dd>
          </div>
          <div className="c-stat">
            <dt className="c-stat__label">文本文件</dt>
            <dd className="c-stat__value">{diff.summary.textFileChanges}</dd>
          </div>
        </dl>

        <div className="c-review-diff-identity">
          <p>
            基线:{diff.baselinePackage
              ? <code className="c-mono">{diff.baselinePackage.id}@{diff.baselinePackage.version}</code>
              : '无(首次发布)'}
          </p>
          <p>
            当前:<code className="c-mono">{diff.currentPackage.id}@{diff.currentPackage.version}</code>
          </p>
        </div>
        <p className="c-review-note">
          首屏只展示变更数量；完整差异按需读取，正文通过对应提交内容深链单独核对。
        </p>
        {action ? <div>{action}</div> : null}
      </div>
    </section>
  );
}
