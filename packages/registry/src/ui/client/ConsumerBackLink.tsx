'use client';

import { HeaderLeading } from '@daoyuan/workshop-client/shell/HeaderActions';
import { ReturnLink } from '@daoyuan/workshop-client/shell/ReturnLink';
import { ArrowLeft } from 'lucide-react';
import type { Route } from 'next';
import type { ReactNode } from 'react';

interface ConsumerBackLinkProps {
  /** The page this link returns to; its earlier session entry is reused when one exists. */
  fallbackHref: Route;
  children: ReactNode;
}

/** Header back button of public pages, returning to the directory with its sort, filters and scroll. */
export function ConsumerBackLink({
  fallbackHref,
  children,
}: ConsumerBackLinkProps) {
  return (
    <HeaderLeading><ReturnLink className="c-back-button" href={fallbackHref}>
      <ArrowLeft aria-hidden="true" />
      <span className="sr-only">{children}</span>
    </ReturnLink></HeaderLeading>
  );
}
