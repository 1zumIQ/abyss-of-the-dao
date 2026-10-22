import {
  workshopAssetUploadHttpHandlers,
} from '@/app/workshop/api/assets/_lib/upload-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return workshopAssetUploadHttpHandlers.beginUpload(request);
}
