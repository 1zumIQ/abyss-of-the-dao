import { wikiGenerationHttpHandlers } from './_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return wikiGenerationHttpHandlers.start(request);
}
