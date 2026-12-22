import { wikiAdministrationHttpHandlers } from '../_lib/administration-runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return wikiAdministrationHttpHandlers.generate(request);
}
