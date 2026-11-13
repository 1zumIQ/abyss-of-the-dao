'use client';
import type { Route } from 'next';
import type { ComponentProps, MouseEvent } from 'react';

import { returnToEarlierEntry } from '@daoyuan/workshop-client/browser/return-navigation';

import { NavigationLink } from './NavigationLink';

type ReturnLinkProps = Omit<ComponentProps<typeof NavigationLink>, 'href'> & Readonly<{
  /** The list, directory or dashboard this link returns to. */
  href: Route;
}>;

/**
 * A link back to a list-like page. It returns to that page's earlier entry in this session, with its
 * filters, page and scroll, and opens the page afresh when there is none.
 */
export function ReturnLink({ href, onClick, ...props }: ReturnLinkProps) {
  return (
    <NavigationLink
      {...props}
      href={href}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        returnToEarlierEntry(event, href);
      }}
    />
  );
}
