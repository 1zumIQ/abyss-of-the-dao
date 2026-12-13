import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { localeMiddleware } from '@daoyuan/i18n/middleware';
import type { Locale } from '@daoyuan/i18n/core';
import { localizedPathname, pathnameLocale, publicPathname } from '@daoyuan/i18n/routing';
import { NextRequest, NextResponse } from 'next/server';

import { createWorkshopAccessProxy, isRscTransportRequest } from '@/platform/access/proxy';

const PUBLIC_CONSUMER_CACHE_PAGE = /^\/workshop\/(?:packages\/[^/]+(?:\/releases\/[^/]+)?|publishers\/[^/]+)\/?$/u;

/** Give dynamic-segment aliases the same localized page invalidation tag. */
function canonicalConsumerPageRewrite(rewrite: string): string | null {
  try {
    const url = new URL(rewrite);
    url.pathname = url.pathname.split('/').map(segment => (
      encodeURIComponent(decodeURIComponent(segment))
    )).join('/');
    const route = publicPathname(url.pathname, '/workshop');
    return PUBLIC_CONSUMER_CACHE_PAGE.test(route) ? url.toString() : null;
  } catch {
    return null;
  }
}

const DRAFT_EDITOR_INDEX_PAGE = /^\/workshop\/drafts\/([^/]+)\/?$/u;

/**
 * The Draft editor index opens its basic section. An admitted document
 * request is redirected here, before any render, to the same URL the index
 * page's own redirect names; RSC transport keeps that page redirect so the
 * client router follows it.
 */
function draftEditorIndexRedirect(
  request: NextRequest,
  access: NextResponse,
  locale: Locale | null,
): NextResponse | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  if (isRscTransportRequest(request)) return null;
  const segment = DRAFT_EDITOR_INDEX_PAGE.exec(request.nextUrl.pathname)?.[1];
  if (segment === undefined) return null;
  let draftId: string;
  try {
    draftId = decodeURIComponent(segment);
  } catch {
    return null;
  }
  const basic = `/workshop/drafts/${encodeURIComponent(draftId)}/basic`;
  const destination = new URL(locale ? localizedPathname(basic, locale, '/workshop') : basic, request.nextUrl.origin);
  const response = NextResponse.redirect(destination, 307);
  for (const [name, value] of access.headers) {
    if (!name.startsWith('x-middleware-')) response.headers.set(name, value);
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

function isWorkshopPage(pathname: string): boolean {
  return (pathname === '/workshop' || pathname.startsWith('/workshop/'))
    && pathname !== '/workshop/api'
    && !pathname.startsWith('/workshop/api/')
    && pathname !== '/workshop/authoring-guide.md'
    && pathname !== '/workshop/mvu-fields.md';
}

export function createWorkshopLocaleProxy(accessProxy = createWorkshopAccessProxy()) {
  return function workshopLocaleProxy(request: NextRequest): Promise<NextResponse> {
    return runPromise(Effect.gen(function* () {
      const explicitLocale = pathnameLocale(request.nextUrl.pathname, '/workshop');
      const publicUrl = request.nextUrl.clone();
      publicUrl.pathname = publicPathname(publicUrl.pathname, '/workshop');
      const publicRequest = explicitLocale ? new NextRequest(publicUrl, request) : request;
      const access = yield* portStep(() => accessProxy(publicRequest));
      const rewrite = access.headers.get('x-middleware-rewrite');
      if (!rewrite && access.headers.get('x-middleware-next') !== '1') return access;
      if (!isWorkshopPage(publicUrl.pathname)) return access;
      // Access is decided on the public path; an explicit locale URL keeps its
      // prefix on whatever page access chose, so it renders in that locale.
      const draftIndex = rewrite ? null : draftEditorIndexRedirect(publicRequest, access, explicitLocale);
      if (draftIndex !== null) return draftIndex;

      let destination = request;
      if (rewrite) {
        const target = new URL(rewrite);
        if (explicitLocale) target.pathname = localizedPathname(target.pathname, explicitLocale, '/workshop');
        destination = new NextRequest(target, request);
      }
      const localized = localeMiddleware(destination, '/workshop');
      const localizedRewrite = localized.headers.get('x-middleware-rewrite');
      const canonicalRewrite = localizedRewrite === null
        ? null
        : canonicalConsumerPageRewrite(localizedRewrite);
      if (canonicalRewrite !== null) {
        localized.headers.set('x-middleware-rewrite', canonicalRewrite);
      }
      for (const [name, value] of access.headers) {
        if (name === 'vary') localized.headers.append(name, value);
        else if (name !== 'x-middleware-next' && name !== 'x-middleware-rewrite') localized.headers.set(name, value);
      }
      return new NextResponse(localized.body, {
        status: rewrite ? access.status : localized.status,
        headers: localized.headers,
      });
    }));
  };
}

export const proxy = createWorkshopLocaleProxy();

export const config = {
  // PostgreSQL-free public reads own zone/error policy. Artifact reads enter
  // Proxy for zone/Production flag checks, then retain handler authentication.
  // Keep literal, bounded groups: Next statically reads these and vinext validates
  // their regex safety. src/proxy.test.ts checks both engines and classification.
  matcher: [
    '/workshop',
    '/workshop/((?!api/registry(?:/|$)).*)',
    '/workshop/api/registry',
    '/workshop/api/registry/((?!packages(?:/|$)|publishers(?:/|$)|downloads(?:/|$)|targets/?$|opening-directory/?$).*)',
    '/workshop/api/registry/downloads',
    '/workshop/api/registry/downloads/((?!rankings/?$|counts/?$).*)',
    '/workshop/api/registry/publishers',
    '/workshop/api/registry/publishers/:publisherId/((?!packages/?$).*)',
    '/workshop/api/registry/packages/:packageId/((?!downloads/?$|wiki/?$|releases(?:/|$)).*)',
    '/workshop/api/registry/packages/:packageId/releases/:version/((?!readme(?:/raw)?/?$|entries/?$|entries/[^/]+/preview/?$|assets/?$|relations/?$).*)',
  ],
};
