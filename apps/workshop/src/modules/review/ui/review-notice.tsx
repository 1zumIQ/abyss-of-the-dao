import type { ReactNode } from 'react';

import styles from './review.module.css';

export function ReviewNotice({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <section className={styles.cReviewPanel}>
      <div className={styles.cReviewMuted}>{children}</div>
    </section>
  );
}
