import {
  workshopAssetAttachmentHttpHandlers,
} from '@/app/workshop/api/assets/_lib/attachment-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AttachRouteContext = Readonly<{
  params: Promise<Readonly<{ uploadIntentId: string }>>;
}>;

export function POST(request: Request, context: AttachRouteContext): Promise<Response> {
  return workshopAssetAttachmentHttpHandlers.attachImage(request, context.params);
}
