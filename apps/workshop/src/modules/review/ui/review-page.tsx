import type { ReactNode } from 'react';

import styles from './review.module.css';

type ReviewPageProps = Readonly<{
  title: string;
  lead: string;
  children?: ReactNode;
  busy?: boolean;
}>;

export function ReviewPage({ title, lead, children, busy = false }: ReviewPageProps) {
  return (
    <div
      aria-busy={busy || undefined}
      className={`${styles.cReviewPage} ${styles.cReviewStack}`}
    >
      <header>
        <p className={styles.cReviewEyebrow}>Workshop Review</p>
        <h1 className={styles.cReviewTitle}>{title}</h1>
        <p className={styles.cReviewLead}>{lead}</p>
        <nav className={styles.cReviewContextNav} aria-label="审核工作台导航">
          <a className={styles.cReviewFilter} href="/workshop/review">审核队列</a>
          <a className={styles.cReviewFilter} href="/workshop/admin/packages">内容治理</a>
          <a className={styles.cReviewFilter} href="/workshop/dashboard">创作中心</a>
        </nav>
      </header>
      {children}
    </div>
  );
}
