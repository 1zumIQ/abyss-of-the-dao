'use client';

import { useLocalizedHref } from '@daoyuan/i18n/react';
import type { ComponentPropsWithoutRef } from 'react';

/** A link that loads a document, such as a page of the site's other app, at its address in the current language. */
export function DocumentLink({ href, ...props }: ComponentPropsWithoutRef<'a'> & { href: string }) {
  return <a {...props} href={useLocalizedHref(href)} />;
}
