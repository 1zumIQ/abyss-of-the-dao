import { workshopAssetHttpHandlers } from '../../../assets/_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return workshopAssetHttpHandlers.completeUpload(request);
}
