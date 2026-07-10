import { applauseHandlers, applauseMethodNotAllowed } from '../../../../../server/applause/handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return applauseHandlers.bulkGet(request);
}

export function HEAD(request: Request) {
  return applauseHandlers.bulkGet(request, true);
}

export function POST(request: Request) {
  return applauseHandlers.post(request);
}

export function OPTIONS(request: Request) {
  return applauseMethodNotAllowed('bulk', request.method);
}

export function PUT(request: Request) {
  return applauseMethodNotAllowed('bulk', request.method);
}

export function PATCH(request: Request) {
  return applauseMethodNotAllowed('bulk', request.method);
}

export function DELETE(request: Request) {
  return applauseMethodNotAllowed('bulk', request.method);
}

