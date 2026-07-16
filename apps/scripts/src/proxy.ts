import { NextResponse, type NextRequest } from 'next/server';

const SCRIPT_ZONE_RESPONSE_HEADERS = {
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Daoyuan-Zone': 'scripts',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} as const;

const SCRIPT_ZONE_METHOD_RESPONSE_HEADERS = {
  ...SCRIPT_ZONE_RESPONSE_HEADERS,
  Allow: 'GET, HEAD, OPTIONS',
} as const;

export function proxy(request: NextRequest) {
  if (process.env.DAOYUAN_SCRIPTS_ZONE_ENABLED !== 'true') {
    return new NextResponse(null, {
      status: 404,
      headers: SCRIPT_ZONE_RESPONSE_HEADERS,
    });
  }

  if (request.method === 'OPTIONS') {
    return new NextResponse(null, {
      status: 204,
      headers: SCRIPT_ZONE_METHOD_RESPONSE_HEADERS,
    });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.json(
      { error: 'method_not_allowed' },
      { status: 405, headers: SCRIPT_ZONE_METHOD_RESPONSE_HEADERS },
    );
  }

  return NextResponse.next({ headers: SCRIPT_ZONE_RESPONSE_HEADERS });
}

export const config = {
  matcher: ['/scripts/:path*'],
};
