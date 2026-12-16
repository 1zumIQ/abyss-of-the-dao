import { applauseMethodNotAllowed } from '@daoyuan/applause/server/http';
import { applauseHandlers } from '@/app/composition/applause-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function methodNotAllowed(request: Request) {
  return applauseMethodNotAllowed('rankings', request.method);
}

export function GET(request: Request) {
  return applauseHandlers.rankingsGet(request);
}

export function HEAD(request: Request) {
  return applauseHandlers.rankingsGet(request, true);
}

export const POST = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
