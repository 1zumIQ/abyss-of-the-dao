import type { ReactNode } from 'react';

export type RegistryBadgeTone = 'default' | 'secondary' | 'outline';

export interface RegistryBadgeProps {
  children: ReactNode;
  tone?: RegistryBadgeTone;
}

export function RegistryBadge({
  children,
  tone = 'default',
}: RegistryBadgeProps) {
  return (
    <span className="c-registry-badge" data-tone={tone}>
      {children}
    </span>
  );
}
