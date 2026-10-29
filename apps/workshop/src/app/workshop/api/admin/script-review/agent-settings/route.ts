import { workshopScriptReviewAdminHttpHandlers } from './_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopScriptReviewAdminHttpHandlers.getAgentSettings(request);
}
