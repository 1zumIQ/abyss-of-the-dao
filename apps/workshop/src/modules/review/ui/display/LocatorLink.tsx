'use client';

import type { ValidationLocatorV1 } from '@/modules/content/domain';

import { reviewLocatorLabel, reviewLocatorTargetId } from './locator';

export interface LocatorLinkProps {
  locator: ValidationLocatorV1;
  prefix?: string;
}

export function LocatorLink({ locator, prefix }: LocatorLinkProps) {
  return (
    <a className="c-review-locator-link" href={`#${reviewLocatorTargetId(locator)}`}>
      {prefix ? `${prefix}：` : ''}{reviewLocatorLabel(locator)}
    </a>
  );
}
