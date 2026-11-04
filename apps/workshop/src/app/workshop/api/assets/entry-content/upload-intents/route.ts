import { workshopEntryContentHttpHandlers } from '@/app/workshop/api/assets/_lib/entry-content-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return workshopEntryContentHttpHandlers.beginUpload(request);
}
