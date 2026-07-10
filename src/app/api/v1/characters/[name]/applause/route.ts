import { applauseHandlers, applauseMethodNotAllowed } from '../../../../../../server/applause/handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ name: string }> };

export async function GET(request: Request, context: Context) {
  const { name } = await context.params;
  return applauseHandlers.singleGet(request, name);
}

export async function HEAD(request: Request, context: Context) {
  const { name } = await context.params;
  return applauseHandlers.singleGet(request, name, true);
}

export function POST(request: Request) {
  return applauseMethodNotAllowed('single', request.method);
}

export function OPTIONS(request: Request) {
  return applauseMethodNotAllowed('single', request.method);
}

export function PUT(request: Request) {
  return applauseMethodNotAllowed('single', request.method);
}

export function PATCH(request: Request) {
  return applauseMethodNotAllowed('single', request.method);
}

export function DELETE(request: Request) {
  return applauseMethodNotAllowed('single', request.method);
}

