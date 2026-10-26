import { applauseMethodNotAllowed } from '@daoyuan/applause/server/http';
import { applauseHandlers } from '@/app/composition/applause-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function methodNotAllowed(request: Request) {
  return applauseMethodNotAllowed('write', request.method);
}

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;

export function POST(request: Request) {
  return applauseHandlers.post(request);
}

export const OPTIONS = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
