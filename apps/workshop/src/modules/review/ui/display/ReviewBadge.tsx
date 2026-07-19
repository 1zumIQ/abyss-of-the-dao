import type { ReactNode } from 'react';

import styles from './display.module.css';

type ReviewBadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

export function ReviewBadge({
  children,
  variant = 'default',
}: Readonly<{
  children: ReactNode;
  variant?: ReviewBadgeVariant;
}>) {
  return (
    <span className={`${styles.badge} ${styles[`badge${variant[0]!.toUpperCase()}${variant.slice(1)}`]}`}>
      {children}
    </span>
  );
}
