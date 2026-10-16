import 'server-only';

import createMiddleware from 'next-intl/middleware';
import { NextRequest } from 'next/server';

import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { localeCookie } from './cookie';

const negotiate = createMiddleware({
  locales: SUPPORTED_LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: 'never',
  localeCookie,
});

export function localeMiddleware(request: NextRequest, basePath: '' | '/workshop' = '') {
  const response = negotiate(basePath
    ? new NextRequest(request, { nextConfig: { basePath } })
    : request);
  // Pages receive locale through params. The redundant header transport would
  // bypass vinext's shared response stage; no next-intl request APIs consume it.
  for (const name of [...response.headers.keys()]) {
    if (name === 'x-middleware-override-headers' || name.startsWith('x-middleware-request-')) {
      response.headers.delete(name);
    }
  }
  response.headers.set('Vary', 'Cookie, Accept-Language');
  return response;
}
