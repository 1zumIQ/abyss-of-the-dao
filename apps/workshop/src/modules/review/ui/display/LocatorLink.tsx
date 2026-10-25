'use client';
import { useLocale } from '@daoyuan/i18n/react';
import type { ValidationLocatorV1 } from '@/modules/content/domain';
import type { MouseEvent } from 'react';

import { reviewLocatorLabel, reviewLocatorTargetId } from './locator';

export interface LocatorLinkProps {
  locator: ValidationLocatorV1;
  onRelationsNavigate?(targetId: string): void;
  prefix?: string;
}

export function LocatorLink({ locator, onRelationsNavigate, prefix }: LocatorLinkProps) {
  const { locale } = useLocale();
  const targetId = reviewLocatorTargetId(locator);

  function navigate(event: MouseEvent<HTMLAnchorElement>): void {
    if (
      locator.area !== 'relations'
      || !onRelationsNavigate
      || event.button !== 0
      || event.metaKey
      || event.altKey
      || event.ctrlKey
      || event.shiftKey
    ) return;
    event.preventDefault();
    onRelationsNavigate(targetId);
  }

  return (
    <a className="c-review-locator-link" href={`#${targetId}`} onClick={navigate}>
      {prefix ? `${prefix}：` : ''}{reviewLocatorLabel(locator, locale)}
    </a>
  );
}
