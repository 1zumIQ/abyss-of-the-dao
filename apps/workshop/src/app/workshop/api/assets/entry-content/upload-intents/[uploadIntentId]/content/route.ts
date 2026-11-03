import { workshopEntryContentHttpHandlers } from '@/app/workshop/api/assets/_lib/entry-content-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ContentRouteContext = Readonly<{
  params: Promise<Readonly<{ uploadIntentId: string }>>;
}>;

export function PUT(request: Request, context: ContentRouteContext): Promise<Response> {
  return workshopEntryContentHttpHandlers.uploadContent(request, context.params);
}
