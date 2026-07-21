import type { ReactNode } from 'react';

import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewNoticeProps {
  children: ReactNode;
  tone?: 'info' | 'warning';
  role?: 'alert' | 'status';
}

export function WorkshopPreviewNotice({
  children,
  tone = 'info',
  role,
}: WorkshopPreviewNoticeProps) {
  return (
    <p className={styles.notice} data-tone={tone} role={role}>
      {children}
    </p>
  );
}
