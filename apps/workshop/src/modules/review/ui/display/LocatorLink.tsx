'use client';
import { useLocale } from '@daoyuan/i18n/react';
import type { ValidationLocatorV1 } from '@daoyuan/rules/findings';

import { reviewLocatorLabel, reviewLocatorTargetId } from './locator';

export interface LocatorLinkProps {
  locator: ValidationLocatorV1;
  prefix?: string;
}

export function LocatorLink({ locator, prefix }: LocatorLinkProps) {
  const { locale } = useLocale();
  return (
    <a className="c-review-locator-link" href={`#${reviewLocatorTargetId(locator)}`}>
      {prefix ? `${prefix}：` : ''}{reviewLocatorLabel(locator, locale)}
    </a>
  );
}
