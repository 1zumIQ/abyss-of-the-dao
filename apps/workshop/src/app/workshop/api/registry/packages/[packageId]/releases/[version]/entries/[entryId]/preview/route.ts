import { readWorkshopEntryPreviewHttp } from '@/modules/registry/server/entry-preview-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = Readonly<{ params: Promise<{ packageId: string; version: string; entryId: string }> }>;
export async function GET(request: Request, context: Context): Promise<Response> {
  return readWorkshopEntryPreviewHttp(request, await context.params);
}
export const HEAD = GET;
