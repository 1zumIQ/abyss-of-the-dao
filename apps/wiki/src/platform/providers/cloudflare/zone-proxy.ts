import 'server-only';

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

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

function isWorkshopZonePath(pathname: string): boolean {
  return pathname === '/workshop'
    || pathname.startsWith('/workshop/')
    || pathname === '/workshop-static'
    || pathname.startsWith('/workshop-static/');
}

function isScriptsZonePath(pathname: string): boolean {
  return pathname === '/scripts'
    || pathname.startsWith('/scripts/')
    || pathname === '/scripts-static'
    || pathname.startsWith('/scripts-static/');
}

function isScriptsZoneMethod(method: string): boolean {
  return method === 'GET' || method === 'HEAD';
}

function readScriptsZoneOrigin(): string | undefined {
  if (process.env.DAOYUAN_SCRIPTS_ZONE_ENABLED !== 'true') return undefined;
  const rawOrigin = process.env.SCRIPTS_ZONE_ORIGIN?.trim();
  if (!rawOrigin) return undefined;

  let origin: URL;
  try {
    origin = new URL(rawOrigin);
  } catch {
    return undefined;
  }
  const isLoopbackDevelopment = origin.protocol === 'http:'
    && (origin.hostname === '127.0.0.1' || origin.hostname === 'localhost');
  if (origin.protocol !== 'https:' && !isLoopbackDevelopment) return undefined;
  if (
    origin.pathname !== '/'
    || origin.search
    || origin.hash
    || origin.username
    || origin.password
  ) return undefined;
  return origin.origin;
}

async function proxyScriptsZoneRequest(
  request: NextRequest,
  origin: string,
): Promise<Response> {
  const url = request.nextUrl;
  let upstream: Response;
  try {
    const headers = new Headers(request.headers);
    for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
    for (const name of PRIVATE_REQUEST_HEADERS) headers.delete(name);
    const forwarded = new Request(`${origin}${url.pathname}${url.search}`, {
      method: request.method,
      headers,
      redirect: 'manual',
    });
    upstream = await fetch(forwarded);
  } catch {
    return badGateway();
  }
  const headers = new Headers(upstream.headers);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  headers.delete('set-cookie');
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

export function handleWikiProviderZoneRequest(
  request: NextRequest,
): Response | Promise<Response> {
  // The Workshop zone composes through next.config external rewrites on
  // both providers (loopback-only on Cloudflare); pass it through to the
  // framework so the rewrite, or the app router 404 when unconfigured,
  // handles it.
  if (isWorkshopZonePath(request.nextUrl.pathname)) {
    return NextResponse.next();
  }
  if (!isScriptsZonePath(request.nextUrl.pathname)) return zoneNotFound();
  if (!isScriptsZoneMethod(request.method)) return zoneNotFound();
  const origin = readScriptsZoneOrigin();
  if (!origin) return zoneNotFound();
  return proxyScriptsZoneRequest(request, origin);
}
