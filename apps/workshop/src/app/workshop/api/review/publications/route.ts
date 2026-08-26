import {
  listWorkshopPublicationOperationsHttpHandler,
} from './_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return listWorkshopPublicationOperationsHttpHandler(request);
}
