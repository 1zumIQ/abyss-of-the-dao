import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import {
  acceptsAgentMarkdown,
  isAgentFriendlyEnabled,
} from '#publishing/agent-friendly';
import {
  handleWikiProviderZoneRequest,
} from '#wiki/provider/zone-proxy';
import {
  isMarkdownNegotiatedPath,
  negotiatedMarkdownPath,
} from '@/modules/catalog/publishing/server/agent-markdown-paths';

export function proxy(request: NextRequest): Response | Promise<Response> {
  if (isMarkdownNegotiatedPath(request.nextUrl.pathname)) {
    const markdownPath = negotiatedMarkdownPath(
      request.nextUrl.pathname,
      acceptsAgentMarkdown(request.headers.get('accept')),
      isAgentFriendlyEnabled(process.env),
    );
    const response = markdownPath
      ? NextResponse.rewrite(new URL(markdownPath, request.url))
      : NextResponse.next();

    // Native Next responses overwrite Proxy-owned Vary, so Vercel appends it
    // after routing through vercel.json. Vinext preserves this response header.
    if (process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER === 'cloudflare') {
      response.headers.set('Vary', 'Accept');
    }
    return response;
  }

  return handleWikiProviderZoneRequest(request);
}

export const config = {
  matcher: [
    '/',
    '/:version(v[0-9]+)/characters/:name',
    '/:version(v[0-9]+)/lore/:category/:entry',
    '/workshop/:path*',
    '/workshop-static/:path*',
    '/scripts/:path*',
    '/scripts-static/:path*',
  ],
};
