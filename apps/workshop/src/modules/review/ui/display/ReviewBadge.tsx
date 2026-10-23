'use client';
import type { ReactNode } from 'react';

type ReviewBadgeVariant = 'default' | 'secondary' | 'destructive' | 'success' | 'warning' | 'info' | 'outline';

const variantClassNames = Object.freeze({
  default: '',
  secondary: 'c-badge--secondary',
  destructive: 'c-badge--destructive',
  success: 'c-badge--success',
  warning: 'c-badge--warning',
  info: 'c-badge--info',
  outline: 'c-badge--outline',
} satisfies Record<ReviewBadgeVariant, string>);

export function ReviewBadge({
  children,
  variant = 'default',
}: Readonly<{
  children: ReactNode;
  variant?: ReviewBadgeVariant;
}>) {
  const modifier = variantClassNames[variant];
  return (
    <span className={modifier ? `c-badge ${modifier}` : 'c-badge'}>
      {children}
    </span>
  );
}
