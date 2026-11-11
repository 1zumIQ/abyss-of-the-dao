import { wikiReleaseImagesHttpHandlers } from './_lib/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return wikiReleaseImagesHttpHandlers.prepare(request);
}
