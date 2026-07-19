'use client';

import { Button } from '@daoyuan/ui/button';
import { useEffect } from 'react';

import styles from './client.module.css';

export function ReviewErrorView({
  digest,
  errorName,
  reset,
}: Readonly<{
  digest?: string;
  errorName: string;
  reset: () => void;
}>) {
  useEffect(() => {
    console.error('Workshop review page failed', digest ?? errorName);
  }, [digest, errorName]);

  return (
    <div className={`${styles.page} ${styles.cReviewStack}`}>
      <header>
        <p className={styles.cReviewMuted}>Workshop Review</p>
        <h1 className={styles.errorTitle}>审核数据暂时不可用</h1>
        <p className={styles.cReviewMuted}>
          未对提交或发布任务执行任何变更。可以重新读取当前数据库状态。
        </p>
      </header>
      <section className={`${styles.cReviewPanel} ${styles.cReviewStack}`}>
        <p className={styles.cReviewMuted}>请稍后重试；如果问题持续存在，请保留当前页面地址。</p>
        <Button onClick={reset} type="button" variant="outline">重新读取</Button>
      </section>
    </div>
  );
}
