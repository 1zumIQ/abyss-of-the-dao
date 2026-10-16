import { parseLocale } from '@daoyuan/i18n/core';

/** SSR can see the internal route; navigation UI always interprets the public path. */
export function publicPathname(pathname: string, basePath: '' | '/workshop' = ''): string {
  if (basePath && pathname !== basePath && !pathname.startsWith(`${basePath}/`)) return pathname;
  const locale = parseLocale(pathname.slice(basePath.length).split('/')[1]);
  return locale ? `${basePath}${pathname.slice(basePath.length + locale.length + 1)}` || '/' : pathname;
}
