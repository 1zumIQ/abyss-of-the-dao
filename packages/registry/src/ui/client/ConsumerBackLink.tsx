'use client';

import { HeaderLeading } from '@daoyuan/workshop-client/shell/HeaderActions';
import { ReturnLink } from '@daoyuan/workshop-client/shell/ReturnLink';
import type { Route } from 'next';
import type { ReactNode } from 'react';

interface ConsumerBackLinkProps {
  /** The page this link returns to; its earlier session entry is reused when one exists. */
  fallbackHref: Route;
  children: ReactNode;
}

/** Header "Back" link of public pages, returning to the directory with its sort, filters and scroll. */
export function ConsumerBackLink({
  fallbackHref,
  children,
}: ConsumerBackLinkProps) {
  return (
    <HeaderLeading><ReturnLink className="c-pub-back" href={fallbackHref}>
      <span aria-hidden="true" className="c-pub-back__icon">←</span>
      {children}
    </ReturnLink></HeaderLeading>
  );
}
