import {
  workshopDownloadRankingRuntimeHandlers,
} from '../../_lib/download-ranking-runtime-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopDownloadRankingRuntimeHandlers.packageCounts(request);
}

export function HEAD(request: Request): Promise<Response> {
  return workshopDownloadRankingRuntimeHandlers.packageCounts(request);
}
