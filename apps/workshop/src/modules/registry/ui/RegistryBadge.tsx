'use client';

import type { ReactNode } from 'react';

type RegistryBadgeTone = 'default' | 'secondary' | 'outline';

const toneClasses = {
  default: '',
  secondary: 'c-badge--secondary',
  outline: 'c-badge--outline',
} as const;

interface RegistryBadgeProps {
  children: ReactNode;
  tone?: RegistryBadgeTone;
}

export function RegistryBadge({
  children,
  tone = 'default',
}: RegistryBadgeProps) {
  const modifier = toneClasses[tone];
  return (
    <span className={modifier ? `c-badge ${modifier}` : 'c-badge'}>
      {children}
    </span>
  );
}
