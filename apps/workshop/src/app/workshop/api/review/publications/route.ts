import { workshopPublicationHttpHandlers } from './_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopPublicationHttpHandlers.listPublicationOperations(request);
}
