import {
  workshopAssetUploadHttpHandlers,
} from '@/app/workshop/api/_lib/image-asset-upload-operations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return workshopAssetUploadHttpHandlers.generateUploadToken(request);
}
