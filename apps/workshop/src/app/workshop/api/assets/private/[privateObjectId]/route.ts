import {
  workshopAssetPreviewHttpHandlers,
} from '@/app/workshop/api/_lib/image-asset-preview-operations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PrivateImageRouteContext = Readonly<{
  params: Promise<Readonly<{ privateObjectId: string }>>;
}>;

export function GET(request: Request, context: PrivateImageRouteContext): Promise<Response> {
  return workshopAssetPreviewHttpHandlers.getPrivatePreview(request, context.params);
}
