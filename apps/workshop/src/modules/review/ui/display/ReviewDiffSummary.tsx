import { ReviewBadge as Badge } from './ReviewBadge';

import type { ReviewDiffMetadataTransportV1 } from '@/modules/review/domain';

import styles from './display.module.css';

export function ReviewDiffSummary({
  diff,
}: Readonly<{ diff: ReviewDiffMetadataTransportV1 }>) {
  return (
    <section className={styles.section} aria-labelledby="review-diff-title">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>Server projection</p>
          <h2 id="review-diff-title">服务端差异摘要</h2>
        </div>
        <Badge variant={diff.isInitialRelease ? 'secondary' : 'outline'}>
          {diff.isInitialRelease ? '首次发布' : '相对上一版本'}
        </Badge>
      </div>

      <dl className={styles.metricGrid}>
        <div><dt>包字段</dt><dd>{diff.summary.packageFieldChanges}</dd></div>
        <div><dt>依赖关系</dt><dd>{diff.summary.relationChanges}</dd></div>
        <div><dt>条目</dt><dd>{diff.summary.entryChanges}</dd></div>
        <div><dt>资源</dt><dd>{diff.summary.assetChanges}</dd></div>
        <div><dt>文本文件</dt><dd>{diff.summary.textFileChanges}</dd></div>
      </dl>

      <div className={styles.diffIdentity}>
        <p>
          基线：{diff.baselinePackage
            ? <code>{diff.baselinePackage.id}@{diff.baselinePackage.version}</code>
            : '无（首次发布）'}
        </p>
        <p>
          当前：<code>{diff.currentPackage.id}@{diff.currentPackage.version}</code>
        </p>
      </div>
      <p className={styles.securityNote}>
        浏览器只接收有界变更计数，不接收冻结正文、图片标识或全文差异。
      </p>
    </section>
  );
}
