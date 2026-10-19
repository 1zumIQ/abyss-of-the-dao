'use client';
import { useLocale } from '@daoyuan/i18n/react';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from '@/modules/review/ui/display/messages';

import { ReviewBadge as Badge } from './ReviewBadge';

import type { ValidationFindingV1 } from '@/modules/content/domain';

function getSeveritypresentation(locale: Locale = DEFAULT_LOCALE) {
  return {
  error: { label: translate(messages, locale, "severitypresentation.error"), variant: 'destructive' },
  warning: { label: translate(messages, locale, "severitypresentation.warning"), variant: 'secondary' },
  info: { label: translate(messages, locale, "severitypresentation.information"), variant: 'outline' },
} as const;
}



export interface SeverityBadgeProps {
  severity: ValidationFindingV1['severity'];
}

export function SeverityBadge({ severity }: SeverityBadgeProps) {
  const { locale } = useLocale();
  const presentation = getSeveritypresentation(locale)[severity];
  return (
    <Badge variant={presentation.variant}>
      {presentation.label}
    </Badge>
  );
}
