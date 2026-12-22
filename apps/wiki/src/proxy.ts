import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { zoneOfPathname } from '@daoyuan/content/zones';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { DEFAULT_LOCALE } from '@daoyuan/i18n/core';
import { isRscRequest, localeMiddleware } from '@daoyuan/i18n/middleware';
import { pathnameLocale, publicPathname } from '@daoyuan/i18n/routing';
import { acceptsAgentMarkdown } from '@daoyuan/publishing/negotiation';
import * as Effect from 'effect/Effect';

import { isMarkdownNegotiatedPath, negotiatedMarkdownPath } from '@/platform/publishing/negotiated-routes';
import {
  isAgentFriendlyEnabled,
} from '#publishing/agent-friendly';
import {
  handleWikiProviderZoneRequest,
} from '#wiki/provider/zone-proxy';

export function proxy(request: NextRequest): Response | Promise<Response> {
  const pathname = request.nextUrl.pathname;
  if (zoneOfPathname(pathname) !== null) return handleWikiProviderZoneRequest(request);

  const markdownNegotiated = isMarkdownNegotiatedPath(pathname);
  if (markdownNegotiated && request.headers.get('RSC') !== '1') {
    const markdownPath = negotiatedMarkdownPath(
      pathname,
      acceptsAgentMarkdown(request.headers.get('accept')),
      isAgentFriendlyEnabled(process.env),
    );
    if (markdownPath) {
      const destination = request.nextUrl.clone();
      destination.pathname = markdownPath;
      const response = NextResponse.rewrite(destination);
      // Native Next responses overwrite Proxy-owned Vary, so Vercel appends it
      // after routing through vercel.json. Vinext preserves this response header.
      if (process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER === 'cloudflare') {
        response.headers.set('Vary', 'Accept');
      }
      return response;
    }
  }

  if (!isWikiPagePath(pathname) && publicPathname(pathname) === pathname) return NextResponse.next();

  const response = localeMiddleware(request);
  if (markdownNegotiated) response.headers.set('Vary', 'Accept, Cookie, Accept-Language');
  return publicPathname(pathname) === '/' && !isRscRequest(request) ? landingRedirect(request, response) : response;
}

/**
 * The landing address only redirects. A document request is redirected here,
 * before any render, to the address the landing page's own redirect names; RSC
 * transport keeps that page redirect so the client router follows it.
 */
function landingRedirect(request: NextRequest, localized: NextResponse): Promise<NextResponse> {
  return runPromise(Effect.gen(function* () {
    // Only landing requests load the catalog here; other pages read it in their render.
    const { landingDestination } = yield* portStep(() => import('@/app/[locale]/_lib/landing-destination'));
    const rendered = new URL(localized.headers.get('x-middleware-rewrite') ?? request.url);
    const destination = yield* landingDestination({
      locale: pathnameLocale(rendered.pathname) ?? DEFAULT_LOCALE,
      cookies: request.cookies,
      query: request.nextUrl.searchParams,
    });
    const response = NextResponse.redirect(new URL(destination, request.nextUrl.origin), 307);
    for (const [name, value] of localized.headers) {
      if (!name.startsWith('x-middleware-')) response.headers.append(name, value);
    }
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }));
}

function isWikiPagePath(pathname: string): boolean {
  if (/^\/(?:api|md|_next|_daoyuan|_headers|rank-logos)(?:\/|$)/u.test(pathname)) return false;
  return !pathname.includes('.')
    || /^\/[^/]+\/(?:characters|lore|fortunes)(?:\/|$)/u.test(pathname)
    || /^\/(?:embed|modal)(?:\/|$)/u.test(pathname);
}

export const config = {
  matcher: [
    // Unknown page paths also receive a localized 404; files and APIs do not.
    '/((?!api(?:/|$)|md(?:/|$)|_next(?:/|$)|_daoyuan(?:/|$)|_headers(?:/|$)|rank-logos(?:/|$)|.*\\.).*)',
    '/:version/characters/:path*',
    '/:version/lore/:path*',
    '/:version/fortunes/:path*',
    '/embed/:path*',
    '/modal/:path*',
    '/en/:path*',
    '/zh/:path*',
    // Every zone prefix of `@daoyuan/content/zones`; proxy.test.ts checks them.
    '/workshop/:path*',
    '/workshop-static/:path*',
    '/scripts/:path*',
    '/scripts-static/:path*',
  ],
};
