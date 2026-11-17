import { wikiGenerationHttpHandlers } from '../generation/_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return wikiGenerationHttpHandlers.getAgentSettings(request);
}
