'use client';
import { useLocale } from '@daoyuan/i18n/react';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from '@/modules/review/ui/display/messages';

import { severityBadgeVariant } from '@daoyuan/workshop-client/static-ui';

import { Badge } from '@daoyuan/ui/badge';

import type { ValidationFindingV1 } from '@daoyuan/rules/findings';

function getSeveritypresentation(locale: Locale = DEFAULT_LOCALE) {
  return {
  error: translate(messages, locale, "severitypresentation.error"),
  warning: translate(messages, locale, "severitypresentation.warning"),
  info: translate(messages, locale, "severitypresentation.information"),
} as const;
}



export interface SeverityBadgeProps {
  severity: ValidationFindingV1['severity'];
}

export function SeverityBadge({ severity }: SeverityBadgeProps) {
  const { locale } = useLocale();
  return (
    <Badge variant={severityBadgeVariant(severity)}>
      {getSeveritypresentation(locale)[severity]}
    </Badge>
  );
}
