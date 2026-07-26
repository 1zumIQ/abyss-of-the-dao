import { workshopAssetHttpHandlers } from '../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return workshopAssetHttpHandlers.generateUploadToken(request);
}
