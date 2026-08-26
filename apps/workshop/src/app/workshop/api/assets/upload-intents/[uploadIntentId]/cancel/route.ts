import {
  workshopAssetAttachmentHttpHandlers,
} from '@/app/workshop/api/_lib/image-asset-attachment-operations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type CancelRouteContext = Readonly<{
  params: Promise<Readonly<{ uploadIntentId: string }>>;
}>;

export function POST(request: Request, context: CancelRouteContext): Promise<Response> {
  return workshopAssetAttachmentHttpHandlers.cancelUpload(request, context.params);
}
