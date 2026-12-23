import 'server-only';

import { zoneOfPathname } from '@daoyuan/content/zones';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Result from 'effect/Result';
import { portStep } from '@daoyuan/effect-kit/ports';

import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import { readLoopbackZoneOrigin } from '@/platform/zones/loopback-origin';

const HOP_BY_HOP_HEADERS = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
] as const;
const PRIVATE_REQUEST_HEADERS = [
  'authorization',
  'cf-connecting-ip',
  'cf-ray',
  'cf-worker',
  'cookie',
  'host',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
] as const;

function zoneNotFound(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  });
}

function badGateway(): Response {
  return new Response('Bad Gateway', {
    status: 502,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  });
}

function isScriptsZoneMethod(method: string): boolean {
  return method === 'GET' || method === 'HEAD';
}

// The Scripts zone composes behind the Wiki only in loopback development, as
// the Workshop rewrites do in next.config.mjs. Deployed Wikis serve no Scripts
// paths: published scripts load from the Scripts CDN.
function readScriptsZoneOrigin(): string | undefined {
  if (process.env.DAOYUAN_SCRIPTS_ZONE_ENABLED !== 'true') return undefined;
  const url = readLoopbackZoneOrigin(process.env.SCRIPTS_ZONE_ORIGIN);
  // As in next.config.mjs, an IPv6 loopback origin composes no zone.
  return url === null || url.hostname === '[::1]' ? undefined : url.origin;
}

const proxyScriptsZoneRequest = Effect.fn('wiki.zone-proxy.scripts')(function* (
  request: NextRequest,
  origin: string,
) {
  const url = request.nextUrl;
  const upstream = yield* portStep(() => {
    const headers = new Headers(request.headers);
    for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
    for (const name of PRIVATE_REQUEST_HEADERS) headers.delete(name);
    const forwarded = new Request(`${origin}${url.pathname}${url.search}`, {
      method: request.method,
      headers,
      redirect: 'manual',
    });
    return fetch(forwarded);
  }).pipe(Effect.result);
  if (Result.isFailure(upstream)) {
    // The zone exists only in loopback development, where its server may not run yet.
    logWikiServerFailure({
      event: 'wiki_zone_proxy_failure',
      operation: 'proxy_scripts_zone',
    }, upstream.failure, 'warning');
    return badGateway();
  }
  const headers = new Headers(upstream.success.headers);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  headers.delete('set-cookie');
  return new Response(upstream.success.body, {
    status: upstream.success.status,
    statusText: upstream.success.statusText,
    headers,
  });
});

export function handleWikiProviderZoneRequest(
  request: NextRequest,
): Response | Promise<Response> {
  const zone = zoneOfPathname(request.nextUrl.pathname);
  // The Workshop zone composes through next.config external rewrites on
  // both providers (loopback-only on Cloudflare); pass it through to the
  // framework so the rewrite, or the app router 404 when unconfigured,
  // handles it.
  if (zone === 'workshop') return NextResponse.next();
  if (zone !== 'scripts') return zoneNotFound();
  if (!isScriptsZoneMethod(request.method)) return zoneNotFound();
  const origin = readScriptsZoneOrigin();
  if (!origin) return zoneNotFound();
  return runPromise(proxyScriptsZoneRequest(request, origin));
}
