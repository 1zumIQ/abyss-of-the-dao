'use client';

import { ReviewBadge as Badge } from './ReviewBadge';

import type { ValidationFindingV1 } from '@/modules/content/domain';

const severityPresentation = {
  error: { label: '错误', variant: 'destructive' },
  warning: { label: '警告', variant: 'secondary' },
  info: { label: '信息', variant: 'outline' },
} as const;

export interface SeverityBadgeProps {
  severity: ValidationFindingV1['severity'];
}

export function SeverityBadge({ severity }: SeverityBadgeProps) {
  const presentation = severityPresentation[severity];
  return (
    <Badge variant={presentation.variant}>
      {presentation.label}
    </Badge>
  );
}
