import { handleCreateWorkshopShare } from './_lib/handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Creates the personalized link of a published package or release for a signed-in visitor. */
export function POST(request: Request): Promise<Response> {
  return handleCreateWorkshopShare(request);
}
