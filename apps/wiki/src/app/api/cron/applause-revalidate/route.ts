import {
  isAuthorizedCronRequest,
  revalidateWeeklyApplausePages,
} from '@/modules/catalog/applause/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

function methodNotAllowed() {
  return new Response(null, { status: 405, headers: NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  // Only the worker's own weekly scheduled() dispatch carries the token;
  // unconfigured deployments fail closed (403) instead of enabling an
  // unauthenticated revalidation endpoint.
  if (!isAuthorizedCronRequest(request)) {
    return new Response(null, { status: 403, headers: NO_STORE_HEADERS });
  }
  revalidateWeeklyApplausePages();
  return new Response(null, { status: 204, headers: NO_STORE_HEADERS });
}

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
