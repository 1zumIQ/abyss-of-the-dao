import 'server-only';

import createMiddleware from 'next-intl/middleware';
import { NextRequest } from 'next/server';

import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { publicPathname } from '@daoyuan/i18n/routing';
import { localeCookie } from './cookie';

const routing = {
  locales: SUPPORTED_LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: 'never',
} as const;
const negotiatePreference = createMiddleware({ ...routing, localeCookie });
const negotiateAnonymous = createMiddleware({ ...routing, localeCookie: false });

export function localeMiddleware(request: NextRequest, basePath: '' | '/workshop' = '') {
  // A negotiated/default locale is not a saved preference. Keep cookie reads
  // and explicit locale URLs, without persisting an anonymous default choice.
  const hasLocaleChoice = request.cookies.has(localeCookie.name)
    || publicPathname(request.nextUrl.pathname, basePath) !== request.nextUrl.pathname;
  const negotiate = hasLocaleChoice ? negotiatePreference : negotiateAnonymous;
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
