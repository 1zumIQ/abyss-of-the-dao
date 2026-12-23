'use client';

import { useLocalizedHref } from '@daoyuan/i18n/react';
import Link, { type LinkProps } from 'next/link';
import type { ComponentPropsWithoutRef } from 'react';

export type PageLinkProps<RouteType extends string = string> =
  Omit<ComponentPropsWithoutRef<typeof Link>, 'href'> & {
    href: Extract<LinkProps<RouteType>['href'], string>;
  };

/** A link to a page of this app, at its address in the current language. */
export function PageLink<RouteType extends string = string>({ href, ...props }: PageLinkProps<RouteType>) {
  return <Link {...props} href={useLocalizedHref(href) as LinkProps<RouteType>['href']} />;
}
