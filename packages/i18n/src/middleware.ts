import 'server-only';

import createMiddleware from 'next-intl/middleware';
import { NextRequest, NextResponse } from 'next/server';

import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import {
  pathnameLocale,
  preferredLocale,
  publicPathname,
  type LocaleBasePath,
} from '@daoyuan/i18n/routing';
import { localeCookie } from './cookie';

const routing = {
  locales: SUPPORTED_LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: 'never',
} as const;
const negotiatePreference = createMiddleware({ ...routing, localeCookie });
const negotiateAnonymous = createMiddleware({ ...routing, localeCookie: false });

/** Whether the client accepts a Flight answer; vinext removes internal Flight headers before Proxy but keeps this one. */
export function acceptsRscResponse(request: Pick<NextRequest, 'headers'>): boolean {
  return request.headers.get('Accept')?.split(',')
    .some((value) => value.trim().split(';', 1)[0]?.toLowerCase() === 'text/x-component') === true;
}

/** An in-app Flight request, by any mark the router leaves on it. */
export function isRscRequest(request: NextRequest): boolean {
  return request.headers.get('RSC') === '1'
    || request.nextUrl.searchParams.has('_rsc')
    || acceptsRscResponse(request);
}

/**
 * An explicit locale document URL (`/zh/...`, `/workshop/zh/...`) renders that
 * locale as is: no redirect, no saved preference and no request-header
 * variance, so crawlers and link previews read it and it caches by URL alone.
 * Unprefixed URLs negotiate the saved preference, then `Accept-Language`, then
 * English. In-app Flight requests always negotiate: the router also fetches a
 * page's internal rendered route (`/en/...`), which must not pin the locale a
 * language change just replaced.
 */
export function localeMiddleware(request: NextRequest, basePath: LocaleBasePath = '') {
  if (pathnameLocale(request.nextUrl.pathname, basePath) !== null) {
    if (!isRscRequest(request)) {
      // Rewrite to the request's own URL so callers see the same internal-route
      // signal that a negotiated request produces.
      return NextResponse.rewrite(request.nextUrl);
    }
    const destination = request.nextUrl.clone();
    const rest = publicPathname(destination.pathname, basePath).slice(basePath.length);
    destination.pathname = `${basePath}/${preferredLocale(request)}${rest === '/' ? '' : rest}`;
    const response = NextResponse.rewrite(destination);
    response.headers.set('Vary', 'Cookie, Accept-Language');
    return response;
  }
  // A negotiated/default locale is not a saved preference. Keep cookie reads
  // without persisting an anonymous default choice.
  const negotiate = request.cookies.has(localeCookie.name) ? negotiatePreference : negotiateAnonymous;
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
