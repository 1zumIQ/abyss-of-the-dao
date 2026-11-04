import { workshopEntryContentHttpHandlers } from '@/app/workshop/api/assets/_lib/entry-content-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AttachRouteContext = Readonly<{
  params: Promise<Readonly<{ uploadIntentId: string }>>;
}>;

export function POST(request: Request, context: AttachRouteContext): Promise<Response> {
  return workshopEntryContentHttpHandlers.attachContent(request, context.params);
}
