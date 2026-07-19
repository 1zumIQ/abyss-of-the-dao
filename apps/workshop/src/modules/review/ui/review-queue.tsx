import { ReviewBadge as Badge } from './display/ReviewBadge';

import type { ReviewQueueTransportV1 } from '@/modules/review/domain';

import styles from './review.module.css';

type ReviewQueueProps = Readonly<{
  queue: ReviewQueueTransportV1;
  packageType: 'all' | 'dlc' | 'mod';
  nextHref: string | null;
}>;

const typeLabels = Object.freeze({ dlc: '官方 DLC', mod: '社区 MOD' });

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function ReviewQueue({ queue, packageType, nextHref }: ReviewQueueProps) {
  const availableFilters = ['all', ...queue.allowedPackageTypes] as const;
  return (
    <section className={styles.cReviewPanel} aria-labelledby="review-queue-title">
      <div className={styles.cReviewHeader}>
        <div>
          <h2 className={styles.cReviewPanelTitle} id="review-queue-title">待审核版本</h2>
          <p className={styles.cReviewMuted}>领取仅用于协作提示，不替代每次操作的权限校验。</p>
        </div>
        <nav className={styles.cReviewFilters} aria-label="审核类型筛选">
          {availableFilters.map((type) => (
            <a
              aria-current={packageType === type ? 'page' : undefined}
              className={`${styles.cReviewFilter} ${packageType === type ? styles.cReviewFilterActive : ''}`}
              href={type === 'all' ? '/workshop/review' : `/workshop/review?packageType=${type}`}
              key={type}
            >
              {type === 'all' ? '全部' : typeLabels[type]}
            </a>
          ))}
        </nav>
      </div>

      {queue.items.length === 0 ? (
        <div className={styles.cReviewEmpty}>
          <p>当前筛选下没有待审核版本。</p>
        </div>
      ) : (
        <ul className={styles.cReviewQueue}>
          {queue.items.map((item) => (
            <li className={styles.cReviewQueueItem} key={item.submissionId}>
              <div>
                <h3 className={styles.cReviewQueueTitle}>{item.displayName}</h3>
                <p className={styles.cReviewMeta}>
                  <Badge variant={item.packageType === 'dlc' ? 'default' : 'secondary'}>
                    {typeLabels[item.packageType]}
                  </Badge>
                  <span>版本 {item.version}</span>
                  <span>提交于 {formatDateTime(item.submittedAt)}</span>
                  <span>
                    {item.advisoryClaim.expiresAt === null
                      ? '尚未领取'
                      : `已领取至 ${formatDateTime(item.advisoryClaim.expiresAt)}`}
                  </span>
                </p>
                <p className={`${styles.cReviewMeta} ${styles.cReviewMono}`}>{item.packageId}</p>
              </div>
              <a
                className={styles.cReviewLink}
                href={`/workshop/review/submissions/${item.submissionId}`}
              >
                打开审核
              </a>
            </li>
          ))}
        </ul>
      )}

      {nextHref ? (
        <div className={styles.cReviewPagination}>
          <a className={styles.cReviewLink} href={nextHref}>下一页</a>
        </div>
      ) : null}
    </section>
  );
}
