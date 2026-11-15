import { wikiAdministrationHttpHandlers } from '../../_lib/administration-runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request, context: { params: Promise<unknown> }): Promise<Response> {
  return wikiAdministrationHttpHandlers.getRun(request, context.params);
}
