import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { localeMiddleware } from '@daoyuan/i18n/middleware';
import { publicPathname } from '@daoyuan/i18n/routing';
import { acceptsAgentMarkdown } from '@daoyuan/publishing/negotiation';
import { isMarkdownNegotiatedPath, negotiatedMarkdownPath } from '@/platform/publishing/negotiated-routes';
import {
  isAgentFriendlyEnabled,
} from '#publishing/agent-friendly';
import {
  handleWikiProviderZoneRequest,
} from '#wiki/provider/zone-proxy';

export function proxy(request: NextRequest): Response | Promise<Response> {
  const pathname = request.nextUrl.pathname;
  if (/^\/(?:workshop|workshop-static|scripts|scripts-static)(?:\/|$)/u.test(pathname)) {
    return handleWikiProviderZoneRequest(request);
  }

  const markdownNegotiated = isMarkdownNegotiatedPath(pathname);
  if (markdownNegotiated) {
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
  return response;
}

function isWikiPagePath(pathname: string): boolean {
  if (/^\/(?:api|md|_next|_daoyuan|_headers|rank-logos)(?:\/|$)/u.test(pathname)) return false;
  return !pathname.includes('.')
    || /^\/[^/]+\/(?:characters|lore|fortunes)(?:\/|$)/u.test(pathname)
    // Workshop package IDs contain dots (`/packages/dlc%3Adaoyuan.template_character`).
    || /^\/(?:embed|modal|packages)(?:\/|$)/u.test(pathname);
}

export const config = {
  matcher: [
    // Unknown page paths also receive a localized 404; files and APIs do not.
    '/((?!api(?:/|$)|md(?:/|$)|_next(?:/|$)|_daoyuan(?:/|$)|_headers(?:/|$)|rank-logos(?:/|$)|.*\\.).*)',
    '/:version/characters/:path*',
    '/:version/lore/:path*',
    '/:version/fortunes/:path*',
    '/packages/:path*',
    '/embed/:path*',
    '/modal/:path*',
    '/en/:path*',
    '/zh/:path*',
    '/workshop/:path*',
    '/workshop-static/:path*',
    '/scripts/:path*',
    '/scripts-static/:path*',
  ],
};
