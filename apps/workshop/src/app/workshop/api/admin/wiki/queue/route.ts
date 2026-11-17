import { wikiAdministrationHttpHandlers } from '../_lib/administration-runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return wikiAdministrationHttpHandlers.listQueue(request);
}
